import { useEffect, useImperativeHandle, useRef } from 'react'
import type { Ref } from 'react'
import {
  Decoration,
  DecorationSet,
  EditorView,
  ViewPlugin,
  keymap,
  lineNumbers,
  highlightActiveLineGutter,
  highlightSpecialChars,
  drawSelection,
  dropCursor,
  rectangularSelection,
  crosshairCursor,
  highlightActiveLine,
  type ViewUpdate,
} from '@codemirror/view'
import { Compartment, EditorState, Prec, StateEffect, StateField } from '@codemirror/state'
import { markdown } from '@codemirror/lang-markdown'
import {
  syntaxHighlighting,
  foldGutter,
  indentOnInput,
  bracketMatching,
  foldKeymap,
  indentUnit,
} from '@codemirror/language'
import { inkmarkHighlightStyle } from './highlightStyle.ts'
import { defaultKeymap, history, historyKeymap, indentWithTab, redo, undo } from '@codemirror/commands'
import {
  SearchQuery,
  findNext,
  findPrevious,
  replaceAll,
  replaceNext,
  getSearchQuery,
  setSearchQuery,
  highlightSelectionMatches,
  search,
  searchKeymap,
} from '@codemirror/search'
import {
  closeBrackets,
  closeBracketsKeymap,
  autocompletion,
  completionKeymap,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete'
import { parseHeadings } from '../headings.ts'
import { findGrammarHints } from '../grammar.ts'
import type { SearchOpts } from '../search.ts'
import { getSettings, subscribeSettings } from '../settings'
import { resolveLang } from '../i18n.ts'
import { EMOJI_SHORTCODES } from './emojiShortcodes.ts'

const EMOJI_KEYS = Object.keys(EMOJI_SHORTCODES)

/** 表情自动补全（偏好设置 → 编辑器）：源码模式输入 :smile 弹出候选 */
function emojiCompletion(context: CompletionContext): CompletionResult | null {
  if (!getSettings().editor.emojiAutocomplete) return null
  const word = context.matchBefore(/:([a-z0-9_+-]{1,30})$/i)
  if (!word) return null
  const query = word.text.slice(1).toLowerCase()
  const keys = EMOJI_KEYS.filter((k) => k.startsWith(query) || k.includes(query))
    .sort((a, b) => Number(b.startsWith(query)) - Number(a.startsWith(query)) || a.length - b.length || a.localeCompare(b))
    .slice(0, 12)
  if (!keys.length) return null
  return {
    from: word.from,
    options: keys.map((k) => ({
      label: `:${k}:`,
      detail: EMOJI_SHORTCODES[k],
      apply: EMOJI_SHORTCODES[k],
      sortText: `${k === query ? '0' : '1'}${k}`,
      type: 'emoji',
    })),
    validFor: /^:[\w+-]*$/,
  }
}

interface EditorSettingCompartments {
  autoPair: Compartment
  codeWrap: Compartment
  indent: Compartment
}

/** 源码模式的基础扩展（原 basicSetup 的清单）：按偏好设置 → 编辑器 开关 自动配对括号 / 长行换行 / 缩进宽度 */
function sourceSetup(compartments: EditorSettingCompartments) {
  const e = getSettings().editor
  return [
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightSpecialChars(),
    history(),
    foldGutter(),
    drawSelection(),
    dropCursor(),
    EditorState.allowMultipleSelections.of(true),
    indentOnInput(),
    syntaxHighlighting(inkmarkHighlightStyle, { fallback: true }),
    bracketMatching(),
    compartments.autoPair.of(e.autoPairBrackets ? [closeBrackets()] : []),
    autocompletion({ override: [emojiCompletion] }),
    rectangularSelection(),
    crosshairCursor(),
    highlightActiveLine(),
    highlightSelectionMatches(),
    search(),
    compartments.codeWrap.of(e.codeWrap ? [EditorView.lineWrapping] : []),
    compartments.indent.of(indentUnit.of(' '.repeat(e.indentSize))),
    keymap.of([
      ...closeBracketsKeymap,
      ...defaultKeymap,
      ...searchKeymap,
      ...historyKeymap,
      ...foldKeymap,
      ...completionKeymap,
    ]),
  ]
}


/** 把拼写检查相关偏好同步到 CodeMirror 编辑区 */
function applySpellSettings(dom: HTMLElement): void {
  const es = getSettings().editor
  dom.spellcheck = Boolean(es.spellCheck)
  // 直接按设置算界面语言：`<html lang>` 要等 React effect 才更新，同步订阅回调里读它会拿到旧语言
  const lang =
    es.spellCheckLanguage === 'auto'
      ? resolveLang() === 'zh'
        ? 'zh-CN'
        : 'en-US'
      : es.spellCheckLanguage
  dom.lang = lang
  // Chromium/WebKitGTK 不实现 autocorrect 属性；在支持的 WebView（WebKit/macOS）才写 on/off，其余平台写 data 属性供将来使用
  dom.setAttribute('data-autocorrect', es.autoCorrectSpelling ? 'on' : 'off')
  if (typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent)) {
    dom.setAttribute('autocorrect', es.autoCorrectSpelling ? 'on' : 'off')
  } else {
    dom.removeAttribute('autocorrect')
  }
  dom.setAttribute('data-grammar-check', es.spellCheckGrammar ? 'on' : 'off')
}

/** 专注/打字机模式开关变化时强制刷新（StateField 装饰重算 + 打字机立即居中） */
const modeRefreshEffect = StateEffect.define<null>()

/** 源码模式打字机：把光标滚到滚动容器（卡片里的 .source-scroll）的垂直中心 */
function centerSourceCaret(view: EditorView): void {
  const scroller = view.dom.closest('.source-scroll') as HTMLElement | null
  if (!scroller) return
  const caret = view.coordsAtPos(view.state.selection.main.head)
  if (!caret) return
  const box = scroller.getBoundingClientRect()
  const delta = caret.top - (box.top + box.height / 2)
  if (Math.abs(delta) > 1) scroller.scrollTop += delta
}

export interface SourceEditorHandle {
  jumpToHeading: (index: number) => void
  /** 当前光标在 markdown 文本里的偏移 */
  caretOffset: () => number | null
  /** 菜单里的编辑命令在源码模式下的对应实现（格式化类在源码模式不可用，菜单里也是禁用的） */
  exec: (id: string) => void
  /** 源码模式下 markdown 就是文档本身，直接取 */
  getMarkdown: () => string | null
  /** 跳到指定行（侧栏全局搜索点结果时用） */
  jumpToLine: (line: number) => void
  /** 在当前选区插入纯文本 */
  insertText: (text: string) => void
  /** 插入 Markdown 链接；有选区时作为链接文字 */
  insertLink: (url: string) => void
  /** 插入 Markdown 图片 */
  insertImage: (src: string, alt?: string) => void
  /** 当前选中/光标所在行的 Markdown 图片信息 */
  getSelectedImageInfo: () => { src: string; alt: string; width: number | null; height: number | null } | null
  /** 设置选中图片宽高（写回 Markdown 尺寸语法） */
  setSelectedImageSize: (width: number | null, height: number | null) => boolean
  /** 当前光标/选区关联到的图片 src（无则 null） */
  getSelectedImageSrc: () => string | null
  /** 文档内所有本地图片引用（src 为 Markdown 原文） */
  getLocalImages: () => Array<{ src: string; pos: number }>
  /** 按映射改写图片 src（同 src 全部替换） */
  replaceImageSrcs: (map: Record<string, string>) => void
  /** 删除匹配 src 的图片语法 */
  removeImageNodes: (src: string) => void
  /** 当前光标/选区所在链接的 URL（Markdown 链接或裸 URL，无则 null） */
  getLinkUrl: () => string | null
  /** 查找/替换：源码模式直接用 CodeMirror 自带的那套（@codemirror/search） */
  setSearch: (opts: SearchOpts, replacement: string) => number
  findNext: (backwards: boolean) => void
  replaceCurrent: (replacement: string) => void
  replaceAllMatches: (replacement: string) => void
}

interface SourceEditorProps {
  value: string
  onChange: (value: string) => void
  /** 挂载后把光标放到这个 markdown 偏移处（从所见即所得切过来时用） */
  initialCaret?: number | null
  /** 选区变化时上报选中文本（空选区上报 ''） */
  onSelectionChange?: (text: string) => void
  /** 挂载完成后回一次内容 —— 与所见即所得的 onReady 对称（源码模式无规范化，原样回传） */
  onReady?: (markdown: string) => void
  /** 文档变化的同步通知（未去抖）：App 用来标记「有待同步的编辑」 */
  onDocChanged?: () => void
  /** 拼写检查 */
  spellCheck?: boolean
  /** 打字机模式：光标保持在滚动容器垂直中心（与所见即所得一致） */
  typewriter?: boolean
  /** 专注模式：光标所在行加 .inkmark-focus-line，其余行由 CSS 压暗（与所见即所得一致） */
  focusMode?: boolean
  /** 粘贴/拖入图片时调用：返回可用的相对路径（如 assets/xxx.png），返回 null 表示不处理 */
  onImage?: (file: File) => Promise<string | null>
  ref?: Ref<SourceEditorHandle>
}

const SRC_IMAGE_RE = /!\[((?:\\.|[^\]\\\n])*)\]\(\s*([^)\s]+)(?:\s+=((?:\d+)?)(?:x(\d+))?)?\s*\)/

interface SourceImageInfo {
  from: number
  to: number
  alt: string
  src: string
  width: number | null
  height: number | null
}

function imageInfoFromMatch(m: RegExpExecArray): SourceImageInfo {
  const w = m[3] ? Number(m[3]) : null
  const h = m[4] ? Number(m[4]) : null
  return {
    from: m.index,
    to: m.index + m[0].length,
    alt: m[1],
    src: m[2],
    width: w && Number.isFinite(w) ? w : null,
    height: h && Number.isFinite(h) ? h : null,
  }
}

/** 在文本里找图片：优先 offset 命中的那张（同一行多图时定位到光标所在图片），没命中回退第一张 */
function findImageInText(text: string, offset: number, selected: boolean): SourceImageInfo | null {
  const re = new RegExp(SRC_IMAGE_RE.source, 'g')
  let m: RegExpExecArray | null
  let first: RegExpExecArray | null = null
  let atOffset: RegExpExecArray | null = null
  while ((m = re.exec(text))) {
    first ??= m
    if (offset >= m.index && offset <= m.index + m[0].length) atOffset ??= m
  }
  const chosen = selected ? atOffset : (atOffset ?? first)
  return chosen ? imageInfoFromMatch(chosen) : null
}

function imageSizeMarkdown(alt: string, src: string, width: number | null, height: number | null): string {
  const dim = width || height ? ` =${width ?? ''}${height ? `x${height}` : ''}` : ''
  return `![${alt}](${src}${dim})`
}

/** 源码模式图片节点 → HTML `<img>`（与 WYSIWYG 的 htmlImageMarkup 保持同样转义） */
function sourceImageHtml(alt: string, src: string, width: number | null, height: number | null): string {
  const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const w = width ? ` width="${width}"` : ''
  const h = height ? ` height="${height}"` : ''
  return `<img src="${esc(src)}" alt="${esc(alt)}"${w}${h} />`
}

/** HTML 字符串 → Markdown 图片语法；不是恰好单个 `<img>` 元素时返回 null */
function htmlImageMarkdown(html: string): string | null {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const body = doc.body
  const img = body.firstElementChild
  if (!img || img.tagName !== 'IMG' || body.children.length !== 1) return null
  if ((body.textContent ?? '').trim()) return null
  for (const node of Array.from(body.childNodes)) {
    if (node === img) continue
    if (node.nodeType === Node.TEXT_NODE && !(node.textContent ?? '').trim()) continue
    return null
  }
  const src = img.getAttribute('src') ?? ''
  if (!src) return null
  return imageSizeMarkdown(
    img.getAttribute('alt') ?? '',
    src,
    parsePositiveInt(img.getAttribute('width')),
    parsePositiveInt(img.getAttribute('height')),
  )
}

function notifyImageConvertFailed(detail: string): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('inkmark:image-convert-failed', { detail }))
  }
}

function selectedImageRange(view: EditorView): { from: number; to: number; alt: string; src: string; width: number | null; height: number | null } | null {
  const sel = view.state.selection.main
  const selected = sel.from !== sel.to
  const line = view.state.doc.lineAt(sel.head)
  if (selected) {
    const text = view.state.doc.sliceString(sel.from, sel.to)
    const hit = findImageInText(text, sel.head - sel.from, true)
    if (hit) return { from: sel.from + hit.from, to: sel.from + hit.to, alt: hit.alt, src: hit.src, width: hit.width, height: hit.height }
  }
  const hit = findImageInText(line.text, sel.head - line.from, false)
  if (!hit) return null
  return { from: line.from + hit.from, to: line.from + hit.to, alt: hit.alt, src: hit.src, width: hit.width, height: hit.height }
}

/** 转义 Markdown 链接文字/图片 alt 里的 `\` `[` `]`，避免拼出无效链接 */
function escapeMarkdownLabel(text: string): string {
  return text.replace(/[\\[\]]/g, '\\$&')
}

/** 把 URL/图片路径包成合法 Markdown 目的地：含空白或括号不配对时用 `<...>` 包裹（<> 转义） */
function markdownDestination(url: string): string {
  const u = url.trim()
  if (!u) return ''
  if (u.startsWith('<') && u.endsWith('>')) return u
  let depth = 0
  let balanced = true
  for (const ch of u) {
    if (ch === '(') depth++
    else if (ch === ')') {
      depth--
      if (depth < 0) {
        balanced = false
        break
      }
    }
  }
  if (depth !== 0) balanced = false
  if (/\s/.test(u) || !balanced || u.includes('<') || u.includes('>')) {
    return `<${u.replace(/[<>]/g, '\\$&')}>`
  }
  return u
}

/** 正整数图片尺寸（HTML width/height 里的 50% / auto 等非法值归 null） */
function parsePositiveInt(value: string | null): number | null {
  if (!value) return null
  const s = value.trim()
  if (!/^\d+$/.test(s)) return null
  const n = Number(s)
  return Number.isFinite(n) && n > 0 ? n : null
}

/** 确保块级内容与前后文字之间有空行（replace 范围起点/终点处的上下文） */
function blankLineSeparators(before: string, after: string): { pre: string; post: string } {
  const pre = before.length === 0 || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n'
  const post = after.length === 0 || after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n'
  return { pre, post }
}

/** 找光标/选区所在的围栏代码块（``` / ~~~）；没有返回 null。返回起止行号与语言。 */
function findFenceBlock(doc: EditorState['doc'], pos: number): { startLine: number; endLine: number; bodyStart: number; bodyEnd: number; lang: string } | null {
  const total = doc.lines
  const cur = doc.lineAt(pos).number
  // 向上找开围栏（最多到文档头）
  let open = 0
  for (let n = cur; n >= 1; n--) {
    const m = /^\s{0,3}(`{3,}|~{3,})\s*(\S*)\s*$/.exec(doc.line(n).text)
    if (m) {
      // 检查它是否已被前面的围栏配对（简单按向上遇到的第一个围栏当开围栏，兼容常见场景）
      open = n
      break
    }
  }
  if (!open) return null
  const openM = /^\s{0,3}(`{3,}|~{3,})\s*(\S*)\s*$/.exec(doc.line(open).text)!
  const fenceCh = openM[1][0]
  const fenceLen = openM[1].length
  let close = 0
  for (let n = open + 1; n <= total; n++) {
    const line = doc.line(n).text
    const m = /^\s{0,3}(`{3,}|~{3,})\s*$/.exec(line)
    if (m && m[1][0] === fenceCh && m[1].length >= fenceLen) {
      close = n
      break
    }
  }
  if (!close || cur < open || cur > close) return null
  const bodyStart = doc.line(open).to + 1
  const bodyEnd = doc.line(close).from
  return { startLine: open, endLine: close, bodyStart, bodyEnd: Math.max(bodyStart, bodyEnd), lang: openM[2] ?? '' }
}

/** 源码模式表格：解析包含 pos 的 GFM 表格（连续的 `|` 行）。返回行列与每个单元格位置。 */
interface TableRange {
  startLine: number
  endLine: number
  from: number
  to: number
  rows: Array<Array<{ text: string; from: number; to: number }>>
}
function parseTableAt(doc: EditorState['doc'], pos: number): TableRange | null {
  const isTableLine = (t: string) => /^\s*\|.*\|\s*$/.test(t) || /^\s*\|[^|]*\|/.test(t)
  const line0 = doc.lineAt(pos)
  if (!isTableLine(line0.text)) return null
  let startLine = line0.number
  let endLine = line0.number
  while (startLine > 1 && isTableLine(doc.line(startLine - 1).text)) startLine--
  while (endLine < doc.lines && isTableLine(doc.line(endLine + 1).text)) endLine++
  const lines: string[] = []
  for (let n = startLine; n <= endLine; n++) lines.push(doc.line(n).text)
  if (lines.length < 2) return null
  const splitCells = (line: string) => {
    const trimmed = line.trim()
    const inner = trimmed.replace(/^\|/, '').replace(/\|$/, '')
    const cells = inner.split('|').map((c) => c.trim())
    return cells
  }
  // 第 2 行必须是分隔行
  if (!/^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/.test(lines[1])) return null
  const rows: Array<Array<{ text: string; from: number; to: number }>> = []
  for (let n = startLine; n <= endLine; n++) {
    const line = doc.line(n)
    if (n === startLine + 1) {
      rows.push(splitCells(line.text).map((text) => ({ text, from: line.from, to: line.to })))
      continue
    }
    const cells = splitCells(line.text)
    const row: Array<{ text: string; from: number; to: number }> = []
    let cursor = line.from
    for (let ci = 0; ci < cells.length; ci++) {
      const rawCell = cells[ci]
      const idx = line.text.indexOf(rawCell, cursor - line.from)
      const cellFrom = idx >= 0 ? line.from + idx : line.from
      row.push({ text: rawCell, from: cellFrom, to: cellFrom + rawCell.length })
      cursor = cellFrom + rawCell.length
    }
    rows.push(row)
  }
  return {
    startLine,
    endLine,
    from: doc.line(startLine).from,
    to: doc.line(endLine).to,
    rows,
  }
}

/** 把一行表格拆成单元格（不含首尾空段） */
function tableCells(line: string): string[] {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim())
}

/** 重建表格行：统一 `| a | b |` 形式 */
function formatTableRow(cells: string[]): string {
  return `| ${cells.join(' | ')} |`
}

/** 源码模式下的 Markdown 格式化命令：包装选区或给行加前缀，返回 true 表示已处理 */
function applyMarkdownCommand(view: EditorView, id: string): boolean {
  const state = view.state
  const sel = state.selection.main
  const doc = state.doc
  const from = sel.from
  const to = sel.to
  const selected = doc.sliceString(from, to)
  const wrap = (before: string, after: string, placeholder: string) => {
    if (selected) {
      const text = before + selected + after
      view.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + before.length, head: from + before.length + selected.length } })
    } else {
      const text = before + placeholder + after
      view.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + before.length, head: from + before.length + placeholder.length } })
    }
    view.focus()
  }
  const wrapMap: Record<string, [string, string, string]> = {
    strong: ['**', '**', '粗体'],
    emphasis: ['*', '*', '斜体'],
    strikethrough: ['~~', '~~', '删除线'],
    highlight: ['==', '==', '高亮'],
    'inline-code': ['`', '`', '代码'],
    'inline-math': ['$', '$', '公式'],
    superscript: ['^', '^', '上标'],
    subscript: ['~', '~', '下标'],
    underline: ['<u>', '</u>', '下划线'],
    comment: ['<!-- ', ' -->', '注释'],
  }
  if (wrapMap[id]) {
    const [a, b, ph] = wrapMap[id]
    wrap(a, b, ph)
    return true
  }
  const lineSel = (fn: (text: string, index: number) => string) => {
    const startLine = doc.lineAt(from).number
    const endLine = doc.lineAt(to).number
    const changes: { from: number; to: number; insert: string }[] = []
    for (let n = startLine; n <= endLine; n++) {
      const line = doc.line(n)
      const next = fn(line.text, n - startLine)
      if (next !== line.text) changes.push({ from: line.from, to: line.to, insert: next })
    }
    if (!changes.length) return
    view.dispatch({ changes })
    view.focus()
  }

  /**
   * 把块级 Markdown 放到独立段落里：
   * - 无选区：在当前行之后另起一块（当前行是空行时替换它）；
   * - 有选区且行内有前后文字：保留前后文字为独立段落，只把选中文字作为块内容；
   * - 其它：整行替换；
   * - 始终保证块前后有空行，避免与相邻文字粘连（如 `---` 跟在文字后变 setext 标题）。
   * 返回块在文档中的起点，便于调用方按需设置选区。
   */
  const applyBlock = (block: string, cursorInBlock: number = block.length) => {
    let replaceFrom: number
    let replaceTo: number
    if (from === to) {
      const line = doc.lineAt(from)
      if (line.text.trim() === '') {
        replaceFrom = line.from
        replaceTo = line.to
      } else {
        replaceFrom = line.to
        replaceTo = line.to
      }
    } else {
      const startLine = doc.lineAt(from)
      const endLine = to > from && doc.lineAt(to).from === to ? doc.lineAt(to - 1) : doc.lineAt(to)
      const prefix = doc.sliceString(startLine.from, from)
      const suffix = doc.sliceString(to, endLine.to)
      // 行内有上下文文字：保留前缀/后缀，块只替换选区本身
      replaceFrom = prefix.trim() ? from : startLine.from
      replaceTo = suffix.trim() ? to : endLine.to
    }
    const before = doc.sliceString(0, replaceFrom)
    const after = doc.sliceString(replaceTo)
    const { pre, post } = blankLineSeparators(before, after)
    const insert = pre + block + post
    const anchor = replaceFrom + pre.length + cursorInBlock
    view.dispatch({ changes: { from: replaceFrom, to: replaceTo, insert }, selection: { anchor } })
    view.focus()
  }
  const heading = /^heading-([1-6])$/.exec(id)
  if (heading) {
    const level = Number(heading[1])
    lineSel((text) => `${'#'.repeat(level)} ${text.replace(/^#{1,6}\s+/, '')}`)
    return true
  }
  if (id === 'paragraph') {
    lineSel((text) => text.replace(/^#{1,6}\s+/, ''))
    return true
  }
  if (id === 'heading-up' || id === 'heading-down') {
    lineSel((text) => {
      const m = /^(#{1,6})\s+(.*)$/.exec(text)
      if (!m) return id === 'heading-up' ? `# ${text}` : text
      const level = Math.min(6, Math.max(1, m[1].length + (id === 'heading-down' ? 1 : -1)))
      return `${'#'.repeat(level)} ${m[2]}`
    })
    return true
  }
  const prefixMap: Record<string, string> = {
    blockquote: '> ',
    'bullet-list': '- ',
    'ordered-list': '1. ',
    'task-list': '- [ ] ',
  }
  if (prefixMap[id]) {
    const prefix = prefixMap[id]
    lineSel((text) => (text.startsWith(prefix) ? text.slice(prefix.length) : prefix + text))
    return true
  }
  if (id === 'task-toggle' || id === 'task-complete' || id === 'task-incomplete') {
    lineSel((text) => {
      if (id === 'task-incomplete') return text.replace(/^([-*+]\s+)\[[ xX]\]\s?/, '$1[ ] ')
      if (/^[-*+]\s+\[[ xX]\]/.test(text)) {
        return id === 'task-complete'
          ? text.replace(/^([-*+]\s+)\[[ xX]\]/, '$1[x]')
          : text.replace(/^([-*+]\s+)\[([ xX])\]/, (_m, p1, mark) => `${p1}[${mark === ' ' ? 'x' : ' '}]`)
      }
      return `- [${id === 'task-complete' ? 'x' : ' '}] ${text}`
    })
    return true
  }
  if (id === 'indent') {
    const unit = ' '.repeat(getSettings().editor.indentSize || 2)
    lineSel((text) => `${unit}${text}`)
    return true
  }
  if (id === 'outdent') {
    const width = getSettings().editor.indentSize || 2
    lineSel((text) => {
      if (text.startsWith('\t')) return text.slice(1)
      const m = /^ +/.exec(text)
      if (!m) return text
      return text.slice(Math.min(m[0].length, width))
    })
    return true
  }
  if (id === 'clear-format') {
    // 行级：去掉块前缀（标题/引用/列表/任务）与行内标记；WYSIWYG 的 clear-format 也退块为正文
    const stripBlock = (text: string) =>
      text.replace(/^(\s*)(?:#{1,6}\s+|>\s?|(?:[-*+]|\d+\.)\s+(?:\[[ xX]\]\s+)?)/, '$1')
    const stripInline = (text: string) =>
      text.replace(/\*\*|~~|==|\*|`|\$|\^|~|<u>|<\/u>|<!--\s?|\s?-->/g, '')
    const startLine = doc.lineAt(from).number
    const endLine = (to > from && doc.lineAt(to).from === to ? doc.lineAt(to - 1) : doc.lineAt(to)).number
    const changes: { from: number; to: number; insert: string }[] = []
    for (let n = startLine; n <= endLine; n++) {
      const line = doc.line(n)
      const next = stripInline(stripBlock(line.text))
      if (next !== line.text) changes.push({ from: line.from, to: line.to, insert: next })
    }
    if (changes.length) view.dispatch({ changes })
    view.focus()
    return true
  }
  if (id === 'hr') {
    applyBlock('---')
    return true
  }
  if (id === 'code-block' || id === 'math-block') {
    if (id === 'math-block') {
      const body = selected || 'x^2'
      const block = `$$\n${body}\n$$`
      applyBlock(block, 3 + body.length)
    } else {
      const body = selected
      const block = `\`\`\`\n${body}\n\`\`\``
      applyBlock(block, 4 + body.length)
    }
    return true
  }
  if (id === 'table') {
    applyBlock('| 列 1 | 列 2 |\n| --- | --- |\n| 内容 | 内容 |', 2)
    return true
  }
  if (id === 'toc') {
    applyBlock('[TOC]', 5)
    return true
  }
  if (id === 'front-matter') {
    if (doc.sliceString(0, 4) === '---\n') return true
    // `title: ` 后光标：'---\n'(4) + 'title: '(7) = 11，否则直接输入标题会黏在冒号前成非法 YAML
    view.dispatch({ changes: { from: 0, insert: '---\ntitle: \n---\n\n' }, selection: { anchor: 11 } })
    view.focus()
    return true
  }
  if (id.startsWith('alert-')) {
    const kind = id.slice('alert-'.length).toUpperCase()
    const body = selected || '内容'
    const quoted = body.split('\n').map((line) => (line ? `> ${line}` : '>')).join('\n')
    applyBlock(`> [!${kind}]\n${quoted}`)
    return true
  }
  if (id === 'footnote') {
    // 取现有脚注最大编号 + 1（不能只数出现次数：定义与代码块里的也会计入）
    let max = 0
    for (const m of doc.toString().matchAll(/\[\^(\d+)\]/g)) max = Math.max(max, Number(m[1]))
    const n = max + 1
    const ref = `[^${n}]`
    const def = `\n\n[^${n}]: 脚注内容`
    const changes = [
      { from, to, insert: ref },
      { from: doc.length, insert: def },
    ]
    // 最终文档 = 原文替换 → 末尾追加定义；选区落在「脚注内容」占位文字上
    const afterReplaceLen = doc.length - (to - from) + ref.length
    const placeholderInDef = def.indexOf('脚注内容')
    const anchor = afterReplaceLen + placeholderInDef
    view.dispatch({ changes, selection: { anchor, head: anchor + '脚注内容'.length } })
    view.focus()
    return true
  }
  if (id === 'link-reference') {
    // 唯一 refN + 末尾追加定义
    const used = new Set<string>()
    for (const m of doc.toString().matchAll(/^\s*\[([^\]^][^\]]*)\]:/gm)) used.add(m[1].toLowerCase())
    let n = 1
    while (used.has(`ref${n}`)) n++
    const label = `ref${n}`
    const text = selected || '链接文字'
    const ref = `[${text}][${label}]`
    const def = `\n\n[${label}]: https://example.com`
    const changes = [
      { from, to, insert: ref },
      { from: doc.length, insert: def },
    ]
    const anchor = from + 1
    view.dispatch({ changes, selection: { anchor, head: anchor + text.length } })
    view.focus()
    return true
  }
  if (id === 'delete-block') {
    const line = doc.lineAt(from)
    if (line.text.trim() === '') {
      // 空行：只删除这一个空行，不能向上/向下吞并相邻段落（原实现会把整篇清空）
      const delFrom = line.to < doc.length ? line.from : Math.max(0, line.from - 1)
      const delTo = line.to < doc.length ? line.to + 1 : line.to
      view.dispatch({ changes: { from: delFrom, to: delTo, insert: '' }, selection: { anchor: Math.min(delFrom, Math.max(0, doc.length - (delTo - delFrom))) } })
    } else {
      let start = line.number
      let end = line.number
      while (start > 1 && doc.line(start - 1).text.trim() !== '') start--
      while (end < doc.lines && doc.line(end + 1).text.trim() !== '') end++
      let a: number = doc.line(start).from
      let b: number = doc.line(end).to
      if (b < doc.length) b += 1
      else if (a > 0) a -= 1
      view.dispatch({ changes: { from: a, to: b, insert: '' }, selection: { anchor: Math.min(a, Math.max(0, doc.length - (b - a))) } })
    }
    view.focus()
    return true
  }
  if (id === 'image-to-html' || id === 'image-from-html') {
    if (id === 'image-to-html') {
      let hit: { from: number; to: number; alt: string; src: string; width: number | null; height: number | null } | null = null
      const trimmedSel = selected.trim()
      if (trimmedSel) {
        const m = /^!\[((?:\\.|[^\]\\\n])*)\]\(\s*([^)\s]+)(?:\s+=((?:\d+)?)(?:x(\d+))?)?\s*\)$/.exec(trimmedSel)
        if (m) {
          const w = m[3] ? Number(m[3]) : null
          const h = m[4] ? Number(m[4]) : null
          hit = {
            from,
            to,
            alt: m[1],
            src: m[2],
            width: w && Number.isFinite(w) ? w : null,
            height: h && Number.isFinite(h) ? h : null,
          }
        }
      }
      // 光标在图片所在行也可直接转换（与「调整图片大小」一致）
      if (!hit) hit = selectedImageRange(view)
      if (!hit) {
        notifyImageConvertFailed('请先选中一张图片')
        return true
      }
      const html = sourceImageHtml(hit.alt, hit.src, hit.width, hit.height)
      view.dispatch({ changes: { from: hit.from, to: hit.to, insert: html }, selection: { anchor: hit.from, head: hit.from + html.length } })
      view.focus()
      return true
    }
    let rangeFrom = from
    let rangeTo = to
    let htmlText = selected
    if (!htmlText) {
      const line = doc.lineAt(from)
      const re = /<img\b[^>]*\/?>/gi
      let fallback: { from: number; to: number; text: string } | null = null
      let m: RegExpExecArray | null
      while ((m = re.exec(line.text))) {
        const start = line.from + m.index
        const end = start + m[0].length
        if (!fallback) fallback = { from: start, to: end, text: m[0] }
        if (from >= start && from <= end) {
          fallback = { from: start, to: end, text: m[0] }
          break
        }
      }
      if (fallback) {
        rangeFrom = fallback.from
        rangeTo = fallback.to
        htmlText = fallback.text
      }
    }
    if (!htmlText) {
      notifyImageConvertFailed('请先选中一个 HTML 图片标签')
      return true
    }
    const md = htmlImageMarkdown(htmlText)
    if (!md) {
      notifyImageConvertFailed('选中的 HTML 不是单个 <img> 标签')
      return true
    }
    view.dispatch({ changes: { from: rangeFrom, to: rangeTo, insert: md }, selection: { anchor: rangeFrom, head: rangeFrom + md.length } })
    view.focus()
    return true
  }
  // ── 表格操作（源码模式按 Markdown 文本改） ──
  if (id.startsWith('table-')) {
    const table = parseTableAt(doc, from)
    if (!table) return true
    const lines: string[] = []
    for (let n = table.startLine; n <= table.endLine; n++) lines.push(doc.line(n).text)
    const header = tableCells(lines[0])
    const sep = lines[1]
    const body = lines.slice(2).map(tableCells)
    const all = [header, ...body]
    // 光标所在行 / 列（在 body 里按行号算；分隔行按列定位）
    const curLine = doc.lineAt(from).number
    // 列：按该行文本里光标的位置数 `|`
    const rawLine = doc.line(curLine).text
    let col = 0
    {
      const off = from - doc.line(curLine).from
      for (let i = 0; i < off && i < rawLine.length; i++) if (rawLine[i] === '|') col++
      // 去掉前导 `|` 的偏移
      if (/^\s*\|/.test(rawLine)) col = Math.max(0, col - 1)
    }
    const cols = header.length
    const colIdx = Math.max(0, Math.min(cols - 1, col))
    const rebuild = (matrix: string[][]) => {
      const out = [`| ${matrix[0].join(' | ')} |`, sep, ...matrix.slice(1).map(formatTableRow)]
      return out.join('\n')
    }
    let next: string | null = null
    if (id === 'table-row-before') {
      const at = curLine <= table.startLine ? 1 : curLine === table.startLine + 1 ? 1 : curLine - table.startLine
      const row = Array(cols).fill('')
      all.splice(at, 0, row)
      next = rebuild(all)
    } else if (id === 'table-row-after') {
      const at = curLine <= table.startLine ? 1 : curLine === table.startLine + 1 ? 1 : curLine - table.startLine + 1
      all.splice(at, 0, Array(cols).fill(''))
      next = rebuild(all)
    } else if (id === 'table-row-delete') {
      if (all.length <= 1) return true
      const at = curLine <= table.startLine ? 0 : curLine === table.startLine + 1 ? 0 : curLine - table.startLine - 1
      all.splice(at, 1)
      next = rebuild(all)
    } else if (id === 'table-col-before' || id === 'table-col-after' || id === 'table-col-delete') {
      const insertAt = id === 'table-col-before' ? colIdx : colIdx + 1
      for (const row of all) {
        if (id === 'table-col-delete') {
          if (row.length <= 1) continue
          row.splice(colIdx, 1)
        } else {
          row.splice(Math.min(insertAt, row.length), 0, '')
        }
      }
      // 分隔行按新列数重生成（保留原有对齐符）
      const sepCells = tableCells(sep)
      if (id === 'table-col-delete') sepCells.splice(Math.min(colIdx, sepCells.length - 1), 1)
      else sepCells.splice(Math.min(insertAt, sepCells.length), 0, '---')
      const newSep = formatTableRow(sepCells)
      const out = [`| ${all[0].join(' | ')} |`, newSep, ...all.slice(1).map(formatTableRow)]
      next = out.join('\n')
    } else if (id === 'table-row-up' || id === 'table-row-down') {
      const idx = curLine <= table.startLine ? 0 : curLine === table.startLine + 1 ? 0 : curLine - table.startLine - 1
      const swap = id === 'table-row-up' ? idx - 1 : idx + 1
      if (idx >= 0 && swap >= 0 && swap < all.length) {
        const tmp = all[idx]
        all[idx] = all[swap]
        all[swap] = tmp
        next = rebuild(all)
      }
    } else if (id === 'table-col-left' || id === 'table-col-right') {
      const swap = id === 'table-col-left' ? colIdx - 1 : colIdx + 1
      if (swap >= 0 && swap < cols) {
        for (const row of all) {
          if (swap >= row.length) continue
          const tmp = row[colIdx]
          row[colIdx] = row[swap]
          row[swap] = tmp
        }
        next = rebuild(all)
      }
    } else if (id === 'table-copy') {
      const text = [all[0], ...all.slice(1)].map((r) => r.join('\t')).join('\n')
      void navigator.clipboard?.writeText(text).catch(() => {})
      view.focus()
      return true
    } else if (id === 'table-delete') {
      let delFrom = table.from
      let delTo = table.to
      if (delTo < doc.length) delTo += 1
      else if (delFrom > 0) delFrom -= 1
      view.dispatch({ changes: { from: delFrom, to: delTo, insert: '' }, selection: { anchor: Math.min(delFrom, Math.max(0, doc.length - (delTo - delFrom))) } })
      view.focus()
      return true
    }
    if (next !== null) {
      view.dispatch({ changes: { from: table.from, to: table.to, insert: next }, selection: { anchor: table.from + next.length } })
    }
    view.focus()
    return true
  }

  // ── 代码块工具（源码模式） ──
  if (id === 'code-copy' || id === 'code-auto-indent' || id === 'code-delete') {
    const fence = findFenceBlock(doc, from)
    if (!fence) {
      view.focus()
      return true
    }
    if (id === 'code-copy') {
      const body = doc.sliceString(fence.bodyStart, fence.bodyEnd)
      void navigator.clipboard?.writeText(body).catch(() => {})
    } else if (id === 'code-auto-indent') {
      const lines = doc.sliceString(fence.bodyStart, fence.bodyEnd).split('\n')
      const nonEmpty = lines.filter((l) => l.trim().length > 0)
      if (nonEmpty.length) {
        const common = Math.min(...nonEmpty.map((l) => l.match(/^[ \t]*/)?.[0].length ?? 0))
        const out = lines.map((l) => (l.trim() ? l.slice(common) : l)).join('\n')
        if (out !== lines.join('\n')) {
          view.dispatch({ changes: { from: fence.bodyStart, to: fence.bodyEnd, insert: out }, selection: { anchor: fence.bodyStart } })
        }
      }
    } else {
      let delFrom = doc.line(fence.startLine).from
      let delTo = doc.line(fence.endLine).to
      if (delTo < doc.length) delTo += 1
      else if (delFrom > 0) delFrom -= 1
      view.dispatch({ changes: { from: delFrom, to: delTo, insert: '' }, selection: { anchor: Math.min(delFrom, Math.max(0, doc.length - (delTo - delFrom))) } })
    }
    view.focus()
    return true
  }

  // ── 数学复制 / 刷新 ──
  if (id === 'math-copy-tex' || id === 'math-copy-mathml') {
    // 选区或光标所在行/公式块里的数学内容
    const line = doc.lineAt(from)
    let tex = selected.trim()
    if (!tex) {
      const block = /^\s*\$\$\s*([\s\S]*?)\s*\$\$\s*$/m.exec(line.text)
      if (block) tex = block[1].trim()
    }
    if (!tex && !selected) {
      const rest = doc.sliceString(from)
      const m = /^\s*\$\$\s*([\s\S]*?)\s*\$\$/.exec(rest)
      if (m) tex = m[1].trim()
    }
    if (tex) {
      if (id === 'math-copy-tex') {
        void navigator.clipboard?.writeText(tex).catch(() => {})
      } else {
        void import('katex')
          .then((m) => {
            const katex = ((m as { default?: unknown }).default ?? m) as { renderToString: (s: string, o: Record<string, unknown>) => string }
            const html = katex.renderToString(tex, { throwOnError: false, output: 'mathml', displayMode: false })
            const math = /<math[\s\S]*?<\/math>/.exec(html)?.[0]
            if (math) void navigator.clipboard?.writeText(math)
          })
          .catch(() => {})
      }
    }
    view.focus()
    return true
  }
  if (id === 'math-refresh') {
    window.dispatchEvent(new Event('inkmark:refresh-math'))
    return true
  }
  if (id === 'spellcheck-now') {
    const dom = view.contentDOM
    const on = dom.spellcheck
    dom.spellcheck = false
    void dom.offsetHeight
    dom.spellcheck = on
    view.focus()
    return true
  }
  if (id === 'image-delete-node') {
    const hit = selectedImageRange(view)
    if (hit) {
      view.dispatch({ changes: { from: hit.from, to: hit.to, insert: '' }, selection: { anchor: hit.from } })
      view.focus()
    }
    return true
  }

  if (id === 'insert-paragraph-before' || id === 'insert-paragraph-after') {
    const line = doc.lineAt(from)
    if (line.text.trim() === '') {
      view.dispatch({ selection: { anchor: line.from } })
      view.focus()
      return true
    }
    // 插入 3 个换行并把光标放在新空行：前后各隔一个空行（直接输入不会黏到相邻段落）
    if (id === 'insert-paragraph-before') {
      view.dispatch({ changes: { from: line.from, insert: '\n\n\n' }, selection: { anchor: line.from + 1 } })
    } else {
      view.dispatch({ changes: { from: line.to, insert: '\n\n\n' }, selection: { anchor: line.to + 2 } })
    }
    view.focus()
    return true
  }
  return false
}

/** 源码模式编辑器（Ctrl+/ 切换）。挂载时以 value 初始化，之后内容变化由用户编辑驱动 */
export function SourceEditor({
  value,
  onChange,
  initialCaret,
  onSelectionChange,
  onReady,
  onDocChanged,
  spellCheck,
  typewriter,
  focusMode,
  onImage,
  ref,
}: SourceEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const onChangeRef = useRef(onChange)
  const onSelRef = useRef(onSelectionChange)
  const onReadyRef = useRef(onReady)
  const onDocChangedRef = useRef(onDocChanged)
  const spellCheckRef = useRef(spellCheck)
  const typewriterRef = useRef(Boolean(typewriter))
  const focusModeRef = useRef(Boolean(focusMode))
  const onImageRef = useRef(onImage)

  // 在渲染阶段写 ref 会被 React 警告/在并发渲染下提交过期值；放到 effect 里同步，
  // 声明在挂载 effect 之前，保证首次挂载时回调已是最新值
  useEffect(() => {
    onChangeRef.current = onChange
    onSelRef.current = onSelectionChange
    onReadyRef.current = onReady
    onDocChangedRef.current = onDocChanged
    spellCheckRef.current = spellCheck
    typewriterRef.current = Boolean(typewriter)
    focusModeRef.current = Boolean(focusMode)
    onImageRef.current = onImage
  })

  // 拼写检查：直接改 contentDOM 的 spellcheck 属性，不用重建视图
  useEffect(() => {
    const view = viewRef.current
    if (view) applySpellSettings(view.contentDOM)
  }, [spellCheck])
  // 序列化去抖：doc 一变只重置计时器，停下 250ms 才把整篇 toString() 出来
  // （大文档每键 O(n) 的卡顿就是这么来的）。等不了去抖的路径由 App 的 freshMarkdown() 兜底
  const changeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastReportedRef = useRef(value)
  const applyQuery = (view: EditorView, opts: SearchOpts, replacement: string) => {
    view.dispatch({
      effects: setSearchQuery.of(
        new SearchQuery({
          search: opts.query,
          replace: replacement,
          caseSensitive: opts.caseSensitive,
          literal: true,
          wholeWord: opts.wholeWord,
          regexp: opts.regex,
        }),
      ),
    })
  }
  const replaceWithQuery = (view: EditorView, replacement: string, all: boolean) => {
    // 以编辑器当前 SearchQuery 为准：用户在 CodeMirror 自带查找面板里改过条件也能同步
    const query = getSearchQuery(view.state)
    if (!query.valid) return
    const next = new SearchQuery({
      search: query.search,
      caseSensitive: query.caseSensitive,
      // 与查找面板/WYSIWYG 对齐：查询串按字面处理，不把 `\n` 等反斜杠转义展开成控制字符
      literal: true,
      regexp: query.regexp,
      wholeWord: query.wholeWord,
      test: query.test,
      replace: replacement,
    })
    view.dispatch({ effects: setSearchQuery.of(next) })
    if (all) replaceAll(view)
    else replaceNext(view)
    view.focus()
  }

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const compartments: EditorSettingCompartments = {
      autoPair: new Compartment(),
      codeWrap: new Compartment(),
      indent: new Compartment(),
    }
    // 专注模式装饰：只在光标所在行挂 .inkmark-focus-line（其余行由 CSS 压暗）
    const focusLineField = StateField.define<DecorationSet>({
      create: () => Decoration.none,
      update(_deco, tr) {
        if (!focusModeRef.current) return Decoration.none
        const line = tr.state.doc.lineAt(tr.state.selection.main.head)
        return Decoration.set([Decoration.line({ class: 'inkmark-focus-line' }).range(line.from)])
      },
      provide: (f) => EditorView.decorations.from(f),
    })
    // 用 ViewPlugin 计算可见范围语法提示（StateField 里拿不到 view 的 visibleRanges）
    const grammarPlugin = ViewPlugin.fromClass(
      class {
        decorations: DecorationSet = Decoration.none
        constructor(private readonly view: EditorView) {
          this.compute()
        }
        update(u: ViewUpdate) {
          const refresh = u.transactions.some((tr) => tr.effects.some((e) => e.is(modeRefreshEffect)))
          if (u.docChanged || u.viewportChanged || refresh) this.compute()
        }
          compute() {
          const es = getSettings().editor
          if (!(es.spellCheck && es.spellCheckGrammar)) {
            this.decorations = Decoration.none
            return
          }
          const decos: Array<ReturnType<ReturnType<typeof Decoration.mark>['range']>> = []
          for (const { from, to } of this.view.visibleRanges) {
            const text = this.view.state.doc.sliceString(from, to)
            for (const h of findGrammarHints(text)) {
              decos.push(
                Decoration.mark({
                  class: 'inkmark-grammar-mark',
                  attributes: { title: h.reason },
                }).range(from + h.start, from + h.end),
              )
            }
          }
          this.decorations = Decoration.set(decos, true)
        }
      },
      { decorations: (v) => v.decorations },
    )
    // 打字机模式：选区/文档变化或模式开关刷新时把光标滚到滚动容器中心。
    // 不能在 plugin update 里同步读布局（CodeMirror 禁止 readMeasured during update），延到下一帧
    const typewriterPlugin = ViewPlugin.fromClass(
      class {
        private frame: number | null = null
        constructor(private readonly view: EditorView) {}
        update(u: ViewUpdate) {
          if (!typewriterRef.current) return
          const forced = u.transactions.some((tr) => tr.effects.some((e) => e.is(modeRefreshEffect)))
          if (!forced && !u.docChanged && !u.selectionSet) return
          if (this.frame !== null) return
          this.frame = requestAnimationFrame(() => {
            this.frame = null
            centerSourceCaret(this.view)
          })
        }
        destroy() {
          if (this.frame !== null) cancelAnimationFrame(this.frame)
        }
      },
    )
    const view = new EditorView({
      parent: container,
      state: EditorState.create({
        doc: value,
        extensions: [
          ...sourceSetup(compartments),
          markdown(),
          focusLineField,
          grammarPlugin,
          typewriterPlugin,
          keymap.of([indentWithTab]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              onDocChangedRef.current?.()
              if (changeTimerRef.current) clearTimeout(changeTimerRef.current)
              changeTimerRef.current = setTimeout(() => {
                changeTimerRef.current = null
                const v = viewRef.current
                if (v) {
                  const text = v.state.doc.toString()
                  lastReportedRef.current = text
                  onChangeRef.current(text)
                }
              }, 250)
            }
            if (update.selectionSet || update.docChanged) {
              const sel = update.state.selection.main
              onSelRef.current?.(sel.empty ? '' : update.state.sliceDoc(sel.from, sel.to))
            }
          }),
          // 快捷键（Ctrl+S 等）冒泡到 window 由 App 处理。
          // Mod-/ 必须用高优先级抢在 basicSetup 的 toggleComment 前面，
          // 否则 Ctrl+/ 会一边把整行包成 <!-- --> 一边切模式
          Prec.high(
            keymap.of([
              {
                key: 'Mod-/',
                run: () => true,
              },
            ]),
          ),
          // 选中文字后用 Markdown 符号包裹（偏好设置 → 编辑器 → 用 Markdown 符号包裹选中文字）
          // 与所见即所得一致：* ` ~ = $ 在有选区时按一次把选区包起来
          EditorView.inputHandler.of((view, from, to, text) => {
            if (!getSettings().editor.autoPairMarkdown) return false
            if (from === to || !'*`~=$'.includes(text)) return false
            const picked = view.state.sliceDoc(from, to)
            if (!picked) return false
            const paired: Record<string, [string, string]> = {
              '*': ['*', '*'],
              '`': ['`', '`'],
              '~': ['~~', '~~'],
              '=': ['==', '=='],
              '$': ['$', '$'],
            }
            const [a, b] = paired[text] ?? [text, text]
            const wrapped = a + picked + b
            const start = from + a.length
            view.dispatch({
              changes: { from, to, insert: wrapped },
              selection: { anchor: start, head: start + picked.length },
              userEvent: 'input',
            })
            return true
          }),
          // 粘贴/拖入图片：源码模式与所见即所得走同一个 onImage 落盘，再把 Markdown 引用插进源码
          EditorView.domEventHandlers({
            paste(event, view) {
              const files = Array.from(event.clipboardData?.files ?? []).filter((f) => f.type.startsWith('image/'))
              if (!files.length) return false
              event.preventDefault()
              void (async () => {
                for (const file of files) {
                  const src = await onImageRef.current?.(file)
                  if (!src) continue
                  const sel = view.state.selection.main
                  const md = `![${escapeMarkdownLabel(file.name || 'image')}](${markdownDestination(src)})`
                  view.dispatch({ changes: { from: sel.from, to: sel.to, insert: md }, selection: { anchor: sel.from + md.length } })
                  view.focus()
                }
              })()
              return true
            },
            drop(event, view) {
              const files = Array.from(event.dataTransfer?.files ?? []).filter((f) => f.type.startsWith('image/'))
              if (!files.length) return false
              event.preventDefault()
              const pos = view.state.selection.main.head
              void (async () => {
                let at = pos
                for (const file of files) {
                  const src = await onImageRef.current?.(file)
                  if (!src) continue
                  const md = `![${escapeMarkdownLabel(file.name || 'image')}](${markdownDestination(src)})`
                  view.dispatch({ changes: { from: at, to: at, insert: md }, selection: { anchor: at + md.length } })
                  at += md.length
                  view.focus()
                }
              })()
              return true
            },
          }),
        ],
      }),
    })
    viewRef.current = view
    applySpellSettings(view.contentDOM)
    let lastSettings = {
      autoPairBrackets: getSettings().editor.autoPairBrackets,
      codeWrap: getSettings().editor.codeWrap,
      indentSize: getSettings().editor.indentSize,
      spellCheck: getSettings().editor.spellCheck,
      spellCheckGrammar: getSettings().editor.spellCheckGrammar,
    }
    const unsubscribeSettings = subscribeSettings(() => {
      const e = getSettings().editor
      if (viewRef.current) applySpellSettings(viewRef.current.contentDOM)
      const effects: StateEffect<unknown>[] = []
      if (e.autoPairBrackets !== lastSettings.autoPairBrackets) {
        effects.push(compartments.autoPair.reconfigure(e.autoPairBrackets ? [closeBrackets()] : []))
      }
      if (e.codeWrap !== lastSettings.codeWrap) {
        effects.push(compartments.codeWrap.reconfigure(e.codeWrap ? EditorView.lineWrapping : []))
      }
      if (e.indentSize !== lastSettings.indentSize) {
        effects.push(compartments.indent.reconfigure(indentUnit.of(' '.repeat(e.indentSize))))
      }
      if (e.spellCheck !== lastSettings.spellCheck || e.spellCheckGrammar !== lastSettings.spellCheckGrammar) {
        effects.push(modeRefreshEffect.of(null))
      }
      lastSettings = {
        autoPairBrackets: e.autoPairBrackets,
        codeWrap: e.codeWrap,
        indentSize: e.indentSize,
        spellCheck: e.spellCheck,
        spellCheckGrammar: e.spellCheckGrammar,
      }
      if (effects.length) view.dispatch({ effects })
    })
    // 挂载完成：回一次内容当基线（源码模式无规范化，就是 value 本身）
    onReadyRef.current?.(value)
    // 从所见即所得切过来：光标落到对应偏移（CodeMirror 自己会夹到合法范围内）
    if (initialCaret !== null && initialCaret !== undefined) {
      // 跨编辑器映射可能落在文档末尾之后（例如哨兵插入段落边界导致的偏移），必须夹到合法范围
      const anchor = Math.max(0, Math.min(initialCaret, view.state.doc.length))
      view.dispatch({
        selection: { anchor },
        scrollIntoView: true,
      })
    }
    view.focus()
    return () => {
      // 卸载前补发还在去抖窗口里的改动（切回所见即所得时 App 拿 content 才是新的）。
      // 但如果 getMarkdown() 已经把最新文本交给父组件，或文本自上次上报后没变，
      // 就不能再回调 onChange——否则切文档后旧实例会把新文档内容覆盖成旧文本。
      if (changeTimerRef.current) {
        clearTimeout(changeTimerRef.current)
        changeTimerRef.current = null
        const text = view.state.doc.toString()
        if (text !== lastReportedRef.current) onChangeRef.current(text)
      }
      unsubscribeSettings()
      view.destroy()
      viewRef.current = null
    }
    // 仅挂载时初始化；外部 value 变化不回写（切换模式时整个组件重挂载）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // 专注/打字机模式开关变化时刷新：装饰重算、打字机立即居中（refs 由上面的同步 effect 先更新）
  useEffect(() => {
    const view = viewRef.current
    if (view) view.dispatch({ effects: modeRefreshEffect.of(null) })
  }, [focusMode, typewriter])

  // 大纲跳转：用同一套 parseHeadings，行号与 CodeMirror 文档一致
  useImperativeHandle(
    ref,
    () => ({
      caretOffset: () => viewRef.current?.state.selection.main.head ?? null,
      exec(id) {
        const view = viewRef.current
        if (!view) return
        if (applyMarkdownCommand(view, id)) return
        if (id === 'undo' || id === 'redo') {
          // EditorView 本身满足 StateCommand 的 target 形状，且 dispatch 会正确绑定 this
          ;(id === 'undo' ? undo : redo)(view)
          view.focus()
        } else if (id === 'select-all') {
          view.dispatch({ selection: { anchor: 0, head: view.state.doc.length } })
          view.focus()
        } else if (id === 'delete-range') {
          // 剪切用：删除当前选区（空选区不动，App 侧已先判空）
          const sel = view.state.selection.main
          if (sel.from === sel.to) return
          view.dispatch({ changes: { from: sel.from, to: sel.to, insert: '' }, selection: { anchor: sel.from } })
          view.focus()
        } else if (
          id === 'select-word' ||
          id === 'select-line' ||
          id === 'select-block' ||
          id === 'delete-word' ||
          id === 'delete-line'
        ) {
          const state = view.state
          const sel = state.selection.main
          const line = state.doc.lineAt(sel.head)
          let from = line.from
          let to = line.to
          if (id === 'select-word' || id === 'delete-word') {
            const text = line.text
            const off = sel.head - line.from
            const isWord = (ch: string) => /[\p{L}\p{N}_]/u.test(ch)
            let a = off
            let b = off
            if (off < text.length && isWord(text[off])) {
              while (a > 0 && isWord(text[a - 1])) a--
              while (b < text.length && isWord(text[b])) b++
            } else if (off > 0 && isWord(text[off - 1])) {
              while (a > 0 && isWord(text[a - 1])) a--
              while (b < text.length && isWord(text[b])) b++
            } else {
              a = b = off
            }
            from = line.from + a
            to = line.from + b
          } else if (id === 'select-block') {
            let startLine = line.number
            let endLine = line.number
            while (startLine > 1 && state.doc.line(startLine - 1).text.trim() !== '') startLine--
            while (endLine < state.doc.lines && state.doc.line(endLine + 1).text.trim() !== '') endLine++
            from = state.doc.line(startLine).from
            to = state.doc.line(endLine).to
          }
          if (from === to && id !== 'delete-line') return
          if (id === 'delete-line') {
            const end = line.to < state.doc.length ? line.to + 1 : line.to
            view.dispatch({ changes: { from: line.from, to: end, insert: '' } })
          } else if (id === 'delete-word') {
            if (from === to) return
            view.dispatch({ changes: { from, to, insert: '' } })
          } else {
            view.dispatch({ selection: { anchor: from, head: to } })
          }
          view.focus()
        }
      },
      getSelectedImageInfo() {
        const view = viewRef.current
        if (!view) return null
        const hit = selectedImageRange(view)
        return hit ? { src: hit.src, alt: hit.alt, width: hit.width, height: hit.height } : null
      },
      setSelectedImageSize(width, height) {
        const view = viewRef.current
        if (!view) return false
        const hit = selectedImageRange(view)
        if (!hit) return false
        // 尺寸语法只接受正整数（小数/负数会被 =WxH 预处理漏掉，重开就丢尺寸）
        const w = width != null && Number.isFinite(width) && width > 0 ? Math.max(1, Math.round(width)) : null
        const h = height != null && Number.isFinite(height) && height > 0 ? Math.max(1, Math.round(height)) : null
        const md = imageSizeMarkdown(hit.alt, hit.src, w, h)
        view.dispatch({ changes: { from: hit.from, to: hit.to, insert: md }, selection: { anchor: hit.from + md.length } })
        view.focus()
        return true
      },
      getSelectedImageSrc() {
        const view = viewRef.current
        if (!view) return null
        return selectedImageRange(view)?.src ?? null
      },
      getLocalImages() {
        const view = viewRef.current
        if (!view) return []
        const text = view.state.doc.toString()
        const re = new RegExp(SRC_IMAGE_RE.source, 'g')
        const out: Array<{ src: string; pos: number }> = []
        let m: RegExpExecArray | null
        while ((m = re.exec(text))) {
          const src = m[2]
          if (src && !/^(https?:|data:|mailto:)/i.test(src)) out.push({ src, pos: m.index })
        }
        return out
      },
      replaceImageSrcs(map) {
        const view = viewRef.current
        if (!view) return
        const text = view.state.doc.toString()
        const re = new RegExp(SRC_IMAGE_RE.source, 'g')
        const changes: Array<{ from: number; to: number; insert: string }> = []
        let m: RegExpExecArray | null
        while ((m = re.exec(text))) {
          const next = map[m[2]]
          if (!next || next === m[2]) continue
          const imageMd = imageSizeMarkdown(m[1], next, m[3] ? Number(m[3]) : null, m[4] ? Number(m[4]) : null)
          changes.push({ from: m.index, to: m.index + m[0].length, insert: imageMd })
        }
        if (!changes.length) return
        for (let i = changes.length - 1; i >= 0; i--) view.dispatch({ changes: changes[i] })
        view.focus()
      },
      removeImageNodes(src) {
        const view = viewRef.current
        if (!view) return
        const text = view.state.doc.toString()
        const re = new RegExp(SRC_IMAGE_RE.source, 'g')
        const ranges: Array<{ from: number; to: number }> = []
        let m: RegExpExecArray | null
        while ((m = re.exec(text))) {
          if (m[2] === src) ranges.push({ from: m.index, to: m.index + m[0].length })
        }
        if (!ranges.length) return
        for (let i = ranges.length - 1; i >= 0; i--) {
          view.dispatch({ changes: { from: ranges[i].from, to: ranges[i].to, insert: '' } })
        }
        view.focus()
      },
      getLinkUrl() {
        const view = viewRef.current
        if (!view) return null
        // 光标所在的 [text](url) / <url> / 裸 URL
        const pos = view.state.selection.main.head
        const line = view.state.doc.lineAt(pos)
        const off = pos - line.from
        const linkRe = /\[([^\]]*)\]\(([^)]+)\)/g
        let m: RegExpExecArray | null
        while ((m = linkRe.exec(line.text))) {
          if (off >= m.index && off <= m.index + m[0].length) return m[2].trim()
        }
        const angle = /<(https?:\/\/[^>]+)>/g
        while ((m = angle.exec(line.text))) {
          if (off >= m.index && off <= m.index + m[0].length) return m[1]
        }
        const url = /https?:\/\/[^\s)]+/.exec(line.text)
        if (url && off >= url.index && off <= url.index + url[0].length) return url[0]
        return null
      },
      insertLink(url) {
        const view = viewRef.current
        if (!view) return
        const sel = view.state.selection.main
        const label = escapeMarkdownLabel(view.state.doc.sliceString(sel.from, sel.to) || url)
        const insert = `[${label}](${markdownDestination(url)})`
        view.dispatch({ changes: { from: sel.from, to: sel.to, insert }, selection: { anchor: sel.from + insert.length } })
        view.focus()
      },
      insertImage(src, alt = '') {
        const view = viewRef.current
        if (!view) return
        const sel = view.state.selection.main
        const insert = `![${escapeMarkdownLabel(alt)}](${markdownDestination(src)})`
        view.dispatch({ changes: { from: sel.from, to: sel.to, insert }, selection: { anchor: sel.from + insert.length } })
        view.focus()
      },
      insertText(text) {
        const view = viewRef.current
        if (!view) return
        const sel = view.state.selection.main
        view.dispatch({
          changes: { from: sel.from, to: sel.to, insert: text },
          selection: { anchor: sel.from + text.length },
        })
        view.focus()
      },
      getMarkdown: () => {
        const text = viewRef.current?.state.doc.toString() ?? null
        if (text !== null) {
          // 内容已被父组件消费：记下最后上报值并撤掉待触发的去抖定时器
          lastReportedRef.current = text
          if (changeTimerRef.current) {
            clearTimeout(changeTimerRef.current)
            changeTimerRef.current = null
          }
        }
        return text
      },
      jumpToLine(line) {
        const view = viewRef.current
        if (!view) return
        const l = view.state.doc.line(Math.min(Math.max(1, line), view.state.doc.lines))
        view.dispatch({ selection: { anchor: l.from }, scrollIntoView: true })
        view.focus()
      },
      setSearch(opts, replacement) {
        const view = viewRef.current
        if (!view) return 0
        applyQuery(view, opts, replacement)
        // 用 CodeMirror 同一个 SearchQuery 计数，避免和导航/替换引擎口径不一致
        const query = getSearchQuery(view.state)
        if (!query.valid) return 0
        const cursor = query.getCursor(view.state)
        let count = 0
        while (!cursor.next().done) count += 1
        return count
      },
      findNext(backwards) {
        const view = viewRef.current
        if (!view) return
        ;(backwards ? findPrevious : findNext)(view)
        view.focus()
      },
      replaceCurrent(replacement) {
        const view = viewRef.current
        if (!view) return
        replaceWithQuery(view, replacement, false)
      },
      replaceAllMatches(replacement) {
        const view = viewRef.current
        if (!view) return
        replaceWithQuery(view, replacement, true)
      },
      jumpToHeading(index) {
        const view = viewRef.current
        if (!view) return
        const heading = parseHeadings(view.state.doc.toString())[index]
        if (!heading) return
        const line = view.state.doc.line(
          Math.min(heading.line, view.state.doc.lines),
        )
        view.dispatch({ selection: { anchor: line.from }, scrollIntoView: true })
        view.focus()
      },
    }),
    [],
  )

  // 同所见即所得：.source-editor 是圆角卡片外壳（overflow:hidden），.source-scroll 才滚动（滚动条被卡片圆角裁住）
  return (
    <div className="source-editor">
      <div ref={containerRef} className="source-scroll" />
    </div>
  )
}
