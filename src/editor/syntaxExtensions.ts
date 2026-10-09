/**
 * Typora 的「Markdown 扩展语法」开关（偏好设置 → Markdown 语法）：
 *   高亮 ==x== / 下标 ~x~ / 上标 ^x^ / 内联公式 $x$（KaTeX）。
 * 默认全关（Typora 出厂行为）。开关在编辑器创建时读，改动由 App 重挂编辑器生效
 * （同 Typora 的「重启后生效」）。
 *
 * 实现路线（都是 remark/mdast 层，不碰 micromark tokenizer）：
 * - 高亮：micromark-extension-mark（pandoc ==x==）+ mdast-util-mark，现成。
 * - 上下标：mdast 层切分 text 节点（~x~ / ^x^）。需要先关掉 GFM 的单波浪线删除线
 *   （否则 ~x~ 会被 GFM 抢走；Typora 的删除线本来就是 ~~x~~ 双波浪线）。
 *   单上标 ^x^ 没有冲突，不用动 GFM。
 * - 行内公式：remark-math + KaTeX node view。$$块级$$ 也一并注册了 math_block，
 *   不然文档里碰到 $$ 会因为 schema 没有对应节点而解析失败。
 */
import { $inputRule, $markSchema, $nodeSchema, $remark, $view } from '@milkdown/kit/utils'
import { markRule } from '@milkdown/kit/prose'
import { pandocMark } from 'micromark-extension-mark'
import { pandocMarkFromMarkdown, pandocMarkToMarkdown } from 'mdast-util-mark'
import { gfmStrikethrough } from 'micromark-extension-gfm-strikethrough'
import type { Processor } from 'unified'
import remarkMath from 'remark-math'
import katex from 'katex'
import 'katex/dist/katex.min.css'

// 单波浪线删除线的关闭版：Typora 的删除线只有 ~~x~~，GFM 默认连 ~x~ 也算，
// 会把文档里的 ~2~ 在保存时归一成 ~~2~~（脏写）。无条件打补丁，~x~ 留着给下标。
const gfmStrikethroughNoSingleTilde = gfmStrikethrough({ singleTilde: false })

export interface SyntaxSwitches {
  highlight: boolean
  subscript: boolean
  superscript: boolean
  math: boolean
}

type MdastNode = {
  type: string
  value?: string
  children?: MdastNode[]
}

/** 把 text 节点里的 ~x~ / ^x^ 切成 subscript / superscript 节点（mdast 层，在 GFM 之后跑） */
function splitSubSup(value: string, sub: boolean, sup: boolean): MdastNode[] | null {
  // 一次扫完两个语法；[^~\n] 保证 ~~ 不会误配（GFM 的双波浪线已在 micromark 层处理掉，
  // 剩下未被认领的 ~~ 片段不该被单个 ~ 规则拆开）
  const pattern = new RegExp(
    [
      sub ? '~([^~\\n]+)~' : null,
      sup ? '\\^([^^\\n]+)\\^' : null,
    ]
      .filter(Boolean)
      .join('|'),
    'g',
  )
  if (!pattern.source) return null
  let out: MdastNode[] | null = null
  let last = 0
  for (const m of value.matchAll(pattern)) {
    const idx = m.index ?? 0
    if (idx > last) (out ??= []).push({ type: 'text', value: value.slice(last, idx) })
    ;(out ??= []).push({
      type: m[1] != null ? 'subscript' : 'superscript',
      children: [{ type: 'text', value: m[1] ?? m[2] ?? '' }],
    })
    last = idx + m[0].length
  }
  if (!out) return null
  if (last < value.length) out.push({ type: 'text', value: value.slice(last) })
  return out
}

/** 递归重写 mdast：text 节点里的 ~x~ / ^x^ → subscript / superscript 节点 */
function transformSubSup(tree: MdastNode, sub: boolean, sup: boolean) {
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
    标记要在进入 phrasing 上下文【之前】 move，不然会被 unsafe 规则转义成 \~ */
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

const subSupToMarkdown = {
  unsafe: [
    { character: '~', inConstruct: ['phrasing'], notInConstruct: constructsWithoutSubSup },
    { character: '^', inConstruct: ['phrasing'], notInConstruct: constructsWithoutSubSup },
  ],
  handlers: {
    subscript: subSupHandler('~', 'subscript'),
    superscript: subSupHandler('^', 'superscript'),
  },
}

/** 按开关组装的 remark 插件：注册 micromark/mdast 扩展 + GFM 单波浪线补丁 */
export function remarkSyntax(switches: SyntaxSwitches) {
  return $remark('inkmarkSyntax', () => {
    return function (this: Processor) {
      // SAFETY: remark 的 Data 类型没有索引签名，但 micromarkExtensions 等字段就是
      // remark 官方文档约定的数组字段（remark-gfm 自己也是这么往里推的）
      const data = this.data() as unknown as Record<string, unknown[]>
      const add = (field: string, value: unknown) => {
        ;(data[field] ??= []).push(value)
      }
      // 无条件打单波浪线补丁（见上方常量注释）。gfm 扩展是 attach 时就推进 data 的
      // 合并对象，单波浪线是闭包选项，只能从外部把 strikethrough 的 tokenizer 整个换掉。
      // 注意 gfm 的合并扩展里 text[126] 是【数组】，整体替换成单个 construct 即可
      const exts = (data.micromarkExtensions ??= [])
      for (const ext of exts) {
        const e = ext as { text?: Record<number, unknown> }
        if (e?.text?.[126]) {
          const patched = gfmStrikethroughNoSingleTilde.text
          if (patched) e.text[126] = patched[126]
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
        ;(remarkMath as (this: Processor) => void).call(this)
      }
    }
  })
}

/** 下标/上标的 mdast transformer（在 parse 后跑） */
export function subSupTransformer(switches: SyntaxSwitches) {
  return $remark('inkmarkSubSupTransform', () => {
    return () => (tree: MdastNode) => {
      transformSubSup(tree, switches.subscript, switches.superscript)
    }
  })
}

/** 高亮 ==x== → <mark>（Typora 的 mark 样式 base.css 自带） */
export const highlightSchema = $markSchema('mark', () => ({
  inclusive: false,
  parseDOM: [{ tag: 'mark' }],
  toDOM: () => ['mark', 0] as const,
  parseMarkdown: {
    match: (node: { type: string }) => node.type === 'mark',
    runner: (state: any, node: MdastNode, markType: any) => {
      state.openMark(markType)
      state.next(node.children)
      state.closeMark(markType)
    },
  },
  toMarkdown: {
    match: (mark: any) => mark.type.name === 'mark',
    runner: (state: any, mark: any) => {
      state.withMark(mark, 'mark')
    },
  },
}))

/** 下标 ~x~ → <sub> */
export const subscriptSchema = $markSchema('subscript', () => ({
  inclusive: false,
  parseDOM: [{ tag: 'sub' }],
  toDOM: () => ['sub', 0] as const,
  parseMarkdown: {
    match: (node: { type: string }) => node.type === 'subscript',
    runner: (state: any, node: MdastNode, markType: any) => {
      state.openMark(markType)
      state.next(node.children)
      state.closeMark(markType)
    },
  },
  toMarkdown: {
    match: (mark: any) => mark.type.name === 'subscript',
    runner: (state: any, mark: any) => {
      state.withMark(mark, 'subscript')
    },
  },
}))

/** 上标 ^x^ → <sup> */
export const superscriptSchema = $markSchema('superscript', () => ({
  inclusive: false,
  parseDOM: [{ tag: 'sup' }],
  toDOM: () => ['sup', 0] as const,
  parseMarkdown: {
    match: (node: { type: string }) => node.type === 'superscript',
    runner: (state: any, node: MdastNode, markType: any) => {
      state.openMark(markType)
      state.next(node.children)
      state.closeMark(markType)
    },
  },
  toMarkdown: {
    match: (mark: any) => mark.type.name === 'superscript',
    runner: (state: any, mark: any) => {
      state.withMark(mark, 'superscript')
    },
  },
}))

/** 输入即时转换（Typora 的即时渲染）：打上闭合符号那段文字就变成对应格式。
    必须在 gfm 的删除线规则【之前】注册（下标要抢单波浪线；删除线的规则 ~{1,2} 连单个 ~ 也吃）。
    (?<!~) 保证 ~~x~~ 不会被下标规则半路抢走（打到第一个闭合 ~ 时不能误触发）。 */
export const highlightInputRule = $inputRule((ctx) =>
  markRule(/(?<!=)==([^=\n]+)==$/, highlightSchema.type(ctx)),
)
export const subscriptInputRule = $inputRule((ctx) =>
  markRule(/(?<!~)~([^~\n]+)~$/, subscriptSchema.type(ctx)),
)
export const superscriptInputRule = $inputRule((ctx) =>
  markRule(/(?<!\^)\^([^^\n]+)\^$/, superscriptSchema.type(ctx)),
)

/** 行内公式 $x$ → KaTeX 渲染的 <span class="math-inline"> */
export const mathInlineSchema = $nodeSchema('math_inline', () => ({
  inline: true,
  group: 'inline',
  atom: true,
  selectable: true,
  attrs: { value: { default: '' } },
  parseDOM: [],
  toDOM: (node: any) => ['span', { class: 'math-inline', 'data-value': node.attrs.value }],
  parseMarkdown: {
    match: (node: { type: string }) => node.type === 'inlineMath',
    runner: (state: any, node: MdastNode, type: any) => {
      state.addNode(type, { value: node.value ?? '' })
    },
  },
  toMarkdown: {
    match: (node: any) => node.type.name === 'math_inline',
    runner: (state: any, node: any) => {
      state.addNode('inlineMath', undefined, undefined, { value: node.attrs.value })
    },
  },
}))

/** 块级公式 $$x$$ → KaTeX displayMode。注册它是为了文档里碰到 $$ 时不会解析失败 */
export const mathBlockSchema = $nodeSchema('math_block', () => ({
  group: 'block',
  atom: true,
  selectable: true,
  attrs: { value: { default: '' } },
  parseDOM: [],
  toDOM: (node: any) => ['div', { class: 'math-block', 'data-value': node.attrs.value }],
  parseMarkdown: {
    match: (node: { type: string }) => node.type === 'math',
    runner: (state: any, node: MdastNode, type: any) => {
      state.addNode(type, { value: node.value ?? '' })
    },
  },
  toMarkdown: {
    match: (node: any) => node.type.name === 'math_block',
    runner: (state: any, node: any) => {
      state.addNode('math', undefined, undefined, { value: node.attrs.value })
    },
  },
}))

/** KaTeX 渲染的 node view（渲染失败就显示源码，不炸编辑器） */
function katexView(displayMode: boolean) {
  return (initialNode: any) => {
    let node = initialNode
    const dom = document.createElement(displayMode ? 'div' : 'span')
    dom.className = displayMode ? 'math-block' : 'math-inline'
    const render = () => {
      try {
        katex.render(node.attrs.value, dom, { throwOnError: false, displayMode })
      } catch {
        dom.textContent = node.attrs.value
      }
    }
    render()
    return {
      dom,
      update(next: any) {
        if (next.type.name !== node.type.name) return false
        if (next.attrs.value !== node.attrs.value) {
          node = next
          render()
        }
        return true
      },
    }
  }
}

export const mathInlineView = $view(mathInlineSchema.node, () => katexView(false))
export const mathBlockView = $view(mathBlockSchema.node, () => katexView(true))
