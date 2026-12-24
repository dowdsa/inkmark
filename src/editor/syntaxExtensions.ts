/**
 * Typora 的「Markdown 扩展语法」开关（偏好设置 → Markdown 语法）的**界面/渲染侧**：
 *   schema（高亮/上下标 mark、行内&块级公式 node）、KaTeX node view、图表 widget。
 * remark/mdast 层的实现（语法解析与序列化）在 `syntaxRemark.ts` —— 那边浏览器无关，能被单测直接跑。
 * 默认全关（Typora 出厂行为）。开关在编辑器创建时读，改动由 App 重挂编辑器生效（同 Typora 的「重启后生效」）。
 */
import { $inputRule, $markSchema, $nodeSchema, $prose, $remark, $view } from '@milkdown/kit/utils'
import { markRule } from '@milkdown/kit/prose'
import { Plugin, PluginKey } from '@milkdown/kit/prose/state'
import type { Node as PMNode } from '@milkdown/kit/prose/model'
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view'
import { NodeSelection } from '@milkdown/kit/prose/state'
// 重库（mermaid ~1MB、katex、flowchart.js）全部改成按需动态 import：编辑器 chunk 本身已经拆出首屏，
// 这三个只在文档里真的出现公式/图表时才加载（见下方 loadKatex / loadMermaid / loadFlowchartLib）
import 'katex/dist/katex.min.css'
import {
  syntaxRemarkPlugins,
  type SyntaxSwitches,
} from './syntaxRemark.ts'
import { t } from '../i18n.ts'

export type { SyntaxSwitches }

/** 下标/上标 transformer 需要的 mdast 节点形状（由 syntaxRemark 导出） */
type MdastNode = { type: string; value?: string; children?: MdastNode[] }

/** 按开关组装的 remark 插件（真正的实现在 syntaxRemark.ts，那边能被单测直接跑）。
    同时无条件补全图片缺失的 title：Milkdown imageSchema 只接受 string，remark 的 null 会让整张图丢失。 */
export function remarkSyntax(switches: SyntaxSwitches) {
  return $remark('inkmarkSyntax', () => {
    const [register] = syntaxRemarkPlugins(switches)
    // 解析后：补图片缺失 title + 下标/上标 + 表情短代码（都在 syntaxTransformer 里，按开关走）
    const transform = syntaxRemarkPlugins(switches)[1]()
    return function (this: ThisParameterType<typeof register>) {
      register.call(this)
      return transform
    }
  })
}

/** 下标/上标的 mdast transformer（在 parse 后跑） */
export function subSupTransformer(switches: SyntaxSwitches) {
  return $remark('inkmarkSubSupTransform', () => syntaxRemarkPlugins(switches)[1])
}

/** 高亮 ==x== → <mark>（样式在 src/styles/content.css 的 mark） */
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

/** YAML front matter（--- ... ---）→ pre.md-meta-block（同 Typora 的元数据块；源码模式里可编辑） */
export const metaBlockSchema = $nodeSchema('meta_block', () => ({
  group: 'block',
  atom: true,
  selectable: true,
  attrs: { value: { default: '' } },
  parseDOM: [{ tag: 'pre.md-meta-block' }],
  toDOM: () => ['pre', { class: 'md-meta-block' }],
  parseMarkdown: {
    match: (node: { type: string }) => node.type === 'yaml',
    runner: (state: any, node: MdastNode, type: any) => {
      state.addNode(type, { value: node.value ?? '' })
    },
  },
  toMarkdown: {
    match: (node: any) => node.type.name === 'meta_block',
    runner: (state: any, node: any) => {
      state.addNode('yaml', undefined, undefined, { value: node.attrs.value })
    },
  },
}))

export const metaBlockView = $view(metaBlockSchema.node, () => (initialNode: any) => {
  let node = initialNode
  const dom = document.createElement('pre')
  dom.className = 'md-meta-block'
  const sync = () => {
    dom.dataset.value = String(node.attrs.value ?? '')
    dom.textContent = dom.dataset.value
  }
  sync()
  return {
    dom,
    update(next: any) {
      if (next.type.name !== node.type.name) return false
      if (next.attrs.value !== node.attrs.value) {
        node = next
        sync()
      }
      return true
    },
  }
})

/** KaTeX 模块按需加载（文档里有公式才拉这个 chunk） */
type KatexModule = { render: (value: string, el: HTMLElement, opts: Record<string, unknown>) => void }
let katexPromise: Promise<KatexModule> | null = null
function loadKatex(): Promise<KatexModule> {
  if (!katexPromise) {
    katexPromise = import('katex').then((m) => ((m as { default?: unknown }).default ?? m) as KatexModule)
  }
  return katexPromise
}

/** KaTeX 渲染的 node view（渲染失败就显示源码，不炸编辑器）。
    katex 模块异步加载：加载期间先显示原始 TeX，到了再渲染；重渲只保留最后一次的值 */
function katexView(displayMode: boolean) {
  return (initialNode: any) => {
    let node = initialNode
    let disposed = false
    const dom = document.createElement(displayMode ? 'div' : 'span')
    dom.className = displayMode ? 'math-block' : 'math-inline'
    const render = () => {
      const value = String(node.attrs.value ?? '')
      dom.textContent = value
      void loadKatex()
        .then((katex) => {
          if (disposed || String(node.attrs.value ?? '') !== value) return
          try {
            katex.render(value, dom, { throwOnError: false, displayMode })
          } catch {
            dom.textContent = value
          }
        })
        .catch(() => {})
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
      destroy() {
        disposed = true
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
type MermaidModule = {
  initialize: (opts: Record<string, unknown>) => void
  render: (id: string, code: string) => Promise<{ svg: string }>
}
let mermaidPromise: Promise<MermaidModule> | null = null

/** mermaid 按需加载（文档里有 ```mermaid 围栏才拉它）并初始化一次 */
function loadMermaid(): Promise<MermaidModule> {
  if (!mermaidPromise) {
    mermaidPromise = import('mermaid').then((m) => {
      const mod = ((m as { default?: unknown }).default ?? m) as MermaidModule
      if (!mermaidReady) {
        mermaidReady = true
        // Typora 的 diagram/css/mermaid.css 定义的四个变量：default 主题（经典紫节点）、
        // 流程图曲线 linear、序列图 simple
        mod.initialize({
          startOnLoad: false,
          theme: 'default',
          flowchart: { curve: 'linear' },
        })
      }
      return mod
    })
  }
  return mermaidPromise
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
  for (const script of el.querySelectorAll('script')) script.remove()
  return el
}

/** ```mermaid → 渲染成 <svg> 元素（解析不出 SVG 返回 null，真报错则 throw）。
    实时预览的 widget 与导出 HTML **共用这一个实现**，避免两处渲染逻辑漂移 */
export async function renderMermaidSvg(code: string): Promise<Element | null> {
  const mermaid = await loadMermaid()
  const id = `inkmark-mermaid-${++mermaidSeq}`
  try {
    const { svg } = await mermaid.render(id, code)
    return parseDiagramSvg(svg)
  } catch (e) {
    // mermaid 渲染失败时会往 body 塞一个错误元素，清掉再往上抛
    document.getElementById(id)?.remove()
    document.getElementById(`d${id}`)?.remove()
    throw e
  }
}

function mermaidDeco(nodeStart: number, after: number, code: string): Decoration {
  return Decoration.widget(
    after,
    (view) => {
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
      // 渲染是异步的：4 秒还没出 SVG 就把诊断写在原地（远程排障用，用户截图即得）
      const timer = setTimeout(() => {
        if (!div.querySelector('svg')) {
          div.classList.add('mermaid-error')
          div.textContent = t('图表渲染超时——请截图反馈')
        }
      }, 4000)
      void renderMermaidSvg(code)
        .then((el) => {
          // 落地路径都要先撤看门狗，否则它会把结果盖成「渲染超时」
          clearTimeout(timer)
          if (!el) {
            div.classList.add('mermaid-error')
            div.textContent = t('图表渲染失败：SVG 解析不出来——请截图反馈')
            return
          }
          div.replaceChildren(el)
        })
        .catch((e: unknown) => {
          clearTimeout(timer)
          div.classList.add('mermaid-error')
          div.textContent = t('图表渲染失败：{message}', { message: String(e).slice(0, 200) })
        })
      return div
    },
    { key: `mermaid-${simpleHash(code)}`, side: 1 },
  )
}

/* ── flow / sequence（npm 的 flowchart.js + @rokt33r/js-sequence-diagrams）──
   同 mermaid：代码块下方 widget 渲染，代码保留可编辑。脚本按需注入一次（UMD 挂全局）。 */

/** ```flow / ```sequence → 渲染成 <svg> 元素（失败返回 null）。实时预览与导出共用 */
type FenceDiagramLib = { parse: (s: string) => { drawSVG: (el: HTMLElement) => void } }

let sequenceLibReady: Promise<FenceDiagramLib> | null = null

/**
 * js-sequence-diagrams 的 dist 是老式 bundle：**用全局 `_` 和 `Raphael`**（包声明了依赖却没 require）。
 * 所以必须先把全局装好、再动态 import —— 静态 import 会被提升到模块顶部求值，那时全局还没设 ✗
 * （踩过：直接静态 import 会报 `_ is not defined`，并且因为模块图报错，整个编辑器都挂不上）
 */
function loadSequenceLib(): Promise<FenceDiagramLib> {
  if (!sequenceLibReady) {
    sequenceLibReady = (async () => {
      const underscore = (await import('underscore')) as { default?: unknown }
      const raphael = (await import('raphael')) as { default?: unknown }
      // SAFETY: 需要把 underscore/raphael 挂到全局给老式 UMD bundle 用
      const g = globalThis as unknown as Record<string, unknown>
      g._ = underscore.default ?? underscore
      g.Raphael = raphael.default ?? raphael
      const mod = (await import('@rokt33r/js-sequence-diagrams')) as { default?: unknown }
      // SAFETY: 该 bundle 在老式 CJS 分支里 `module.exports = Diagram`，
      // 经 Vite 的 CJS 互操作后默认导出就是 Diagram 对象（只有 parse 这个方法我们要用）
      return (mod.default ?? mod) as FenceDiagramLib
    })()
  }
  return sequenceLibReady
}

let flowchartLibPromise: Promise<FenceDiagramLib> | null = null
/** flowchart.js 按需加载（文档里有 ```flow 围栏才拉） */
function loadFlowchartLib(): Promise<FenceDiagramLib> {
  if (!flowchartLibPromise) {
    flowchartLibPromise = import('flowchart.js').then(
      (m) => ((m as { default?: unknown }).default ?? m) as FenceDiagramLib,
    )
  }
  return flowchartLibPromise
}

/** ```flow / ```sequence → 渲染成 <svg> 元素（失败返回 null）。实时预览与导出共用 */
export async function renderFenceSvg(lang: string, code: string): Promise<Element | null> {
  const host = document.createElement('div')
  // flowchart.js 的 API 是 flowchart.parse(code).drawSVG(el)（不是 new Chart）
  const lib = lang === 'flow' ? await loadFlowchartLib() : await loadSequenceLib()
  lib.parse(code).drawSVG(host)
  // drawSVG 的输出里可能有 <script>（raphael 的旧用法），只取 svg
  return host.querySelector('svg')
}

function fenceDiagramDeco(pos: number, code: string, lang: string): Decoration {
  return Decoration.widget(
    pos,
    () => {
      const div = document.createElement('div')
      div.className = 'mermaid-diagram diagram-flow'
      void renderFenceSvg(lang, code)
        .then((svg) => {
          if (svg) div.replaceChildren(svg)
          else div.textContent = code
        })
        .catch((e: unknown) => {
          div.classList.add('mermaid-error')
          div.textContent = t('图表渲染失败：{message}', { message: String(e).slice(0, 120) })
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
                const lang = String(node.attrs.language ?? '')
                if (lang === 'mermaid' || lang === 'flow' || lang === 'sequence') {
                  // 图 widget 挂在块尾（pos+nodeSize），范围多带一位才能把它清掉
                  const olds = decos.find(pos, pos + node.nodeSize + 1)
                  if (olds.length) decos = decos.remove(olds)
                  add.push(
                    lang === 'mermaid'
                      ? mermaidDeco(pos, pos + node.nodeSize, node.textContent)
                      : fenceDiagramDeco(pos + node.nodeSize, node.textContent, lang),
                  )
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
