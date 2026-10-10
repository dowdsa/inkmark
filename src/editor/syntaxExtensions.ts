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
import { $inputRule, $markSchema, $nodeSchema, $prose, $remark, $view } from '@milkdown/kit/utils'
import { markRule } from '@milkdown/kit/prose'
import { Plugin, PluginKey } from '@milkdown/kit/prose/state'
import type { Node as PMNode } from '@milkdown/kit/prose/model'
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view'
import { NodeSelection } from '@milkdown/kit/prose/state'
import { pandocMark } from 'micromark-extension-mark'
import { pandocMarkFromMarkdown, pandocMarkToMarkdown } from 'mdast-util-mark'
import { gfmStrikethrough } from 'micromark-extension-gfm-strikethrough'
import type { Processor } from 'unified'
import remarkMath from 'remark-math'
import katex from 'katex'
import mermaid from 'mermaid'
import diagramJsUrl from '../typora/diagram.min.js?url'
import 'katex/dist/katex.min.css'

// 单波浪线删除线的关闭版：Typora 的删除线只有 ~~x~~，GFM 默认连 ~x~ 也算，
// 会把文档里的 ~2~ 在保存时归一成 ~~2~~（脏写）。无条件打补丁，~x~ 留着给下标。
const gfmStrikethroughNoSingleTilde = gfmStrikethrough({ singleTilde: false })

export interface SyntaxSwitches {
  highlight: boolean
  subscript: boolean
  superscript: boolean
  math: boolean
  diagram: boolean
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

/* ── mermaid 图表 ───────────────────────────────────────────────────────────
   ```mermaid 代码块下方渲染一张图（widget 装饰器）。代码块本体不动（还是 CodeMirror），
   图按内容哈希做 widget key：内容没变装饰对象就不变、SVG DOM 复用；变了一个块只重渲一张图。
   装饰集是 state field 增量映射（同 taskCheckbox 的性能教训：全量重建会拖死大文档）。 */

let mermaidSeq = 0
let mermaidReady = false

function ensureMermaid() {
  if (!mermaidReady) {
    mermaidReady = true
    // Typora 的 diagram/css/mermaid.css 定义的四个变量：default 主题（经典紫节点）、
    // 流程图曲线 linear、序列图 simple
    mermaid.initialize({
      startOnLoad: false,
      theme: 'default',
      flowchart: { curve: 'linear' },
    })
  }
}

function simpleHash(s: string): string {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return h.toString(36)
}

/**
 * 把 mermaid 产出的 SVG 字符串解析成可插入文档的元素。
 * 不能只用 image/svg+xml：mermaid 的 htmlLabels（标签里有 `<br>` 时走这条路）输出的是
 * **HTML 写法**，`<br>` 不闭合，严格 XML 解析会报 "Opening and ending tag mismatch: br"，
 * 于是所有带换行标签的图都退化成源码。所以 XML 失败就按 HTML 再解析一次。
 * DOMParser 本身不执行脚本，但摘掉 `<script>` 再入文档，免得把字符串当 HTML 解析时留下隐患。
 */
function parseDiagramSvg(svg: string): Element | null {
  const xml = new DOMParser().parseFromString(svg, 'image/svg+xml')
  const el =
    xml.documentElement && !xml.querySelector('parsererror') && xml.documentElement.nodeName === 'svg'
      ? xml.documentElement
      : new DOMParser().parseFromString(svg, 'text/html').querySelector('svg')
  if (!el) return null
  el.querySelectorAll('script').forEach((s) => s.remove())
  return el
}

function mermaidDeco(nodeStart: number, after: number, code: string): Decoration {
  return Decoration.widget(
    after,
    (view) => {
      ensureMermaid()
      const div = document.createElement('div')
      div.className = 'mermaid-diagram'
      // Typora 行为：点图进入代码编辑（选中该代码块，编辑器会显示出来）
      div.addEventListener('mousedown', (e) => {
        e.preventDefault()
        try {
          if (!view.state.doc.nodeAt(nodeStart)) return
          view.dispatch(
            view.state.tr
              .setSelection(NodeSelection.create(view.state.doc, nodeStart))
              .scrollIntoView(),
          )
          view.focus()
        } catch {
          // 位置已失效（文档刚变）就不处理
        }
      })
      const id = `inkmark-mermaid-${++mermaidSeq}`
      // 渲染是异步的：4 秒还没出 SVG 就把诊断写在原地（远程排障用，用户截图即得）
      const timer = setTimeout(() => {
        if (!div.querySelector('svg')) {
          div.classList.add('mermaid-error')
          div.textContent = '图表渲染超时——请截图反馈'
        }
      }, 4000)
      mermaid
        .render(id, code)
        .then(({ svg }: { svg: string }) => {
          // 三条落地路径都要先撤销看门狗，否则它会把结果盖成「渲染超时」（以前这条 .then
          // 里解析失败就直接 return，看门狗没撤，用户看到的永远是超时，真因被吃掉）
          clearTimeout(timer)
          const el = parseDiagramSvg(svg)
          if (!el) {
            div.classList.add('mermaid-error')
            div.textContent = '图表渲染失败：SVG 解析不出来——请截图反馈'
            return
          }
          // append 时浏览器自动 adoptNode
          div.replaceChildren(el)
        })
        .catch((e: unknown) => {
          clearTimeout(timer)
          // mermaid 渲染失败时会往 body 塞一个错误元素，清掉
          document.getElementById(id)?.remove()
          document.getElementById(`d${id}`)?.remove()
          div.classList.add('mermaid-error')
          div.textContent = `图表渲染失败：${String(e).slice(0, 200)}`
        })
      return div
    },
    { key: `mermaid-${simpleHash(code)}`, side: 1 },
  )
}

/* ── flow / sequence（Typora 的 flowchart.js + js-sequence，lib.asar/diagram/diagram.min.js）──
   同 mermaid：代码块下方 widget 渲染，代码保留可编辑。脚本按需注入一次（UMD 挂全局）。 */

let diagramScriptReady: Promise<void> | null = null

function ensureDiagramLib(): Promise<void> {
  if (!diagramScriptReady) {
    diagramScriptReady = new Promise((resolve, reject) => {
      const el = document.createElement('script')
      el.src = diagramJsUrl
      el.onload = () => resolve()
      el.onerror = () => reject(new Error('图表库加载失败'))
      document.head.append(el)
    })
  }
  return diagramScriptReady
}

function fenceDiagramDeco(pos: number, code: string, lang: string): Decoration {
  return Decoration.widget(
    pos,
    () => {
      const div = document.createElement('div')
      div.className = 'mermaid-diagram diagram-flow'
      void ensureDiagramLib().then(() => {
        const host = document.createElement('div')
        try {
          if (lang === 'flow') {
            // Typora 打包的 flowchart.js 暴露的是 flowchart.parse(code)，不是 new Chart
            const w = window as unknown as {
              flowchart?: { parse: (s: string) => { drawSVG: (el: HTMLElement) => void } }
            }
            w.flowchart!.parse(code).drawSVG(host)
          } else {
            const w = window as unknown as { Diagram?: { parse: (s: string) => { drawSVG: (el: HTMLElement, o?: unknown) => void } } }
            const diagram = w.Diagram!.parse(code)
            diagram.drawSVG(host)
          }
          // drawSVG 的输出里可能有 <script>（raphael 的旧用法），只留 svg
          const svg = host.querySelector('svg')
          if (svg) div.replaceChildren(svg)
          else div.textContent = code
        } catch (e) {
          div.classList.add('mermaid-error')
          div.textContent = `图表渲染失败：${String(e).slice(0, 120)}`
        }
      })
      return div
    },
    { key: `diagram-${lang}-${simpleHash(code)}`, side: 1 },
  )
}

function scanMermaid(doc: PMNode): DecorationSet {
  const decos: Decoration[] = []
  doc.descendants((node, pos) => {
    if (node.type.name !== 'code_block') return true
    const lang = String(node.attrs.language ?? '')
    const after = pos + node.nodeSize
    if (lang === 'mermaid') {
      decos.push(mermaidDeco(pos, after, node.textContent))
      return false
    }
    if (lang === 'flow' || lang === 'sequence') {
      decos.push(fenceDiagramDeco(after, node.textContent, lang))
      return false
    }
    return true
  })
  return DecorationSet.create(doc, decos)
}

const mermaidKey = new PluginKey<DecorationSet>('inkmarkMermaid')

export const mermaidPlugin = $prose(
  () =>
    new Plugin({
      key: mermaidKey,
      state: {
        init: (_, { doc }) => scanMermaid(doc),
        apply(tr, set, _old, newState) {
          if (!tr.docChanged) return set
          let decos = set.map(tr.mapping, tr.doc)
          // 多步事务（replaceAll/undo）直接全量重扫，坐标换算容易错（同 taskCheckbox）
          if (tr.mapping.maps.length > 8) return scanMermaid(newState.doc)
          const maps = tr.mapping.maps
          const ranges: Array<[number, number]> = []
          for (let i = 0; i < maps.length; i++) {
            maps[i].forEach((_oS, _oE, nS, nE) => {
              let from = nS
              let to = nE
              for (let j = i + 1; j < maps.length; j++) {
                from = maps[j].map(from, -1)
                to = maps[j].map(to, 1)
              }
              ranges.push([from, to])
            })
          }
          for (const [from, to] of ranges) {
            const stale = decos.find(from, to)
            if (stale.length) decos = decos.remove(stale)
            const add: Decoration[] = []
            newState.doc.nodesBetween(from, to, (node, pos) => {
              if (node.type.name === 'code_block') {
                if (node.attrs.language === 'mermaid') {
                  const olds = decos.find(pos, pos + node.nodeSize)
                  if (olds.length) decos = decos.remove(olds)
                  add.push(mermaidDeco(pos, pos + node.nodeSize, node.textContent))
                }
                return false
              }
              return true
            })
            if (add.length) decos = decos.add(newState.doc, add)
          }
          return decos
        },
      },
      props: {
        decorations(state) {
          return mermaidKey.getState(state)
        },
      },
    }),
)
