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
import { gfmAutolinkLiteral } from 'micromark-extension-gfm-autolink-literal'
import { gfmFootnote } from 'micromark-extension-gfm-footnote'
import { gfmStrikethrough } from 'micromark-extension-gfm-strikethrough'
import { gfmTable } from 'micromark-extension-gfm-table'
import { gfmTaskListItem } from 'micromark-extension-gfm-task-list-item'
import { gfmAutolinkLiteralFromMarkdown, gfmAutolinkLiteralToMarkdown } from 'mdast-util-gfm-autolink-literal'
import { gfmFootnoteFromMarkdown, gfmFootnoteToMarkdown } from 'mdast-util-gfm-footnote'
import { gfmStrikethroughFromMarkdown, gfmStrikethroughToMarkdown } from 'mdast-util-gfm-strikethrough'
import { gfmTableFromMarkdown, gfmTableToMarkdown } from 'mdast-util-gfm-table'
import { gfmTaskListItemFromMarkdown, gfmTaskListItemToMarkdown } from 'mdast-util-gfm-task-list-item'
import { frontmatter } from 'micromark-extension-frontmatter'
import { frontmatterFromMarkdown, frontmatterToMarkdown } from 'mdast-util-frontmatter'
import type { Processor } from 'unified'
import remarkMath from 'remark-math'
import { EMOJI_SHORTCODES } from './emojiShortcodes.ts'

/**
 * 在 Markdown 文本的代码区之外应用转换：跳过围栏代码块（``` / ~~~）、4 空格/tab 缩进代码行、
 * 以及行内代码片段（支持多个反引号包裹）。很多解析前/序列化后的文本预处理都要用，
 * 不能直接对整篇字符串跑正则（会改写用户代码块内容）。
 */
function mapMarkdownOutsideCode(markdown: string, transformSegment: (segment: string) => string): string {
  const lines = markdown.split('\n')
  let fence: string | null = null
  const outLines: string[] = []
  for (const line of lines) {
    const fenceMatch = /^ {0,3}(`{3,}|~{3,})/.exec(line)
    if (fence) {
      // 围栏内原样保留；遇到同字符且长度不短的闭合围栏结束
      outLines.push(line)
      if (fenceMatch && fenceMatch[1][0] === fence[0] && fenceMatch[1].length >= fence.length) fence = null
      continue
    }
    if (fenceMatch) {
      fence = fenceMatch[1]
      outLines.push(line)
      continue
    }
    // 缩进代码块（4 空格 / tab 开头）原样保留
    if (/^( {4}|\t)/.test(line)) {
      outLines.push(line)
      continue
    }
    // 按行内代码片段拆开：只转换代码外的部分。
    // 反引号未闭合时按普通文本保留并前进（旧实现 indexOf 返回 i 会原地死循环）；
    // 反斜杠转义的 \` 不算代码分隔符。
    let out = ''
    let plain = ''
    const flushPlain = () => {
      if (plain) {
        out += transformSegment(plain)
        plain = ''
      }
    }
    let i = 0
    while (i < line.length) {
      if (line[i] === '\\' && i + 1 < line.length) {
        plain += line.slice(i, i + 2)
        i += 2
        continue
      }
      if (line[i] === '`') {
        let ticks = 0
        while (line[i + ticks] === '`') ticks++
        // 找与起始长度相同的闭合反引号串（CommonMark code span 规则）
        let j = i + ticks
        let close = -1
        while (j < line.length) {
          if (line[j] === '`') {
            let run = 0
            while (line[j + run] === '`') run++
            if (run === ticks) {
              close = j
              break
            }
            j += run
          } else {
            j += 1
          }
        }
        if (close >= 0) {
          flushPlain()
          out += line.slice(i, close + ticks)
          i = close + ticks
        } else {
          // 未闭合：当普通文本保留，继续处理同一行后面的内容
          plain += line.slice(i, i + ticks)
          i += ticks
        }
        continue
      }
      plain += line[i]
      i += 1
    }
    flushPlain()
    outLines.push(out)
  }
  return outLines.join('\n')
}

const IMAGE_OPEN = String.raw`(!\[(?:\\.|[^\]\\\n])*\]\(\s*)`
const IMAGE_DEST = String.raw`((?:[^()\n]|\([^()\n]*\))+?)`
const IMAGE_SIZE_DIM = String.raw`(?:(\d+)x(\d+)|(\d+)|x(\d+))`

/** Typora 图片尺寸语法 `![alt](src =300x200)` / `=300` / `=x200`：解析前转成合法 Markdown title，序列化后去掉引号 */
export function preprocessImageSizeSyntax(md: string): string {
  const re = new RegExp(`${IMAGE_OPEN}${IMAGE_DEST}(\\s+=)${IMAGE_SIZE_DIM}(\\s*\\))`, 'g')
  return mapMarkdownOutsideCode(md, (segment) =>
    segment.replace(
      re,
      (_m, open: string, dest: string, _eq: string, w1: string | undefined, h1: string | undefined, w2: string | undefined, h2: string | undefined, close: string) => {
        const dim = w1 != null && h1 != null ? `${w1}x${h1}` : w2 != null ? w2 : `x${h2}`
        return `${open}${dest} "=${dim}"${close}`
      },
    ),
  )
}

/** 把序列化后 `![alt](src "=300x200")` 还原成 Typora 的 `![alt](src =300x200)`（跳过代码区） */
export function postprocessImageSizeSyntax(md: string): string {
  const re = new RegExp(`${IMAGE_OPEN}${IMAGE_DEST}\\s+"=((?:\\d+x\\d+)|(?:\\d+)|(?:x\\d+))"\\)`, 'g')
  return mapMarkdownOutsideCode(md, (segment) =>
    segment.replace(re, (_m, open: string, dest: string, dim: string) => `${open}${dest} =${dim})`),
  )
}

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
  label?: string | null
  identifier?: string
  referenceType?: string
  children?: MdastNode[]
  position?: {
    start?: { offset?: number }
    end?: { offset?: number }
  }
}

/**
 * 把 mark 首尾的空白文本拆出来放到节点前后：ProseMirror 的 mark 序列化（Milkdown #moveSpaces）
 * 本来就会把 mark 边缘空格移到 mark 外；在 mdast 解析阶段先拆好，能让 PM 文档在两次 round-trip 间保持一致。
 */
function splitEdgeSpaces(nodes: MdastNode[]): { before: string; inner: MdastNode[]; after: string } {
  let before = ''
  let after = ''
  const inner = nodes.map((n) => ({ ...n }))
  if (inner.length && inner[0].type === 'text') {
    const raw = String(inner[0].value ?? '')
    const stripped = raw.trimStart()
    before = raw.slice(0, raw.length - stripped.length)
    inner[0] = { ...inner[0], value: stripped }
  }
  if (inner.length && inner[inner.length - 1].type === 'text') {
    const raw = String(inner[inner.length - 1].value ?? '')
    const stripped = raw.trimEnd()
    after = raw.slice(stripped.length)
    inner[inner.length - 1] = { ...inner[inner.length - 1], value: stripped }
  }
  const nonEmpty = inner.filter((n) => !(n.type === 'text' && !n.value))
  return { before, inner: nonEmpty, after }
}

function pushText(out: MdastNode[], value: string) {
  if (!value) return
  const last = out[out.length - 1]
  if (last?.type === 'text') last.value = String(last.value ?? '') + value
  else out.push({ type: 'text', value })
}

/**
 * 把 text 节点里的 ~x~ / ^x^ 切成 subscript / superscript 节点（mdast 层，在 GFM 之后跑）。
 * `escaped` 是 value 中来自源码反斜杠转义/字符引用的下标（由 transformSubSup 按节点位置算出），
 * 这些位置不能当作语法分隔符，否则 `\~x\~` 这种作者想保留的字面量会被误转成下标。
 */
export function splitSubSup(
  value: string,
  sub: boolean,
  sup: boolean,
  escaped?: ReadonlySet<number>,
): MdastNode[] | null {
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
    const end = idx + m[0].length - 1
    let hasEscaped = false
    if (escaped && escaped.size) {
      for (let i = idx; i <= end; i++) {
        if (escaped.has(i)) {
          hasEscaped = true
          break
        }
      }
    }
    if (hasEscaped) continue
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

/**
 * 把 raw 源码片段解码回 value 时，记录哪些 value 下标来自反斜杠转义或字符引用。
 * 对不上的复杂写法保守地全部标记，宁可少转换也不改写作者的字面量。
 */
function escapedValueIndices(value: string, raw: string): Set<number> {
  const escaped = new Set<number>()
  let i = 0
  let j = 0
  while (i < value.length) {
    if (j >= raw.length) {
      for (let k = i; k < value.length; k++) escaped.add(k)
      break
    }
    if (raw[j] === '\\') {
      if (raw[j + 1] === '\r' && raw[j + 2] === '\n') {
        j += 3
        continue
      }
      if (raw[j + 1] === '\n') {
        j += 2
        continue
      }
      escaped.add(i)
      i += 1
      j += 2
      continue
    }
    if (raw[j] === value[i]) {
      i += 1
      j += 1
      continue
    }
    if (raw[j] === '&') {
      const semi = raw.indexOf(';', j + 1)
      if (semi > j + 1 && semi - j <= 12) {
        const entity = raw.slice(j, semi + 1)
        let decoded: string | null = null
        if (entity === '&amp;') decoded = '&'
        else if (entity === '&lt;') decoded = '<'
        else if (entity === '&gt;') decoded = '>'
        else if (entity === '&quot;') decoded = '"'
        else if (entity === '&apos;') decoded = "'"
        else if (entity === '&nbsp;') decoded = '\u00a0'
        else {
          const num = /^&#(?:x([0-9a-f]+)|(\d+));$/i.exec(entity)
          if (num) {
            const code = num[1] ? parseInt(num[1], 16) : parseInt(num[2] ?? '0', 10)
            if (code > 0 && code <= 0x10ffff) decoded = String.fromCodePoint(code)
          }
        }
        if (decoded !== null && value.startsWith(decoded, i)) {
          for (let k = 0; k < decoded.length; k++) escaped.add(i + k)
          i += decoded.length
          j = semi + 1
          continue
        }
      }
    }
    for (let k = i; k < value.length; k++) escaped.add(k)
    break
  }
  return escaped
}

/** 递归重写 mdast：text 节点里的 ~x~ / ^x^ → subscript / superscript 节点 */
export function transformSubSup(tree: MdastNode, sub: boolean, sup: boolean, source?: string) {
  const walk = (node: MdastNode) => {
    if (!node.children) return
    for (let i = 0; i < node.children.length; i++) {
      const child = node.children[i]
      if (child.type === 'text' && child.value) {
        let escaped: Set<number> | undefined
        const start = child.position?.start?.offset
        const end = child.position?.end?.offset
        if (source && start != null && end != null) {
          const raw = source.slice(start, end)
          if (raw.includes('\\') || raw.includes('&')) {
            escaped = escapedValueIndices(child.value, raw)
          }
        }
        const parts = splitSubSup(child.value, sub, sup, escaped)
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
 * 往 remark processor 上注册 GFM 基础语法与扩展语法（micromark/mdast 扩展）。
 *
 * GFM 在这里**受控注册**：调用方不要再单独注册 remark-gfm。
 * - 删除线直接按 singleTilde:false 构造（Typora 只有 ~~x~~，~x~ 留给下标）；
 * - autoLink 关闭时根本不注册 autolink 的 tokenizer / fromMarkdown transform / toMarkdown unsafe，
 *   不依赖上游函数名或内部数据结构做后处理删除（上游改名/压缩后也不会静默失效）。
 */

/**
 * 「解析 Markdown 时允许并转化 Unicode 标点」：在送入 Markdown 解析器前把常见 Unicode 标点
 * 当作 ASCII 语法符号处理（》→ > 引用；链接/图片标题里的弯引号 → ASCII 引号）。
 * 只用于解析入口（WYSIWYG / 分栏预览），源码模式不看它。
 *
 * 必须跳过代码区域：围栏代码块（``` / ~~~）、缩进代码块、行内代码片段里的 `》` 和弯引号是代码原文，
 * 改了会在保存时永久改写代码内容。标题里的引号按内部是否有 `'` / `"` 选择安全定界符，
 * 避免把 `“don't”` 变成非法单引号标题导致链接解析失败、保存后丢链接。
 */
export function preprocessUnicodePunctuation(markdown: string): string {
  const convertTitle = (a: string, b: string): string => {
    const title = b
    if (!title.includes("'")) return `](${a}'${title}')`
    if (!title.includes('"')) return `](${a}"${title}")`
    return `](${a}'${title.replace(/'/g, "\\'")}')`
  }
  return mapMarkdownOutsideCode(markdown, (seg) => {
    let out = seg.replace(/^([ \t]*)[》＞][ \t]?/gm, '$1> ')
    out = out.replace(/\]\(([^()\n]*?)[‘’]([^()\n]*?)[‘’]\)/g, (_, a: string, b: string) => convertTitle(a, b))
    out = out.replace(/\]\(([^()\n]*?)[“”]([^()\n]*?)[“”]\)/g, (_, a: string, b: string) => convertTitle(a, b))
    return out
  })
}

export function registerSyntaxExtensions(processor: Processor, switches: SyntaxSwitches) {
  // SAFETY: remark 的 Data 类型没有索引签名，但 micromarkExtensions 等字段就是
  // remark 官方文档约定的数组字段（remark-gfm 自己也是这么往里推的）
  const data = processor.data() as unknown as Record<string, unknown[]>
  const add = (field: string, value: unknown) => {
    ;(data[field] ??= []).push(value)
  }
  // YAML front matter（文件开头的 --- title: ... ---）：Typora 渲染成 md-meta-block，不是横线+段落
  ;(data.micromarkExtensions ??= []).unshift(frontmatter())

  // ── GFM（与 remark-gfm 相同的子扩展，按开关决定是否启用 autolink literal）──
  const autolink = switches.autoLink !== false
  if (autolink) add('micromarkExtensions', gfmAutolinkLiteral())
  add('micromarkExtensions', gfmFootnote())
  add('micromarkExtensions', gfmStrikethrough({ singleTilde: false }))
  add('micromarkExtensions', gfmTable())
  add('micromarkExtensions', gfmTaskListItem())

  if (autolink) add('fromMarkdownExtensions', gfmAutolinkLiteralFromMarkdown())
  add('fromMarkdownExtensions', gfmFootnoteFromMarkdown())
  add('fromMarkdownExtensions', gfmStrikethroughFromMarkdown())
  add('fromMarkdownExtensions', gfmTableFromMarkdown())
  add('fromMarkdownExtensions', gfmTaskListItemFromMarkdown())
  add('fromMarkdownExtensions', frontmatterFromMarkdown())
  add('fromMarkdownExtensions', paragraphSyntaxFromMarkdown)

  if (autolink) add('toMarkdownExtensions', gfmAutolinkLiteralToMarkdown())
  add('toMarkdownExtensions', gfmFootnoteToMarkdown())
  add('toMarkdownExtensions', gfmStrikethroughToMarkdown())
  add('toMarkdownExtensions', gfmTableToMarkdown())
  add('toMarkdownExtensions', gfmTaskListItemToMarkdown())
  add('toMarkdownExtensions', frontmatterToMarkdown())
  add('toMarkdownExtensions', underlineToMarkdown)
  add('toMarkdownExtensions', tocToMarkdown)
  add('toMarkdownExtensions', linkDefinitionToMarkdown)
  // 在 stringify 前把 underline 旁边的纯空白文本编码为 &#x20;：防止尾部空格被 CommonMark 当行尾空白吞掉或变成硬换行
  processor.use(function (this: Processor) {
    const prevCompiler = this.compiler
    if (!prevCompiler) return
    // SAFETY: 仅转发 unified compiler 的签名，运行时由 remark-stringify 提供
    this.compiler = ((node: MdastNode, file: unknown) => {
      encodeUnderlineEdgeSpaces(node)
      return (prevCompiler as (n: unknown, f: unknown) => unknown).call(this, node, file)
    }) as unknown as typeof prevCompiler
  })
  // 注：序列化时字面 `~` 仍会被转义成 `\~`（mdast-util-to-markdown 的**内置默认** unsafe
  // 表里就有 `~`，而 options.unsafe 只能增不能减默认项）。这是语义无损的噪音（重新解析
  // 回来仍是 `~`），所以不修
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
 * 把行内 HTML `<u>...</u>` 转成 underline mdast 节点（与 underline mark schema 的 parseMarkdown 对应）。
 * 用深度计数配对 `<u>`/`</u>`，支持嵌套 `<u>`（内层先转成 underline，外层拍平合并）；mark 首尾空格拆为外侧
 * 普通文本节点，避免 PM mark 边缘空格导致序列化位置漂移。
 */
export function transformUnderline(tree: MdastNode) {
  const isOpenU = (n: MdastNode) =>
    n.type === 'html' && /^<u(?:\s[^>]*)?>$/i.test(String(n.value ?? '').trim())
  const isCloseU = (n: MdastNode) =>
    n.type === 'html' && /^<\/u\s*>$/i.test(String(n.value ?? '').trim())

  const walk = (node: MdastNode) => {
    const children = node.children
    if (!children?.length) return
    for (const child of children) walk(child)
    const out: MdastNode[] = []
    let i = 0
    while (i < children.length) {
      const child = children[i]
      if (isOpenU(child)) {
        let depth = 1
        let end = -1
        for (let j = i + 1; j < children.length; j++) {
          if (isOpenU(children[j])) depth++
          else if (isCloseU(children[j])) {
            depth--
            if (depth === 0) {
              end = j
              break
            }
          }
        }
        if (end > i) {
          // 先对内部切片递归转换（切片里嵌套的 <u>…</u> 也会被转成 underline 节点），再拍平合并
          const sliceRoot: MdastNode = { type: 'root', children: children.slice(i + 1, end) }
          walk(sliceRoot)
          const { before, inner, after } = splitEdgeSpaces(sliceRoot.children ?? [])
          const flatInner: MdastNode[] = []
          for (const n of inner) {
            if (n.type === 'underline' && n.children) flatInner.push(...n.children)
            else flatInner.push(n)
          }
          const cleaned = splitEdgeSpaces(flatInner).inner
          pushText(out, before)
          if (cleaned.length) out.push({ type: 'underline', children: cleaned })
          else pushText(out, inner.map((n) => n.value ?? '').join(''))
          pushText(out, after)
          i = end + 1
          continue
        }
      }
      out.push(child)
      i++
    }
    node.children = out
  }
  walk(tree)
}

function encodeUnderlineEdgeSpaces(tree: MdastNode) {
  const visit = (node: MdastNode) => {
    const children = node.children
    if (!children?.length) return
    for (const child of children) visit(child)
    for (let i = 0; i < children.length; i++) {
      const child = children[i]
      if (child.type !== 'text') continue
      const raw = String(child.value ?? '')
      if (!raw || raw.trim() !== '') continue
      if (children[i - 1]?.type === 'underline' || children[i + 1]?.type === 'underline') {
        children[i] = {
          type: 'html',
          value: raw.replace(/ /g, '&#x20;').replace(/\t/g, '&#9;'),
        }
      }
    }
  }
  visit(tree)
}

/** 自定义 underline mdast 节点序列化为 `<u>...</u>`（Typora 的原始语法）。 */
const underlineToMarkdown = {
  handlers: {
    underline(
      node: { children?: MdastNode[] },
      _parent: unknown,
      state: {
        enter: (t: string) => () => void
        containerPhrasing: (node: unknown, info: unknown) => string
      },
      info: unknown,
    ) {
      const { inner } = splitEdgeSpaces(node.children ?? [])
      if (!inner.length) return ''
      const exit = state.enter('phrasing')
      const value = state.containerPhrasing({ type: 'root', children: inner }, info)
      exit()
      return `<u>${value}</u>`
    },
  },
}

/** 顶层段落整段为 `[TOC]`（不区分大小写）时转为 `toc` 块节点，序列化写回 `[TOC]`（不被转义成 `\[TOC]`）。 */
const tocToMarkdown = {
  handlers: {
    toc: () => '[TOC]',
  },
}

const linkDefinitionToMarkdown = {
  handlers: {
    link_definition(
      node: { label?: string; url?: string },
      _parent: unknown,
      state: { safe: (s: string, info?: Record<string, unknown>) => string },
    ) {
      const label = state.safe(String(node.label ?? 'ref'), { before: '[', after: ']' })
      const url = String(node.url ?? '').trim()
      const dest = !url || /[\0- ]/.test(url) ? `<${url}>` : state.safe(url, { before: '', after: '\n' })
      return `[${label}]: ${dest}`
    },
  },
}

/**
 * 在 fromMarkdown 阶段执行（早于 remarkInlineLinks）：
 * - 独占一段的 `[TOC]` 转成 toc 节点；
 * - CommonMark `definition` 在 remarkInlineLinks 里会被直接删除（它假定引用链接都会转成内联 link），
 *   转成自定义 link_definition 保留下来，由 Milkdown 的 linkDefinitionSchema 渲染并原样写回。
 */
const paragraphSyntaxFromMarkdown = {
  transforms: [
    (tree: MdastNode) => {
      if (!tree.children) return
      const next: MdastNode[] = []
      for (const child of tree.children) {
        if (child.type === 'paragraph' && child.children?.length === 1) {
          const only = child.children[0]
          if (only.type === 'text' && /^\[TOC\]$/i.test(String(only.value ?? '').trim())) {
            next.push({ type: 'toc' })
            continue
          }
        }
        if (child.type === 'definition') {
          const label = String(child.label ?? child.identifier ?? '')
          if (label && !label.startsWith('^')) {
            next.push({ type: 'link_definition', label, url: String(child.url ?? '') })
            continue
          }
        }
        next.push(child)
      }
      tree.children = next
    },
  ],
}

/**
 * 下标/上标的 mdast transformer（在 parse 之后跑，把 text 里的 ~x~ / ^x^ 拆成节点）。
 * 与 registerSyntaxExtensions 配对使用 —— `syntaxRemarkPlugins()` 按正确顺序返回两者。
 */
export function syntaxTransformer(switches: SyntaxSwitches) {
  return () => (tree: MdastNode, file?: { value?: unknown }) => {
    const source = typeof file?.value === 'string' ? file.value : undefined
    normalizeImageTitles(tree)
    transformUnderline(tree)
    transformSubSup(tree, switches.subscript, switches.superscript, source)
    if (switches.autoLink !== false) transformAutoLink(tree)
    if (switches.emoji) transformEmoji(tree)
  }
}

/**
 * App 与单测共用的注册入口：按正确顺序返回两个 remark 插件。
 * 单测直接跑这个（和线上完全同一条路径），避免「测试跑的是副本」那种漂移。
 */
export function syntaxRemarkPlugins(
  switches: SyntaxSwitches,
): [((this: Processor) => void), (() => (tree: MdastNode, file?: { value?: unknown }) => void)] {
  return [
    function (this: Processor) {
      registerSyntaxExtensions(this, switches)
    },
    syntaxTransformer(switches),
  ]
}
