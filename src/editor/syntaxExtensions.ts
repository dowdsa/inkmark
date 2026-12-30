/**
 * Typora 的「Markdown 扩展语法」开关（偏好设置 → Markdown 语法）的**界面/渲染侧**：
 *   schema（高亮/上下标 mark、行内&块级公式 node）、KaTeX node view、图表 widget。
 * remark/mdast 层的实现（语法解析与序列化）在 `syntaxRemark.ts` —— 那边浏览器无关，能被单测直接跑。
 * 默认全关（Typora 出厂行为）。开关在编辑器创建时读，改动由 App 重挂编辑器生效（同 Typora 的「重启后生效」）。
 */
import { $inputRule, $markSchema, $nodeSchema, $prose, $remark, $view } from '@milkdown/kit/utils'
import { markRule } from '@milkdown/kit/prose'
import { Plugin, PluginKey } from '@milkdown/kit/prose/state'
import type { Mark, MarkType, Node as PMNode, NodeType } from '@milkdown/kit/prose/model'
import type { MarkdownNode, ParserState, SerializerState } from '@milkdown/kit/transformer'
import type { SequenceDiagramModule } from '@rokt33r/js-sequence-diagrams'
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view'
import type { EditorView } from '@milkdown/kit/prose/view'
import { NodeSelection } from '@milkdown/kit/prose/state'
import { flushLazyBlocks, observeLazyBlock } from './lazyRender.ts'

/** 图片宽高只接受正整数字符串；百分比/auto 等非法值归 null（避免序列化出 =50% / NaN） */
export function parseImageDimension(value: unknown): string | null {
  if (value === null || value === undefined) return null
  const s = String(value).trim()
  if (!/^\d+$/.test(s)) return null
  const n = Number(s)
  return Number.isFinite(n) && n > 0 ? String(n) : null
}

/** 懒渲染中的异步渲染任务（katex / mermaid / flow / sequence），导出前要等它们全部完成 */
const pendingLazyRenders = new Set<Promise<unknown>>()
function trackLazyRender(p: Promise<unknown>): void {
  pendingLazyRenders.add(p)
  void p.finally(() => {
    pendingLazyRenders.delete(p)
  })
}

/** 强制渲染所有懒加载块并等待完成（PDF/图片/打印导出前调用：打印不触发 IntersectionObserver） */
export async function flushLazyRenders(): Promise<void> {
  flushLazyBlocks()
  // 渲染可能级联触发新的异步任务（例如 katex 加载完成后再渲染），循环直到清空
  while (pendingLazyRenders.size) {
    await Promise.allSettled([...pendingLazyRenders])
  }
}

/** 懒渲染 widget DOM → 清理函数（PM widget spec.destroy 在 DOM 被移除时调用，避免观察器/定时器泄漏） */
const lazyWidgetCleanups = new WeakMap<Element, () => void>()

/** 文档超过该字符数时，块级公式/图表才启用按视口懒渲染（小文档保持同步渲染） */
const LAZY_BLOCK_DOC_SIZE = 50_000
// 重库（mermaid ~1MB、katex、flowchart.js）全部改成按需动态 import：编辑器 chunk 本身已经拆出首屏，
// 这三个只在文档里真的出现公式/图表时才加载（见下方 loadKatex / loadMermaid / loadFlowchartLib）
import 'katex/dist/katex.min.css'
import {
  syntaxRemarkPlugins,
  type SyntaxSwitches,
} from './syntaxRemark.ts'
import { t } from '../i18n.ts'
import { imageSchema } from '@milkdown/kit/preset/commonmark'

export type { SyntaxSwitches }

/** 按开关组装的 remark 插件（真正的实现在 syntaxRemark.ts，那边能被单测直接跑）。
    同时无条件补全图片缺失的 title：Milkdown imageSchema 只接受 string，remark 的 null 会让整张图丢失。 */
export function remarkSyntax(switches: SyntaxSwitches) {
  return $remark('inkmarkSyntax', () => {
    const [register, transformFactory] = syntaxRemarkPlugins(switches)
    // 解析后：补图片缺失 title + 下标/上标 + 表情短代码（都在 syntaxTransformer 里，按开关走）
    const transform = transformFactory()
    return function (this: ThisParameterType<typeof register>) {
      register.call(this)
      return transform
    }
  })
}

/**
 * 图片节点扩展：在 src/alt/title 之外记住 width/height。
 * Markdown 里用 Typora 的 `![alt](src =300x200)` 表示尺寸；
 * 序列化时仍写成 `image` 节点（title 暂存 `=WxH`，由 postprocessImageSizeSyntax 去引号）。
 */
export const sizedImageSchema = imageSchema.extendSchema((prev) => (ctx) => {
  const base = prev(ctx)
  const dimOf = (node: { attrs?: Record<string, unknown> } | undefined): { w: string | null; h: string | null } => {
    return {
      w: parseImageDimension(node?.attrs?.width),
      h: parseImageDimension(node?.attrs?.height),
    }
  }
  return {
    ...base,
    attrs: {
      ...base.attrs,
      width: { default: null },
      height: { default: null },
    },
    parseDOM: [
      {
        tag: 'img[src]',
        getAttrs: (dom: HTMLElement) => {
          return {
            src: dom.getAttribute('src') || '',
            alt: dom.getAttribute('alt') || '',
            title: dom.getAttribute('title') || dom.getAttribute('alt') || '',
            width: parseImageDimension(dom.getAttribute('width')),
            height: parseImageDimension(dom.getAttribute('height')),
          }
        },
      },
    ],
    toDOM: (node: PMNode) => {
      const { w, h } = dimOf(node)
      const attrs: Record<string, string> = {
        src: String(node.attrs.src ?? ''),
        alt: String(node.attrs.alt ?? ''),
        title: String(node.attrs.title ?? ''),
      }
      if (w) attrs.width = w
      if (h) attrs.height = h
      return ['img', attrs] as const
    },
    parseMarkdown: {
      match: base.parseMarkdown.match,
      runner: (state: ParserState, node: MarkdownNode, type: NodeType) => {
        const rawTitle = String(node.title ?? '')
        // 支持 =W / =WxH / =xH（仅高度）
        const m = /^=(?:(\d+)(?:x(\d+))?|x(\d+))$/.exec(rawTitle)
        state.addNode(type, {
          src: String(node.url ?? ''),
          alt: String(node.alt ?? ''),
          title: m ? '' : rawTitle,
          width: m ? (m[1] ?? null) : null,
          height: m ? (m[2] ?? m[3] ?? null) : null,
        })
      },
    },
    toMarkdown: {
      match: base.toMarkdown.match,
      runner: (state: SerializerState, node: PMNode) => {
        const { w, h } = dimOf(node)
        if (w || h) {
          const dim = h ? `${w ?? ''}x${h}` : (w ?? '')
          state.addNode('image', undefined, undefined, {
            title: `=${dim}`,
            url: String(node.attrs.src ?? ''),
            alt: String(node.attrs.alt ?? ''),
          })
          return
        }
        base.toMarkdown.runner(state, node)
      },
    },
  }
})

// underlineSchema 已移到 structureSchemas.ts（无 CSS/DOM 依赖，Node 单测可直跑真实 PM schema）

/** 高亮 ==x== → <mark>（样式在 src/styles/content.css 的 mark） */
export const highlightSchema = $markSchema('mark', () => ({
  inclusive: false,
  parseDOM: [{ tag: 'mark' }],
  toDOM: () => ['mark', 0] as const,
  parseMarkdown: {
    match: (node: { type: string }) => node.type === 'mark',
    runner: (state: ParserState, node: MarkdownNode, markType: MarkType) => {
      state.openMark(markType)
      state.next(node.children)
      state.closeMark(markType)
    },
  },
  toMarkdown: {
    match: (mark: Mark) => mark.type.name === 'mark',
    runner: (state: SerializerState, mark: Mark) => {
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
    runner: (state: ParserState, node: MarkdownNode, markType: MarkType) => {
      state.openMark(markType)
      state.next(node.children)
      state.closeMark(markType)
    },
  },
  toMarkdown: {
    match: (mark: Mark) => mark.type.name === 'subscript',
    runner: (state: SerializerState, mark: Mark) => {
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
    runner: (state: ParserState, node: MarkdownNode, markType: MarkType) => {
      state.openMark(markType)
      state.next(node.children)
      state.closeMark(markType)
    },
  },
  toMarkdown: {
    match: (mark: Mark) => mark.type.name === 'superscript',
    runner: (state: SerializerState, mark: Mark) => {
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
  toDOM: (node: PMNode) => [
    'span',
    { class: 'math-inline', 'data-value': String(node.attrs.value ?? '') },
  ],
  parseMarkdown: {
    match: (node: { type: string }) => node.type === 'inlineMath',
    runner: (state: ParserState, node: MarkdownNode, type: NodeType) => {
      state.addNode(type, { value: String(node.value ?? '') })
    },
  },
  toMarkdown: {
    match: (node: PMNode) => node.type.name === 'math_inline',
    runner: (state: SerializerState, node: PMNode) => {
      state.addNode('inlineMath', undefined, undefined, { value: String(node.attrs.value ?? '') })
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
  toDOM: (node: PMNode) => [
    'div',
    { class: 'math-block', 'data-value': String(node.attrs.value ?? '') },
  ],
  parseMarkdown: {
    match: (node: { type: string }) => node.type === 'math',
    runner: (state: ParserState, node: MarkdownNode, type: NodeType) => {
      state.addNode(type, { value: String(node.value ?? '') })
    },
  },
  toMarkdown: {
    match: (node: PMNode) => node.type.name === 'math_block',
    runner: (state: SerializerState, node: PMNode) => {
      state.addNode('math', undefined, undefined, { value: String(node.attrs.value ?? '') })
    },
  },
}))

/** YAML front matter（--- ... ---）→ pre.md-meta-block（同 Typora 的元数据块；源码模式里可编辑） */
export const metaBlockSchema = $nodeSchema('meta_block', () => ({
  group: 'block',
  atom: true,
  selectable: true,
  attrs: { value: { default: '' } },
  parseDOM: [
    {
      tag: 'pre.md-meta-block',
      getAttrs: (dom: HTMLElement) => ({ value: dom.textContent ?? '' }),
    },
  ],
  toDOM: (node: { attrs: { value?: unknown } }) => [
    'pre',
    { class: 'md-meta-block' },
    String(node.attrs.value ?? ''),
  ],
  parseMarkdown: {
    match: (node: { type: string }) => node.type === 'yaml',
    runner: (state: ParserState, node: MarkdownNode, type: NodeType) => {
      state.addNode(type, { value: String(node.value ?? '') })
    },
  },
  toMarkdown: {
    match: (node: PMNode) => node.type.name === 'meta_block',
    runner: (state: SerializerState, node: PMNode) => {
      state.addNode('yaml', undefined, undefined, { value: String(node.attrs.value ?? '') })
    },
  },
}))

export const metaBlockView = $view(metaBlockSchema.node, () => {
  return (initialNode: PMNode, view: EditorView, getPos: () => number | undefined) => {
    let node = initialNode
    const dom = document.createElement('pre')
    dom.className = 'md-meta-block'
    let editor: HTMLTextAreaElement | null = null
    const sync = () => {
      if (!editor) {
        dom.dataset.value = String(node.attrs.value ?? '')
        dom.textContent = dom.dataset.value
      }
    }
    const closeEditor = (commit: boolean) => {
      if (!editor) return
      const ta = editor
      const nextValue = ta.value
      editor = null
      ta.remove()
      dom.classList.remove('meta-editing')
      const pos = getPos()
      if (commit && typeof pos === 'number' && nextValue !== String(node.attrs.value ?? '')) {
        view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, value: nextValue }))
        return
      }
      sync()
    }
    const openEditor = () => {
      if (editor || !view.editable) return
      const pos = getPos()
      if (typeof pos !== 'number') return
      dom.textContent = ''
      dom.classList.add('meta-editing')
      const ta = document.createElement('textarea')
      ta.className = 'md-meta-editor'
      ta.value = String(node.attrs.value ?? '')
      ta.spellcheck = false
      ta.addEventListener('keydown', (e) => {
        if (e.isComposing || e.keyCode === 229) return
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          closeEditor(false)
          view.focus()
        } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault()
          closeEditor(true)
          view.focus()
        }
      })
      ta.addEventListener('blur', () => closeEditor(true))
      editor = ta
      dom.appendChild(ta)
      ta.focus()
    }
    sync()
    dom.title = t('双击编辑 YAML Front Matter（Ctrl+Enter 确认）')
    const onDblClick = (e: MouseEvent) => {
      e.preventDefault()
      e.stopPropagation()
      openEditor()
    }
    dom.addEventListener('dblclick', onDblClick)
    return {
      dom,
      update(next: PMNode) {
        if (next.type.name !== node.type.name) return false
        if (next.attrs.value !== node.attrs.value) {
          node = next
          sync()
        }
        return true
      },
      stopEvent(event: Event) {
        return Boolean(editor && (event.target === editor || event.type === 'dblclick'))
      },
      ignoreMutation() {
        return Boolean(editor)
      },
      destroy() {
        dom.removeEventListener('dblclick', onDblClick)
        closeEditor(false)
      },
    }
  }
})

/** KaTeX 模块按需加载（文档里有公式才拉这个 chunk） */
type KatexModule = { render: (value: string, el: HTMLElement, opts: Record<string, unknown>) => void }
let katexPromise: Promise<KatexModule> | null = null
function loadKatex(): Promise<KatexModule> {
  if (!katexPromise) {
    katexPromise = import('katex')
      .then((m) => ((m as { default?: unknown }).default ?? m) as KatexModule)
      .catch((err) => {
        katexPromise = null
        throw err
      })
  }
  return katexPromise
}

/** KaTeX 渲染的 node view（渲染失败就显示源码，不炸编辑器）。
    katex 模块异步加载：加载期间先显示原始 TeX，到了再渲染；重渲只保留最后一次的值 */
/** 行内公式节点视图 dom → 打开编辑框的函数（`editInlineMathAt` 用它把光标直送新插入公式的编辑框） */
const inlineMathEditors = new WeakMap<HTMLElement, () => void>()

/** 双击/命令后打开指定位置行内公式的编辑输入框（找不到节点视图时安全忽略） */
export function editInlineMathAt(view: EditorView, pos: number): void {
  const dom = view.nodeDOM(pos) as HTMLElement | null
  if (dom) inlineMathEditors.get(dom)?.()
}

function katexView(displayMode: boolean, editContext?: { view: EditorView; getPos: () => number | undefined }) {
  return (initialNode: PMNode) => {
    let node = initialNode
    let disposed = false
    let editor: HTMLInputElement | null = null
    const lazyBlock = displayMode && (editContext?.view.state.doc.content.size ?? 0) > LAZY_BLOCK_DOC_SIZE
    let visible = !lazyBlock
    let stopObserve: (() => void) | null = null
    const dom = document.createElement(displayMode ? 'div' : 'span')
    dom.className = displayMode ? 'math-block' : 'math-inline'
    const markError = (err: unknown) => {
      dom.classList.add('math-error')
      dom.title = t('公式渲染失败：{message}', { message: String(err).slice(0, 120) })
    }
    const onRefresh = () => render()
    window.addEventListener('inkmark:refresh-math', onRefresh)
    const render = () => {
      const value = String(node.attrs.value ?? '')
      dom.dataset.value = value
      dom.classList.remove('math-error')
      dom.removeAttribute('title')
      if (!editor) dom.title = t('双击编辑公式')
      dom.textContent = value
      // 块级公式在滚到附近前只显示 TeX 源码占位，避免大文档一次创建大量 KaTeX DOM
      if (!visible) {
        dom.classList.add('inkmark-lazy-block')
        return
      }
      dom.classList.remove('inkmark-lazy-block')
      trackLazyRender(
        loadKatex()
          .then((katex) => {
            if (disposed || editor || String(node.attrs.value ?? '') !== value) return
            try {
              katex.render(value, dom, { throwOnError: false, displayMode })
            } catch (err) {
              dom.textContent = value
              markError(err)
            }
          })
          .catch((err: unknown) => {
            if (disposed) return
            dom.textContent = value
            markError(err)
          }),
      )
    }
    const commitAndClose = () => {
      if (!editor) return
      const nextValue = editor.value.trim()
      const input = editor
      editor = null
      input.remove()
      dom.classList.remove('math-editing')
      if (editContext && nextValue !== String(node.attrs.value ?? '')) {
        const pos = editContext.getPos()
        if (typeof pos === 'number') {
          editContext.view.dispatch(
            editContext.view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, value: nextValue }),
          )
          return
        }
      }
      render()
    }
    const openEditor = () => {
      if (!editContext || editor || !editContext.view.editable) return
      const pos = editContext.getPos()
      if (typeof pos !== 'number') return
      dom.textContent = ''
      dom.classList.add('math-editing')
      const input = document.createElement('input')
      input.className = 'math-inline-editor'
      input.type = 'text'
      input.value = String(node.attrs.value ?? '')
      input.setAttribute('aria-label', t('行内公式'))
      input.spellcheck = false
      input.addEventListener('keydown', (e) => {
        if (e.isComposing || e.keyCode === 229) return
        if (e.key === 'Enter') {
          e.preventDefault()
          commitAndClose()
          editContext.view.focus()
        } else if (e.key === 'Escape') {
          e.preventDefault()
          e.stopPropagation()
          editor = null
          input.remove()
          dom.classList.remove('math-editing')
          render()
          editContext.view.focus()
        }
      })
      input.addEventListener('blur', commitAndClose)
      editor = input
      dom.appendChild(input)
      input.focus()
      input.select()
    }
    dom.title = t('双击编辑公式')
    dom.addEventListener('dblclick', (e) => {
      e.preventDefault()
      e.stopPropagation()
      openEditor()
    })
    inlineMathEditors.set(dom, openEditor)
    render()
    if (lazyBlock) {
      stopObserve = observeLazyBlock(dom, (isVisible) => {
        if (!isVisible || visible) return
        visible = true
        stopObserve?.()
        stopObserve = null
        if (!editor) render()
      })
    }
    return {
      dom,
      update(next: PMNode) {
        if (next.type.name !== node.type.name) return false
        if (next.attrs.value !== node.attrs.value) {
          node = next
          if (!editor) render()
        }
        return true
      },
      stopEvent(event: Event) {
        return Boolean(editor && event.target === editor)
      },
      ignoreMutation() {
        return Boolean(editor)
      },
      destroy() {
        disposed = true
        stopObserve?.()
        stopObserve = null
        window.removeEventListener('inkmark:refresh-math', onRefresh)
        if (editor) {
          editor = null
        }
        inlineMathEditors.delete(dom)
      },
    }
  }
}

export const mathInlineView = $view(
  mathInlineSchema.node,
  () => (initialNode: PMNode, view: EditorView, getPos: () => number | undefined) =>
    katexView(false, { view, getPos })(initialNode),
)
export const mathBlockView = $view(
  mathBlockSchema.node,
  () => (initialNode: PMNode, view: EditorView, getPos: () => number | undefined) =>
    katexView(true, { view, getPos })(initialNode),
)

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
    mermaidPromise = import('mermaid')
      .then((m) => {
        const mod = ((m as { default?: unknown }).default ?? m) as MermaidModule
        if (!mermaidReady) {
          // Typora 的 diagram/css/mermaid.css 定义的四个变量：default 主题（经典紫节点）、
          // 流程图曲线 linear、序列图 simple
          mod.initialize({
            startOnLoad: false,
            theme: 'default',
            flowchart: { curve: 'linear' },
            securityLevel: 'strict',
          })
          mermaidReady = true
        }
        return mod
      })
      .catch((err) => {
        mermaidPromise = null
        throw err
      })
  }
  return mermaidPromise
}

function simpleHash(s: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0x9e3779b9
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 0x01000193)
    h2 = Math.imul(h2 ^ c, 0x85ebca6b)
  }
  return `${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}`
}

/** 图表 SVG 里危险的标签（会执行脚本/加载外部文档/全局改样式或改属性） */
const BLOCKED_DIAGRAM_TAGS: Record<string, true> = {
  script: true,
  style: true,
  iframe: true,
  object: true,
  embed: true,
  link: true,
  meta: true,
  base: true,
  form: true,
  input: true,
  textarea: true,
  select: true,
  option: true,
  button: true,
  audio: true,
  video: true,
  source: true,
  track: true,
  canvas: true,
  template: true,
  animate: true,
  animatemotion: true,
  animatetransform: true,
  set: true,
}
/** foreignObject 里 mermaid 的 HTML 标签只保留排版用的安全子集 */
const SAFE_FOREIGN_HTML_TAGS: Record<string, true> = {
  div: true,
  span: true,
  p: true,
  br: true,
  strong: true,
  em: true,
  b: true,
  i: true,
  u: true,
  s: true,
  code: true,
  pre: true,
  sub: true,
  sup: true,
  small: true,
}
const SAFE_DATA_IMAGE = /^data:image\/(?:png|jpe?g|gif|webp|bmp);base64,[a-z0-9+/=]+$/i

function isSafeDiagramUrl(el: Element, value: string): boolean {
  // 去掉控制字符/空白后再判协议，防 `java\nscript:` 之类绕过
  const normalized = value.replace(new RegExp('[\\u0000-\\u0020]', 'g'), '').toLowerCase()
  if (normalized.startsWith('#')) return true
  const tag = el.localName.toLowerCase()
  if ((tag === 'use' || tag === 'feimage') && !normalized.startsWith('#')) return false
  if (normalized.startsWith('http://') || normalized.startsWith('https://')) return true
  if (SAFE_DATA_IMAGE.test(normalized)) return true
  return false
}

function sanitizeDiagramAttributes(el: Element): void {
  for (const attr of Array.from(el.attributes)) {
    const name = attr.name.toLowerCase()
    const value = attr.value
    if (name.startsWith('on') || name === 'srcdoc') {
      el.removeAttribute(attr.name)
      continue
    }
    if (name === 'style') {
      // 去掉表达式/脚本协议与指向外部的 CSS url()；内部 url(#渐变) 保留
      if (
        /expression\s*\(|javascript:|vbscript:/i.test(value) ||
        /url\s*\(\s*['"]?(?!#)/i.test(value)
      ) {
        el.removeAttribute(attr.name)
      }
      continue
    }
    if (
      name === 'href' ||
      name === 'xlink:href' ||
      name === 'src' ||
      name === 'action' ||
      name === 'formaction'
    ) {
      if (!isSafeDiagramUrl(el, value)) el.removeAttribute(attr.name)
    }
  }
}

function sanitizeForeignHtml(el: Element): void {
  if (!SAFE_FOREIGN_HTML_TAGS[el.localName.toLowerCase()]) {
    el.remove()
    return
  }
  sanitizeDiagramAttributes(el)
  for (const child of Array.from(el.children)) sanitizeForeignHtml(child)
}

function sanitizeDiagramElement(el: Element): void {
  const name = el.localName.toLowerCase()
  if (BLOCKED_DIAGRAM_TAGS[name]) {
    el.remove()
    return
  }
  sanitizeDiagramAttributes(el)
  if (name === 'foreignobject') {
    // foreignObject 保留（mermaid 的 HTML 标签需要它），但只允许白名单里的安全 HTML 子集
    for (const child of Array.from(el.children)) sanitizeForeignHtml(child)
    return
  }
  for (const child of Array.from(el.children)) sanitizeDiagramElement(child)
}

/** 对图表 SVG 做白名单/危险属性清洗：实时预览与导出 HTML 都要过这里 */
function sanitizeDiagramSvg(root: Element): Element {
  if (root.localName.toLowerCase() !== 'svg') return root
  sanitizeDiagramElement(root)
  return root
}

/**
 * 把 mermaid 产出的 SVG 字符串解析成可插入文档的元素。
 * 不能只用 image/svg+xml：mermaid 的 htmlLabels（标签里有 `<br>` 时走这条路）输出的是
 * **HTML 写法**，`<br>` 不闭合，严格 XML 解析会报 "Opening and ending tag mismatch: br"，
 * 于是所有带换行标签的图都退化成源码。所以 XML 失败就按 HTML 再解析一次。
 * DOMParser 本身不执行脚本，但解析后仍要清洗掉脚本/事件处理器/危险 URL 等再入文档。
 */
function parseDiagramSvg(svg: string): Element | null {
  const xml = new DOMParser().parseFromString(svg, 'image/svg+xml')
  const el =
    xml.documentElement && !xml.querySelector('parsererror') && xml.documentElement.nodeName === 'svg'
      ? xml.documentElement
      : new DOMParser().parseFromString(svg, 'text/html').querySelector('svg')
  if (!el) return null
  return sanitizeDiagramSvg(el)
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

function mermaidDeco(after: number, code: string, lazy: boolean): Decoration {
  return Decoration.widget(
    after,
    (view, getPos) => {
      const div = document.createElement('div')
      div.className = 'mermaid-diagram'
      // Typora 行为：点图进入代码编辑（选中该代码块，编辑器会显示出来）
      // 位置在点击时从当前 widget 位置反推，别用创建 widget 时捕获的旧坐标
      div.addEventListener('mousedown', (e) => {
        e.preventDefault()
        try {
          const at = getPos()
          if (at === undefined) return
          const node = view.state.doc.resolve(at).nodeBefore
          if (!node || node.type.name !== 'code_block') return
          const nodeStart = at - node.nodeSize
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
      if (lazy) div.classList.add('inkmark-lazy-block')
      // 大文档块级懒渲染：靠近视口才开始渲染，避免一次拉起所有图表库/SVG
      let stopObserve: (() => void) | null = null
      let timer: ReturnType<typeof setTimeout> | null = null
      let disposed = false
      const startRender = () => {
        // 渲染是异步的：4 秒还没出 SVG 就把诊断写在原地（远程排障用，用户截图即得）
        timer = setTimeout(() => {
          if (disposed) return
          if (!div.querySelector('svg')) {
            div.classList.add('mermaid-error')
            div.textContent = t('图表渲染超时——请截图反馈')
          }
        }, 4000)
        trackLazyRender(
          renderMermaidSvg(code)
            .then((el) => {
              // 落地路径都要先撤看门狗，否则它会把结果盖成「渲染超时」
              if (timer) clearTimeout(timer)
              if (disposed) return
              div.classList.remove('inkmark-lazy-block')
              if (!el) {
                div.classList.add('mermaid-error')
                div.textContent = t('图表渲染失败：SVG 解析不出来——请截图反馈')
                return
              }
              div.replaceChildren(el)
            })
            .catch((e: unknown) => {
              if (timer) clearTimeout(timer)
              if (disposed) return
              div.classList.remove('inkmark-lazy-block')
              div.classList.add('mermaid-error')
              div.textContent = t('图表渲染失败：{message}', { message: String(e).slice(0, 200) })
            }),
        )
      }
      if (lazy) {
        stopObserve = observeLazyBlock(div, (isVisible) => {
          if (!isVisible) return
          stopObserve?.()
          stopObserve = null
          startRender()
        })
      } else {
        startRender()
      }
      lazyWidgetCleanups.set(div, () => {
        disposed = true
        if (timer) clearTimeout(timer)
        stopObserve?.()
        stopObserve = null
      })
      return div
    },
    {
      key: `mermaid-${simpleHash(code)}`,
      side: -1,
      destroy: (dom) => {
        lazyWidgetCleanups.get(dom as Element)?.()
        lazyWidgetCleanups.delete(dom as Element)
      },
    },
  )
}

/* ── flow / sequence（npm 的 flowchart.js + @rokt33r/js-sequence-diagrams）──
   同 mermaid：代码块下方 widget 渲染，代码保留可编辑。脚本按需注入一次（UMD 挂全局）。 */

/** ```flow / ```sequence → 渲染成 <svg> 元素（失败返回 null）。实时预览与导出共用 */
type FenceDiagramLib = { parse: (s: string) => { drawSVG: (el: HTMLElement) => void } }

let sequenceLibReady: Promise<SequenceDiagramModule> | null = null

/**
 * js-sequence-diagrams 的 dist 是老式 bundle：**用全局 `_` 和 `Raphael`**（包声明了依赖却没 require）。
 * 所以必须先把全局装好、再动态 import —— 静态 import 会被提升到模块顶部求值，那时全局还没设 ✗
 * （踩过：直接静态 import 会报 `_ is not defined`，并且因为模块图报错，整个编辑器都挂不上）
 */
function loadSequenceLib(): Promise<SequenceDiagramModule> {
  if (!sequenceLibReady) {
    sequenceLibReady = (async () => {
      const underscore = (await import('underscore')) as { default?: unknown }
      const raphael = (await import('raphael')) as { default?: unknown }
      // SAFETY: 该 UMD bundle 在 parse/drawSVG 时直接引用全局 `_` / `Raphael`，
      // 无法在 import 后还原；仅在全局未占用时挂载，尽量不覆盖其他库的同名变量
      const g = globalThis as unknown as Record<string, unknown>
      if (g._ === undefined) g._ = underscore.default ?? underscore
      if (g.Raphael === undefined) g.Raphael = raphael.default ?? raphael
      const mod = (await import('@rokt33r/js-sequence-diagrams')) as { default?: unknown }
      // 该 bundle 在老式 CJS 分支里 `module.exports = Diagram`，
      // 经 Vite 的 CJS 互操作后默认导出就是 Diagram 对象
      return (mod.default ?? mod) as SequenceDiagramModule
    })().catch((err) => {
      sequenceLibReady = null
      throw err
    })
  }
  return sequenceLibReady
}

let flowchartLibPromise: Promise<FenceDiagramLib> | null = null
/** flowchart.js 按需加载（文档里有 ```flow 围栏才拉） */
function loadFlowchartLib(): Promise<FenceDiagramLib> {
  if (!flowchartLibPromise) {
    flowchartLibPromise = import('flowchart.js')
      .then((m) => ((m as { default?: unknown }).default ?? m) as FenceDiagramLib)
      .catch((err) => {
        flowchartLibPromise = null
        throw err
      })
  }
  return flowchartLibPromise
}

/** ```flow / ```sequence → 渲染成 <svg> 元素（失败返回 null）。实时预览与导出共用 */
export async function renderFenceSvg(lang: string, code: string): Promise<Element | null> {
  const host = document.createElement('div')
  // flowchart.js 的 API 是 flowchart.parse(code).drawSVG(el)（不是 new Chart）
  const lib: FenceDiagramLib =
    lang === 'flow' ? await loadFlowchartLib() : await loadSequenceLib()
  lib.parse(code).drawSVG(host)
  // drawSVG 的输出里可能有 <script>（raphael 的旧用法），只取 svg 并走同一套净化
  const svg = host.querySelector('svg')
  return svg ? sanitizeDiagramSvg(svg) : null
}

function fenceDiagramDeco(pos: number, code: string, lang: string, lazy: boolean): Decoration {
  return Decoration.widget(
    pos,
    () => {
      const div = document.createElement('div')
      div.className = `mermaid-diagram diagram-flow${lazy ? ' inkmark-lazy-block' : ''}`
      let stopObserve: (() => void) | null = null
      let disposed = false
      const startRender = () => {
        trackLazyRender(
          renderFenceSvg(lang, code)
            .then((svg) => {
              if (disposed) return
              div.classList.remove('inkmark-lazy-block')
              if (svg) div.replaceChildren(svg)
              else div.textContent = code
            })
            .catch((e: unknown) => {
              if (disposed) return
              div.classList.remove('inkmark-lazy-block')
              div.classList.add('mermaid-error')
              div.textContent = t('图表渲染失败：{message}', { message: String(e).slice(0, 120) })
            }),
        )
      }
      if (lazy) {
        stopObserve = observeLazyBlock(div, (isVisible) => {
          if (!isVisible) return
          stopObserve?.()
          stopObserve = null
          startRender()
        })
      } else {
        startRender()
      }
      lazyWidgetCleanups.set(div, () => {
        disposed = true
        stopObserve?.()
        stopObserve = null
      })
      return div
    },
    {
      key: `diagram-${lang}-${simpleHash(code)}`,
      side: -1,
      destroy: (dom) => {
        lazyWidgetCleanups.get(dom as Element)?.()
        lazyWidgetCleanups.delete(dom as Element)
      },
    },
  )
}

function scanMermaid(doc: PMNode): DecorationSet {
  const decos: Decoration[] = []
  const lazy = doc.content.size > LAZY_BLOCK_DOC_SIZE
  doc.descendants((node, pos) => {
    if (node.type.name !== 'code_block') return true
    const lang = String(node.attrs.language ?? '')
    const after = pos + node.nodeSize
    if (lang === 'mermaid') {
      decos.push(mermaidDeco(after, node.textContent, lazy))
      return false
    }
    if (lang === 'flow' || lang === 'sequence') {
      decos.push(fenceDiagramDeco(after, node.textContent, lang, lazy))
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
            // 边界插入（from === to 且正好在块尾）时 nodesBetween 不会下钻到结束于 from 的块，
            // 往左多扫一位；widget 用 side: -1 才不会随文档插入漂到下一段
            const lazy = newState.doc.content.size > LAZY_BLOCK_DOC_SIZE
            newState.doc.nodesBetween(Math.max(0, from - 1), to, (node, pos) => {
              if (node.type.name === 'code_block') {
                const lang = String(node.attrs.language ?? '')
                if (lang === 'mermaid' || lang === 'flow' || lang === 'sequence') {
                  // 图 widget 挂在块尾（pos+nodeSize），范围多带一位才能把它清掉
                  const olds = decos.find(pos, pos + node.nodeSize + 1)
                  if (olds.length) decos = decos.remove(olds)
                  add.push(
                    lang === 'mermaid'
                      ? mermaidDeco(pos + node.nodeSize, node.textContent, lazy)
                      : fenceDiagramDeco(pos + node.nodeSize, node.textContent, lang, lazy),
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
