/**
 * Markdown 扩展语法的 remark/mdast 层。
 *
 * **刻意保持浏览器无关**（不 import katex / mermaid / CSS / milkdown），这样
 * `test/parse.test.ts` 能在 node 里用真的 remark 管线跑它 —— 锁住两件事：
 *   ① 各个语法开关的 parse + stringify round-trip；
 *   ② GFM 单波浪线补丁（升级 micromark 后这补丁可能静默失效，见 AGENTS.md 6.5.12）。
 * 界面/渲染相关的（schema、node view、图表 widget）留在 syntaxExtensions.ts。
 *
 * 实现路线（都在 remark/mdast 层，不碰 micromark tokenizer）：
 * - 高亮：micromark-extension-mark（pandoc ==x==）+ mdast-util-mark，现成。
 * - 上下标：mdast 层切分 text 节点（~x~ / ^x^）。要先关掉 GFM 的单波浪线删除线
 *   （否则 ~x~ 被 GFM 抢走；Typora 的删除线本来就只有 ~~x~~）。
 * - 行内公式：remark-math（自带 fromMarkdown/toMarkdown 注册）。
 */
import { pandocMark } from 'micromark-extension-mark'
import { pandocMarkFromMarkdown, pandocMarkToMarkdown } from 'mdast-util-mark'
import { gfmStrikethrough } from 'micromark-extension-gfm-strikethrough'
import { frontmatter } from 'micromark-extension-frontmatter'
import { frontmatterFromMarkdown, frontmatterToMarkdown } from 'mdast-util-frontmatter'
import type { Processor } from 'unified'
import remarkMath from 'remark-math'
import { EMOJI_SHORTCODES } from './emojiShortcodes.ts'

// 单波浪线删除线的关闭版：Typora 的删除线只有 ~~x~~，GFM 默认连 ~x~ 也算，
// 会把文档里的 ~2~ 在保存时归一成 ~~2~~（脏写）。无条件打补丁，~x~ 留着给下标。
const gfmStrikethroughNoSingleTilde = gfmStrikethrough({ singleTilde: false })

export interface SyntaxSwitches {
  highlight: boolean
  subscript: boolean
  superscript: boolean
  math: boolean
  diagram: boolean
  /** 表情短代码 :smile: → 😄（偏好设置 → Markdown） */
  emoji?: boolean
  /** 标题序列化风格 atx `#` / setext `===` */
  headingStyle?: 'atx' | 'setext'
  /** 无序列表序列化符号 */
  bulletMarker?: '-' | '*' | '+'
  /** 自动把正文里的网址转为链接（偏好设置 → Markdown） */
  autoLink?: boolean
}

export type MdastNode = {
  type: string
  value?: string
  title?: string | null
  url?: string
  children?: MdastNode[]
}

/** 把 text 节点里的 ~x~ / ^x^ 切成 subscript / superscript 节点（mdast 层，在 GFM 之后跑） */
export function splitSubSup(value: string, sub: boolean, sup: boolean): MdastNode[] | null {
  // 两个开关都关就直接退出。注意不能用 `if (!pattern.source)` 当护栏：
  // `new RegExp('').source` 是 '(?:)'（真值），会让 matchAll 在每个位置匹配空串，
  // 把每个 text 节点切成一堆空的 superscript 节点 —— 单测 parse.test.ts 抓出来的
  if (!sub && !sup) return null
  // 用**命名捕获组**区分两个分支：不能靠 m[1] != null 猜 —— 只启用上标时 m[1] 正是上标内容，
  // 会被误判成 subscript（单测抓出来的：只开上标时 ^x^ 解析成 subscript，而 subscript
  // schema 没注册 → 整篇解析失败）
  const branches: string[] = []
  if (sub) branches.push('~(?<sub>[^~\\n]+)~')
  if (sup) branches.push('\\^(?<sup>[^^\\n]+)\\^')
  const pattern = new RegExp(branches.join('|'), 'g')
  let out: MdastNode[] | null = null
  let last = 0
  for (const m of value.matchAll(pattern)) {
    const idx = m.index ?? 0
    if (idx > last) (out ??= []).push({ type: 'text', value: value.slice(last, idx) })
    const isSub = m.groups?.sub != null
    ;(out ??= []).push({
      type: isSub ? 'subscript' : 'superscript',
      children: [{ type: 'text', value: (isSub ? m.groups?.sub : m.groups?.sup) ?? '' }],
    })
    last = idx + m[0].length
  }
  if (!out) return null
  if (last < value.length) out.push({ type: 'text', value: value.slice(last) })
  return out
}

/** 表情短代码：把 text 里的 :smile: 换成 😄（只换已知短代码，未知的原样保留） */
export function transformEmoji(tree: MdastNode) {
  const re = /:([a-z0-9_+-]+):/gi
  const walk = (node: MdastNode) => {
    if (node.children) {
      for (const child of node.children) walk(child)
    }
    if (node.type === 'text' && node.value && node.value.includes(':')) {
      node.value = node.value.replace(re, (m, name: string) =>
        EMOJI_SHORTCODES[name] ?? EMOJI_SHORTCODES[name.toLowerCase()] ?? m,
      )
    }
  }
  walk(tree)
}


/** 文本里的裸网址转成 link 节点（自动把网址转换为链接；跳过代码/已有链接） */
export function transformAutoLink(tree: MdastNode) {
  const re = /(?<![\w/])(https?:\/\/[^\s<>"'`]+|www\.[^\s<>"'`]+)/gi
  const skip = new Set(['code', 'inlineCode', 'link', 'linkReference', 'definition', 'image', 'html', 'yaml'])
  const trimTail = (s: string): string => {
    let out = s
    while (/[.,;:!?，。；：！？]/.test(out.slice(-1))) out = out.slice(0, -1)
    while (out.endsWith(')') && (out.match(/\(/g)?.length ?? 0) < (out.match(/\)/g)?.length ?? 0)) out = out.slice(0, -1)
    while (out.endsWith(']') && (out.match(/\[/g)?.length ?? 0) < (out.match(/\]/g)?.length ?? 0)) out = out.slice(0, -1)
    return out
  }
  const walk = (node: MdastNode) => {
    if (!node.children || skip.has(node.type)) return
    const next: MdastNode[] = []
    for (const child of node.children) {
      // GFM 自动链接字面量会把句末中文标点也吃进 URL（如 www.a.com。），这里把尾部标点还给正文
      if (child.type === 'link' && child.url && child.children?.length === 1 && child.children[0].type === 'text') {
        const rawText = child.children[0].value ?? ''
        const isAuto =
          /^(https?:\/\/|www\.)/i.test(rawText) &&
          (child.url === rawText || child.url === `http://${rawText}`)
        if (isAuto) {
          const trimmed = trimTail(rawText)
          if (trimmed && trimmed !== rawText) {
            child.children[0].value = trimmed
            child.url = /^www\./i.test(trimmed) ? `http://${trimmed}` : trimmed
            next.push(child, { type: 'text', value: rawText.slice(trimmed.length) })
            continue
          }
        }
      }
      if (child.type === 'text' && child.value) {
        let last = 0
        for (const m of child.value.matchAll(re)) {
          const raw = trimTail(m[0])
          if (!raw) continue
          const idx = m.index ?? 0
          if (idx > last) next.push({ type: 'text', value: child.value.slice(last, idx) })
          const url = /^www\./i.test(raw) ? `http://${raw}` : raw
          next.push({ type: 'link', url, children: [{ type: 'text', value: raw }] })
          last = idx + raw.length
        }
        if (last === 0) next.push(child)
        else if (last < child.value.length) next.push({ type: 'text', value: child.value.slice(last) })
      } else {
        if (!skip.has(child.type)) walk(child)
        next.push(child)
      }
    }
    node.children = next
  }
  walk(tree)
}

/** 递归重写 mdast：text 节点里的 ~x~ / ^x^ → subscript / superscript 节点 */
export function transformSubSup(tree: MdastNode, sub: boolean, sup: boolean) {
  const walk = (node: MdastNode) => {
    if (!node.children) return
    for (let i = 0; i < node.children.length; i++) {
      const child = node.children[i]
      if (child.type === 'text' && child.value) {
        const parts = splitSubSup(child.value, sub, sup)
        if (parts) {
          node.children.splice(i, 1, ...parts)
          i += parts.length - 1
          continue
        }
      }
      walk(child)
    }
  }
  walk(tree)
}

/** sub/sup 序列化回 ~x~ / ^x^（mdast-util-mark 只管 ==x==，这两个得自己写）。
    形状照抄 mdast-util-gfm-strikethrough 的 handleDelete：tracker + state.enter，
    标记要在进入 phrasing 上下文【之前】move，不然会被 unsafe 规则转义成 \~ */
const constructsWithoutSubSup = [
  'autolink',
  'destinationLiteral',
  'destinationRaw',
  'reference',
  'titleQuote',
  'titleApostrophe',
]

function subSupHandler(marker: string, construct: string) {
  return function (node: MdastNode, _parent: unknown, state: any, info: any) {
    const tracker = state.createTracker(info)
    const exit = state.enter(construct)
    let value = tracker.move(marker)
    value += state.containerPhrasing(node, { ...tracker.current(), before: marker, after: marker })
    value += tracker.move(marker)
    exit()
    return value
  }
}

export const subSupToMarkdown = {
  unsafe: [
    { character: '~', inConstruct: ['phrasing'], notInConstruct: constructsWithoutSubSup },
    { character: '^', inConstruct: ['phrasing'], notInConstruct: constructsWithoutSubSup },
  ],
  handlers: {
    subscript: subSupHandler('~', 'subscript'),
    superscript: subSupHandler('^', 'superscript'),
  },
}

/**
 * 往 remark processor 上注册扩展语法（micromark/mdast 扩展 + GFM 单波浪线补丁）。
 * 必须由调用方在 remark-gfm **之后** 执行 —— 两个补丁要改的正是 gfm 推进 data 的那些对象。
 */
export function registerSyntaxExtensions(processor: Processor, switches: SyntaxSwitches) {
  // SAFETY: remark 的 Data 类型没有索引签名，但 micromarkExtensions 等字段就是
  // remark 官方文档约定的数组字段（remark-gfm 自己也是这么往里推的）
  const data = processor.data() as unknown as Record<string, unknown[]>
  const add = (field: string, value: unknown) => {
    ;(data[field] ??= []).push(value)
  }
  // YAML front matter（文件开头的 --- title: ... ---）：Typora 渲染成 md-meta-block，不是横线+段落
  ;(data.micromarkExtensions ??= []).unshift(frontmatter())
  add('fromMarkdownExtensions', frontmatterFromMarkdown())
  add('toMarkdownExtensions', frontmatterToMarkdown())
  // 补丁一：解析侧 —— gfm 扩展是 attach 时就推进 data 的合并对象，单波浪线是闭包选项，
  // 只能从外部把 strikethrough 的 tokenizer 整个换成 singleTilde:false 的版本。
  // 注意 gfm 的合并扩展里 text[126] 是【数组】，整体替换成单个 construct 即可
  for (const ext of data.micromarkExtensions ?? []) {
    const e = ext as { text?: Record<number, unknown> }
    if (e?.text?.[126]) {
      const patched = gfmStrikethroughNoSingleTilde.text
      if (patched) e.text[126] = patched[126]
    }
  }
  // 注：序列化时字面 `~` 仍会被转义成 `\~`（mdast-util-to-markdown 的**内置默认** unsafe
  // 表里就有 `~`，而 options.unsafe 只能增不能减默认项）。这是语义无损的噪音（重新解析
  // 回来仍是 `~`），所以不修；不要以为打了解析侧补丁就顺带解决了它
  // 自动链接开关关闭：移除 GFM autolink-literal 的 tokenizer（显式 [x](url)/<url> 不受影响）
  if (switches.autoLink === false) {
    for (const ext of data.micromarkExtensions ?? []) {
      const e = ext as { text?: Record<number, unknown> }
      if (!e?.text) continue
      const copy: Record<number, unknown> = {}
      for (const [key, val] of Object.entries(e.text)) {
        const isAuto = (x: unknown) =>
          typeof x === 'object' && x !== null && /Autolink$/.test(String((x as { name?: unknown }).name ?? ''))
        if (Array.isArray(val)) {
          const kept = val.filter((x) => !isAuto(x))
          if (kept.length) copy[Number(key)] = kept
        } else if (!isAuto(val)) {
          copy[Number(key)] = val
        }
      }
      e.text = copy
    }
    // mdast-util-gfm 还会在 fromMarkdown 后处理里把 text 里的裸网址转链接（独立于 tokenizer），一起移除。
    // remark-gfm 把 gfmFromMarkdown() 返回的扩展数组整体 push 进来，所以这一层可能是嵌套数组。
    for (const ext of data.fromMarkdownExtensions ?? []) {
      const list = Array.isArray(ext) ? ext : [ext]
      for (const e of list) {
        const item = e as { transforms?: unknown[] }
        if (Array.isArray(item?.transforms)) {
          item.transforms = item.transforms.filter(
            (fn) => !(typeof fn === 'function' && /AutolinkLiterals/i.test(fn.name)),
          )
        }
      }
    }
    // toMarkdown 里 GFM autolink 的 unsafe 规则会把关闭自动链接后的裸网址转义成 `https\://`
    for (const ext of data.toMarkdownExtensions ?? []) {
      const list = Array.isArray(ext) ? ext : [ext]
      for (const e of list) {
        const item = e as { extensions?: unknown[] }
        if (Array.isArray(item?.extensions)) {
          item.extensions = item.extensions.filter((child) => {
            const unsafe = (child as { unsafe?: { character?: string }[] })?.unsafe
            return !(Array.isArray(unsafe) && unsafe.some((u) => u.character === '@'))
          })
        }
      }
    }
  }
  if (switches.highlight) {
    add('micromarkExtensions', pandocMark())
    add('fromMarkdownExtensions', pandocMarkFromMarkdown)
    add('toMarkdownExtensions', pandocMarkToMarkdown)
  }
  if (switches.subscript || switches.superscript) {
    add('toMarkdownExtensions', subSupToMarkdown)
  }
  if (switches.math) {
    // remark-math 是完整的 unified 插件（自带 fromMarkdown/toMarkdown 注册）
    ;(remarkMath as (this: Processor) => void).call(processor)
  }
  // 写入文件的 Markdown 风格：标题 atx/setext、无序列表符号（mdast-util-to-markdown 的扩展对象
  // 顶层键会被合并进 options —— 见其 configure.js 的 default 分支）
  // bulletOther 必须和 bullet 不同（mdast-util-to-markdown 校验），嵌套列表才交替符号
  const bullet = switches.bulletMarker ?? '-'
  const markdownStyle: Record<string, unknown> = {
    bullet,
    setext: switches.headingStyle === 'setext',
  }
  if (bullet === '*') markdownStyle.bulletOther = '+'
  else if (bullet === '+') markdownStyle.bulletOther = '*'
  add('toMarkdownExtensions', markdownStyle)
}

/**
 * remark 把没有 title 的图片解析成 title: null，而 Milkdown 的 imageSchema 只接受 string，
 * 会在构造 ProseMirror 节点时抛 RangeError，整张图片从文档里消失。
 * 在交给 Milkdown 之前把缺失的 title 补成空串（保留显式 title）。
 */
export function normalizeImageTitles(tree: MdastNode) {
  if (tree.type === 'image' && tree.title == null) tree.title = ''
  for (const child of tree.children ?? []) normalizeImageTitles(child)
}

/**
 * 下标/上标的 mdast transformer（在 parse 之后跑，把 text 里的 ~x~ / ^x^ 拆成节点）。
 * 与 registerSyntaxExtensions 配对使用 —— `syntaxRemarkPlugins()` 按正确顺序返回两者。
 */
export function syntaxTransformer(switches: SyntaxSwitches) {
  return () => (tree: MdastNode) => {
    normalizeImageTitles(tree)
    transformSubSup(tree, switches.subscript, switches.superscript)
    if (switches.autoLink) transformAutoLink(tree)
    if (switches.emoji) transformEmoji(tree)
  }
}

/**
 * App 与单测共用的注册入口：按正确顺序返回两个 remark 插件。
 * 单测直接跑这个（和线上完全同一条路径），避免「测试跑的是副本」那种漂移。
 */
export function syntaxRemarkPlugins(
  switches: SyntaxSwitches,
): [((this: Processor) => void), (() => (tree: MdastNode) => void)] {
  return [
    function (this: Processor) {
      registerSyntaxExtensions(this, switches)
    },
    syntaxTransformer(switches),
  ]
}
