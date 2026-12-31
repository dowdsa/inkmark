import { useCallback, useEffect, useImperativeHandle, useRef } from 'react'
import type { Ref } from 'react'
import 'prosemirror-view/style/prosemirror.css'
import {
  Editor,
  commandsCtx,
  defaultValueCtx,
  editorViewCtx,
  editorViewOptionsCtx,
  parserCtx,
  rootCtx,
  serializerCtx,
} from '@milkdown/kit/core'
import { commonmark } from '@milkdown/kit/preset/commonmark'
import { gfm, remarkGFMPlugin } from '@milkdown/kit/preset/gfm'
// 菜单「段落 / 格式」用的命令（都是 commonmark / gfm 自带，不自己写 schema）
import {
  createCodeBlockCommand,
  insertHrCommand,
  toggleEmphasisCommand,
  toggleInlineCodeCommand,
  insertImageCommand,
  turnIntoTextCommand,
  toggleStrongCommand,
  wrapInBlockquoteCommand,
  wrapInBulletListCommand,
  wrapInOrderedListCommand,
  sinkListItemCommand,
  liftListItemCommand,
} from '@milkdown/kit/preset/commonmark'
import { insertTableCommand, toggleStrikethroughCommand } from '@milkdown/kit/preset/gfm'
import { redoCommand, undoCommand } from '@milkdown/kit/plugin/history'
import { selectAll as selectAllCommand, toggleMark } from '@milkdown/kit/prose/commands'
import {
  addRowBefore,
  addRowAfter,
  addColumnBefore,
  addColumnAfter,
  deleteRow,
  deleteColumn,
  deleteTable,
  isInTable,
  moveTableRow,
  moveTableColumn,
  selectedRect,
} from '@milkdown/kit/prose/tables'
import { NodeSelection, Plugin, PluginKey, TextSelection } from '@milkdown/kit/prose/state'
import type { EditorState } from '@milkdown/kit/prose/state'
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view'
import type { EditorView } from '@milkdown/kit/prose/view'
import type { Node as PMNode } from '@milkdown/kit/prose/model'
import { DOMSerializer } from '@milkdown/kit/prose/model'
import { $prose, $view } from '@milkdown/kit/utils'
import { history } from '@milkdown/kit/plugin/history'
import { upload, uploadConfig } from '@milkdown/kit/plugin/upload'
import {
  codeBlockComponent,
  codeBlockConfig,
} from '@milkdown/kit/component/code-block'
// 代码块内嵌的 CodeMirror 既不自带语言也不带高亮样式，两个都得显式给
import { indentUnit, syntaxHighlighting } from '@codemirror/language'
import { closeBrackets } from '@codemirror/autocomplete'
import { EditorView as CMView, lineNumbers } from '@codemirror/view'
import { languages } from '@codemirror/language-data'
import {
  Milkdown,
  MilkdownProvider,
  useEditor,
  useInstance,
} from '@milkdown/react'
import { convertFileSrc } from '@tauri-apps/api/core'
import { getSettings, subscribeSettings } from '../settings'
import { t } from '../i18n.ts'
import { findOffset, wordAt } from '../caret.ts'
import { resolveImagePath } from '../paths.ts'
import { taskCheckboxPlugin } from './taskCheckbox.ts'
import {
  assistRefreshKey,
  bubbleMenuPlugin,
  copyMarkdownPlugin,
  emojiAutocompletePlugin,
  slashMenuPlugin,
  syntaxHintsPlugin,
} from './assistPlugins.ts'
import { inkmarkHighlightStyle } from './highlightStyle.ts'
import { expandReplacement, findMatchesInText, type SearchOpts, type TextMatch } from '../search.ts'
import { findGrammarHints } from '../grammar.ts'

function setHeadingAtSelection(view: EditorView, level: number): void {
  const { state } = view
  const { $from } = state.selection
  const parent = $from.parent
  if (!parent.isTextblock) return
  const pos = $from.before($from.depth)
  if (level <= 0) {
    if (parent.type.name === 'paragraph') return
    view.dispatch(state.tr.setNodeMarkup(pos, state.schema.nodes.paragraph, null))
  } else {
    const type = state.schema.nodes.heading
    if (!type) return
    const lv = Math.max(1, Math.min(6, level))
    view.dispatch(
      state.tr.setNodeMarkup(pos, type, {
        ...(parent.type.name === 'heading' ? parent.attrs : {}),
        level: lv,
      }),
    )
  }
  view.focus()
}

function makeTaskListAtSelection(view: EditorView): void {
  const { state } = view
  const { $from } = state.selection
  const { list_item: listItem, bullet_list: bulletList, paragraph } = state.schema.nodes
  if (!listItem || !bulletList || !paragraph) return
  let depth = $from.depth
  while (depth > 0) {
    const node = $from.node(depth)
    if (node.type.name === 'list_item') {
      const pos = $from.before(depth)
      if (node.attrs.checked == null) {
        view.dispatch(state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, checked: false }))
      }
      view.focus()
      return
    }
    depth--
  }
  const parent = $from.parent
  if (parent.type.name !== 'paragraph') return
  const pos = $from.before($from.depth)
  const offset = $from.parentOffset
  const li = listItem.create({ checked: false }, parent)
  const list = bulletList.create(null, li)
  const tr = state.tr.replaceWith(pos, pos + parent.nodeSize, list)
  tr.setSelection(TextSelection.create(tr.doc, pos + 3 + offset))
  view.dispatch(tr)
  view.focus()
}

/** 序列化 Markdown 并统一后处理图片尺寸语法（`![alt](src =300x200)`） */
function serializeDocMarkdown(instance: Editor, doc: PMNode): string | Promise<string> {
  const serializer = instance.ctx.get(serializerCtx) as (d: PMNode) => string | Promise<string>
  const out = serializer(doc)
  if (typeof out === 'string') return postprocessImageSizeSyntax(out)
  return Promise.resolve(out).then(postprocessImageSizeSyntax)
}

function parseMarkdownSource(instance: Editor, src: string): PMNode {
  const parser = instance.ctx.get(parserCtx) as (s: string) => PMNode
  const text = getSettings().markdown.unicodePunctuation ? preprocessUnicodePunctuation(src) : src
  return parser(preprocessImageSizeSyntax(text))
}

/** 把 Markdown 文本偏移映射成 ProseMirror 文档位置：在偏移处插哨兵再解析，哨兵在解析结果里的位置即目标。
    解析失败或哨兵被语法吞掉时返回 null（调用方回退近似定位）。 */
function markdownOffsetToDocPos(instance: Editor, markdown: string, offset: number): number | null {
  const clamped = Math.max(0, Math.min(offset, markdown.length))
  const marker = `\u2063INKMARK_CARET_${Date.now()}_${Math.floor(Math.random() * 1e6)}\u2063`
  const marked = markdown.slice(0, clamped) + marker + markdown.slice(clamped)
  try {
    const parsed = parseMarkdownSource(instance, marked)
    let pos: number | null = null
    parsed.descendants((node, p) => {
      if (pos !== null) return false
      if (!node.isText) return true
      const i = node.text?.indexOf(marker) ?? -1
      if (i >= 0) pos = p + i
      return true
    })
    return pos
  } catch {
    return null
  }
}

/** Markdown 第 line 行（1 基）的行首字符偏移 */
function markdownLineStart(markdown: string, line: number): number {
  const target = Math.max(1, Math.floor(line))
  let cur = 1
  let idx = 0
  while (cur < target) {
    const nl = markdown.indexOf('\n', idx)
    if (nl < 0) return markdown.length
    idx = nl + 1
    cur += 1
  }
  return idx
}

/** 图片节点 → 等价的 HTML <img> 标签字符串 */
function htmlImageMarkup(node: PMNode): string {
  const esc = (v: unknown) =>
    String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
  const src = esc(node.attrs.src)
  const alt = esc(node.attrs.alt)
  const title = node.attrs.title ? ` title="${esc(node.attrs.title)}"` : ''
  const w = node.attrs.width ? ` width="${esc(node.attrs.width)}"` : ''
  const h = node.attrs.height ? ` height="${esc(node.attrs.height)}"` : ''
  return `<img src="${src}" alt="${alt}"${title}${w}${h} />`
}

/** HTML <img> 字符串 → 图片节点 attrs；不是恰好单个 img 元素（无其它元素/非空文本/注释）返回 null */
function parseHtmlImage(html: string): Record<string, unknown> | null {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const img = doc.body.firstElementChild
  if (!img || img.tagName !== 'IMG' || doc.body.children.length !== 1) return null
  if (doc.body.textContent?.trim()) return null
  // 只允许这一个元素节点：排除同级注释/处理指令等
  for (const node of doc.body.childNodes) {
    if (node === img) continue
    if (node.nodeType === Node.TEXT_NODE && !(node.textContent ?? '').trim()) continue
    return null
  }
  if (!img.getAttribute('src')) return null
  return {
    src: img.getAttribute('src') ?? '',
    alt: img.getAttribute('alt') ?? '',
    title: img.getAttribute('title') ?? '',
    width: parseImageDimension(img.getAttribute('width')),
    height: parseImageDimension(img.getAttribute('height')),
  }
}

/** 当前选区/光标关联到的图片节点（含 HTML 图片转换用） */
function selectedImageNode(view: EditorView): { pos: number; node: PMNode } | null {
  const sel = view.state.selection
  if (sel instanceof NodeSelection && sel.node.type.name === 'image') {
    return { pos: sel.from, node: sel.node }
  }
  const { $from, from, to } = sel
  const after = $from.nodeAfter
  if (after?.type.name === 'image') return { pos: $from.pos, node: after }
  const before = $from.nodeBefore
  if (before?.type.name === 'image') return { pos: $from.pos - before.nodeSize, node: before }
  for (let d = $from.depth; d > 0; d--) {
    const n = $from.node(d)
    if (n.type.name === 'image') return { pos: $from.before(d), node: n }
  }
  if (from !== to) {
    let hit: { pos: number; node: PMNode } | null = null
    view.state.doc.nodesBetween(from, to, (node, pos) => {
      if (!hit && node.type.name === 'image') hit = { pos, node } as { pos: number; node: PMNode }
      return !hit
    })
    if (hit) return hit
  }
  return null
}

function findCodeBlock(view: EditorView): { pos: number; node: PMNode } | null {
  const { state } = view
  const { $from } = state.selection
  let depth = $from.depth
  while (depth > 0) {
    const node = $from.node(depth)
    if (node.type.name === 'code_block') return { pos: $from.before(depth), node }
    depth--
  }
  const active = document.activeElement
  if (active) {
    let found: { pos: number; node: PMNode } | null = null
    state.doc.descendants((node, pos) => {
      if (found) return false
      if (node.type.name !== 'code_block') return true
      const dom = view.nodeDOM(pos)
      if (dom instanceof Node && dom.contains(active)) found = { pos, node }
      return !found
    })
    return found
  }
  return null
}

/** 复制纯文本到系统剪贴板；Clipboard API 不可用（或测试环境未实现）时退回 execCommand */
function copyText(text: string): void {
  const fallback = () => {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    try {
      document.execCommand('copy')
    } catch {
      /* 无权限时忽略 */
    }
    ta.remove()
  }
  if (navigator.clipboard?.writeText) {
    void navigator.clipboard.writeText(text).catch(fallback)
  } else {
    fallback()
  }
}

/** 在当前顶层块之后插一个块级节点（当前块是空段落时直接替换它），返回新块起点 */
function insertBlockAfterTop(view: EditorView, node: PMNode): { tr: EditorState['tr']; pos: number } | null {
  const state = view.state
  const {$from} = state.selection
  const topPos = $from.depth >= 1 ? $from.before(1) : null
  const topNode = topPos != null ? state.doc.nodeAt(topPos) : null
  const paragraph = state.schema.nodes.paragraph
  if (topNode && paragraph && topNode.type.name === 'paragraph' && topNode.textContent === '' && state.selection.empty) {
    return { tr: state.tr.replaceWith(topPos!, topPos! + topNode.nodeSize, node), pos: topPos! }
  }
  const at = topPos != null && topNode ? topPos + topNode.nodeSize : state.doc.content.size
  return { tr: state.tr.insert(at, node), pos: at }
}

function insertMathBlock(view: EditorView): void {
  const state = view.state
  const type = state.schema.nodes.math_block
  if (!type) return
  const node = type.create({ value: 'E=mc^2' })
  const placed = insertBlockAfterTop(view, node)
  if (!placed) return
  const after = placed.pos + node.nodeSize
  placed.tr.setSelection(TextSelection.near(placed.tr.doc.resolve(after)))
  view.dispatch(placed.tr.scrollIntoView())
  view.focus()
}

function insertFrontMatter(view: EditorView): void {
  const state = view.state
  const type = state.schema.nodes.meta_block
  if (!type) return
  if (state.doc.firstChild?.type.name === 'meta_block') return
  const node = type.create({ value: 'title: ' })
  const tr = state.tr.insert(0, node)
  // 选中该块：可见可点，双击可进入编辑输入框（见 metaBlockView）
  tr.setSelection(NodeSelection.create(tr.doc, 0))
  view.dispatch(tr)
  view.focus()
}

function deleteCurrentBlock(view: EditorView): void {
  const state = view.state
  const { selection } = state
  let pos = -1
  let node: PMNode | null = null
  if (selection instanceof NodeSelection && selection.node.type.name !== 'image') {
    // 顶层原子块（公式块/分割线/TOC/front matter）点选后是 NodeSelection，$from 在文档根层（depth 0）
    pos = selection.from
    node = selection.node
  } else {
    const { $from } = selection
    if ($from.depth < 1) return
    pos = $from.before(1)
    node = $from.node(1)
  }
  const paragraph = state.schema.nodes.paragraph
  let tr = state.tr
  if (state.doc.childCount <= 1) {
    if (!paragraph) return
    tr = tr.replaceWith(pos, pos + node.nodeSize, paragraph.create())
    tr.setSelection(TextSelection.create(tr.doc, pos + 1))
  } else {
    tr = tr.delete(pos, pos + node.nodeSize)
    tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(pos, tr.doc.content.size))))
  }
  view.dispatch(tr)
  view.focus()
}

function autoIndentCode(view: EditorView): void {
  const state = view.state
  // 优先用 findCodeBlock：焦点在 CodeMirror 代码块里时 PM 选区可能还停在别处
  const hit = findCodeBlock(view)
  if (!hit) return
  const { pos, node } = hit
  const lines = node.textContent.split('\n')
  const nonEmpty = lines.filter((l) => l.trim().length > 0)
  if (!nonEmpty.length) return
  const indentOf = (l: string) => l.match(/^[ \t]*/)?.[0].length ?? 0
  const common = Math.min(...nonEmpty.map(indentOf))
  const out = lines.map((l) => (l.trim() ? l.slice(common) : l)).join('\n')
  if (out === node.textContent) return
  // 保持光标位置：不整体 replaceWith（StepMap 会把替换起点后的光标全映射到末尾），按块内偏移保留并回移 common 列
  const { $from, empty } = state.selection
  const offsetInBlock = pos + 1 <= $from.pos && $from.pos <= pos + node.nodeSize - 1 ? $from.pos - (pos + 1) : null
  const type = node.type
  const replacement = type.create(node.attrs, state.schema.text(out))
  let tr = state.tr.replaceWith(pos, pos + node.nodeSize, replacement)
  if (offsetInBlock != null && empty) {
    const col = offsetInBlock - (node.textContent.lastIndexOf('\n', Math.max(0, offsetInBlock - 1)) + 1)
    const shifted = offsetInBlock - Math.min(common, Math.max(0, col))
    tr = tr.setSelection(TextSelection.create(tr.doc, Math.min(pos + 1 + shifted, pos + 1 + out.length)))
  }
  view.dispatch(tr.scrollIntoView())
  view.focus()
}

function activeLinkUrl(view: EditorView): string | null {
  const { state } = view
  const { from, to, empty } = state.selection
  if (empty) {
    const mark = state.schema.marks.link?.isInSet(state.doc.resolve(from).marks())
    return mark ? String(mark.attrs.href ?? '') : null
  }
  let href: string | null = null
  state.doc.nodesBetween(from, to, (node) => {
    if (href) return false
    if (node.isText) {
      const link = node.marks.find((m) => m.type.name === 'link')
      if (link) href = String(link.attrs.href ?? '')
    }
    return true
  })
  return href
}

/** 插入内容目录块 [TOC]（PM 节点 toc，实时渲染标题列表；序列化回未转义的 [TOC]） */
function insertToc(view: EditorView): void {
  const state = view.state
  const tocType = state.schema.nodes.toc
  const paragraph = state.schema.nodes.paragraph
  if (!tocType || !paragraph) return
  const toc = tocType.create()
  const placed = insertBlockAfterTop(view, toc)
  if (!placed) return
  let { tr, pos } = placed
  const afterToc = pos + toc.nodeSize
  if (tr.doc.nodeAt(afterToc)?.type.name !== 'paragraph') {
    tr = tr.insert(afterToc, paragraph.create())
  }
  tr = tr.setSelection(TextSelection.create(tr.doc, afterToc + 1))
  view.dispatch(tr.scrollIntoView())
  view.focus()
}

/** 插入引用链接 [文字][refN] 并在文末补上对应的引用定义块 [refN]: URL */
function insertLinkReference(view: EditorView): void {
  const state = view.state
  const refMark = state.schema.marks.link_reference
  const defType = state.schema.nodes.link_definition
  if (!refMark || !defType) return
  const used = new Set<string>()
  state.doc.descendants((node) => {
    if (node.type.name === 'link_definition') used.add(String(node.attrs.label ?? '').toLowerCase())
    return true
  })
  let n = 1
  while (used.has(`ref${n}`)) n++
  const label = `ref${n}`
  const { from, to, empty } = state.selection
  const text = empty ? '链接文字' : state.doc.textBetween(from, to, ' ')
  let tr = state.tr
  let caret: number
  if (empty) {
    const raw = `[${text}][${label}]`
    tr = tr.insertText(raw, from, to)
    tr = tr.addMark(from + 1, from + 1 + text.length, refMark.create({ label }))
    caret = from + raw.length
  } else {
    tr = tr.addMark(from, to, refMark.create({ label }))
    caret = to
  }
  const defPos = tr.doc.content.size
  tr = tr.insert(defPos, defType.create({ label, url: '' }))
  tr = tr.setSelection(TextSelection.create(tr.doc, caret))
  view.dispatch(tr.scrollIntoView())
  view.focus()
}

/**
 * 警告框 `> [!NOTE]` 等：选区/当前段落内容进引用块正文，未选中的文字保留在引用块外。
 * 光标落在正文段落末尾（不是块尾——ProseMirror 的位置 +1 会跑到 blockquote 层级）。
 */
function insertAlertBlock(view: EditorView, kind: string): void {
  const state = view.state
  const { blockquote: quoteType, paragraph } = state.schema.nodes
  if (!quoteType || !paragraph) return
  const { $from, from, to, empty } = state.selection
  const topPos = $from.depth >= 1 ? $from.before(1) : null
  const topNode = topPos != null ? state.doc.nodeAt(topPos) : null
  const marker = paragraph.create(null, state.schema.text(`[!${kind}]`))
  let tr = state.tr
  let body: PMNode
  let beforeNode: PMNode | null = null
  let afterNode: PMNode | null = null
  let quoteStart: number

  if (topNode?.type.name === 'paragraph' && topPos != null) {
    const start = topPos + 1
    const selStart = Math.min(topNode.content.size, Math.max(0, from - start))
    const selEnd = Math.min(topNode.content.size, Math.max(0, to - start))
    const whole = empty || (selStart <= 0 && selEnd >= topNode.content.size)
    if (whole) {
      body = paragraph.create(null, topNode.content.size ? topNode.content : null)
    } else {
      // 部分选中：只把选中片段（带原始 mark）搬进引用框，前后片段留在原段落
      const beforeFrag = topNode.content.cut(0, selStart)
      const afterFrag = topNode.content.cut(selEnd, topNode.content.size)
      const selectedFrag = topNode.content.cut(selStart, selEnd)
      body = paragraph.create(null, selectedFrag.size ? selectedFrag : null)
      beforeNode = beforeFrag.size ? paragraph.create(null, beforeFrag) : null
      afterNode = afterFrag.size ? paragraph.create(null, afterFrag) : null
    }
    const quote = quoteType.create(null, [marker, body])
    const parts: PMNode[] = [
      ...(beforeNode ? [beforeNode] : []),
      quote,
      ...(afterNode ? [afterNode] : []),
    ]
    tr = tr.replaceWith(topPos, topPos + topNode.nodeSize, parts)
    quoteStart = topPos + (beforeNode ? beforeNode.nodeSize : 0)
  } else {
    body = paragraph.create(null, null)
    const quote = quoteType.create(null, [marker, body])
    const at = topPos != null && topNode ? topPos + topNode.nodeSize : state.doc.content.size
    tr = tr.insert(at, quote)
    quoteStart = at
  }
  // quote 内：+1 进引用块，+1 进 marker 段，marker.nodeSize 到正文段，+1 进正文文字（body.content.size = 正文内容长度）
  const bodyEnd = quoteStart + 2 + marker.nodeSize + body.content.size
  tr = tr.setSelection(TextSelection.create(tr.doc, bodyEnd))
  view.dispatch(tr.scrollIntoView())
  view.focus()
}

/** 插入脚注引用 [^n] 并在文末补定义 [^n]: 占位文字；选中占位文字，直接打字即替换 */
function insertFootnoteRef(view: EditorView): void {
  const state = view.state
  const refType = state.schema.nodes.footnote_reference
  const defType = state.schema.nodes.footnote_definition
  const paragraph = state.schema.nodes.paragraph
  if (!refType || !defType || !paragraph) return
  let next = 1
  const used = new Set<string>()
  state.doc.descendants((node) => {
    if (node.type.name === 'footnote_reference' || node.type.name === 'footnote_definition') {
      const label = String(node.attrs.label ?? '')
      if (label) used.add(label)
      const num = Number(label)
      if (Number.isInteger(num) && num >= next) next = num + 1
    }
    return true
  })
  while (used.has(String(next))) next++
  const label = String(next)
  const placeholder = '脚注内容'
  const ref = refType.create({ label })
  const def = defType.create({ label }, [paragraph.create(null, state.schema.text(placeholder))])
  const { from } = state.selection
  let tr = state.tr.insert(from, ref)
  const defPos = tr.doc.content.size
  tr = tr.insert(defPos, def)
  // 选中占位文字：用户直接打字即替换「脚注内容」，不会插到文字中间
  tr = tr.setSelection(TextSelection.create(tr.doc, defPos + 2, defPos + 2 + placeholder.length))
  view.dispatch(tr.scrollIntoView())
  view.focus()
}
import {
  highlightInputRule,
  highlightSchema,
  mermaidPlugin,
  mathBlockSchema,
  mathBlockView,
  metaBlockSchema,
  metaBlockView,
  mathInlineSchema,
  mathInlineView,
  parseImageDimension,
  remarkSyntax,
  sizedImageSchema,
  editInlineMathAt,
  subscriptInputRule,
  subscriptSchema,
  superscriptInputRule,
  superscriptSchema,
  type SyntaxSwitches,
} from './syntaxExtensions.ts'
import {
  linkReferenceSchema,
  linkReferenceView,
  linkDefinitionSchema,
  linkDefinitionView,
  tocSchema,
  tocView,
  underlineSchema,
  footnoteReferenceView,
  footnoteDefinitionView,
} from './structureSchemas.ts'
import { postprocessImageSizeSyntax, preprocessImageSizeSyntax, preprocessUnicodePunctuation } from './syntaxRemark.ts'
import { autoPairAction } from './autoPair.ts'

// ── 查找：装饰器高亮 + 定位/替换 ──────────────────────────────────────────
// 匹配在**文本块内**做（跨段落不匹配，和 Typora 的手感一致），位置换成 doc 位置。
// 用 Typora 自己的 class 名（.md-search-hit / .md-search-select），高亮样式白拿它的 CSS。

export interface Match {
  from: number
  to: number
  /** 正则模式下的原始匹配文本与捕获组（供替换串 `$&`/`$1` 展开） */
  raw?: string
  groups?: (string | undefined)[]
}

/** 把纯文本匹配转成文档位置匹配（保留正则捕获组信息） */
function toDocMatch(m: TextMatch, map: number[], regexp: boolean): Match {
  const match: Match = { from: map[m.start], to: map[m.end - 1] + 1 }
  if (regexp) {
    match.raw = m.raw
    match.groups = m.groups
  }
  return match
}

interface SearchState {
  opts: SearchOpts | null
  current: number
  matches: Match[]
  decos: DecorationSet
}

interface SearchMeta {
  opts?: SearchOpts
  current?: number
  /** 查询/选项变化时可直接带上已算好的匹配，避免 apply 里再扫一遍 */
  matches?: Match[]
}

const searchKey = new PluginKey<SearchState>('inkmarkSearch')

function buildDecos(doc: PMNode, matches: Match[], current: number): DecorationSet {
  if (!matches.length) return DecorationSet.empty
  const decos = matches.map((m, i) =>
    Decoration.inline(m.from, m.to, {
      class: i === current ? 'md-search-hit md-search-select' : 'md-search-hit',
    }),
  )
  return DecorationSet.create(doc, decos)
}

function makeSearchState(
  doc: PMNode,
  opts: SearchOpts,
  current = 0,
  knownMatches?: Match[],
): SearchState {
  const matches = knownMatches ?? (opts.query ? findInDoc(doc, opts) : [])
  const cur = matches.length ? Math.min(Math.max(current, 0), matches.length - 1) : -1
  return { opts, current: cur, matches, decos: buildDecos(doc, matches, cur) }
}

/** 把一个文本块摊平成纯文本 + 每个字符对应的 doc 位置 */
function blockText(node: PMNode, pos: number): { text: string; map: number[] } {
  let text = ''
  const map: number[] = []
  node.forEach((child, offset) => {
    const childPos = pos + 1 + offset
    if (child.isText && child.text) {
      for (let i = 0; i < child.text.length; i++) {
        text += child.text[i]
        map.push(childPos + i)
      }
    } else {
      // 行内原子（图片等）占一个字符位，免得后面的匹配位置整体偏掉
      text += '\uFFFC'
      map.push(childPos)
    }
  })
  return { text, map }
}

function findInDoc(doc: PMNode, opts: SearchOpts): Match[] {
  const out: Match[] = []
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    const { text, map } = blockText(node, pos)
    for (const m of findMatchesInText(text, opts)) {
      out.push(toDocMatch(m, map, opts.regex))
    }
    return false
  })
  return out
}

function searchState(state: EditorState): SearchState {
  return (
    searchKey.getState(state) ?? {
      opts: null,
      current: 0,
      matches: [],
      decos: DecorationSet.empty,
    }
  )
}

/** 把查找条件写进插件状态（触发重算高亮），返回匹配数 */
function applySearch(view: EditorView, opts: SearchOpts): number {
  const matches = opts.query ? findInDoc(view.state.doc, opts) : []
  view.dispatch(
    view.state.tr.setMeta(searchKey, {
      opts,
      current: matches.length ? 0 : -1,
      matches,
    } as SearchMeta),
  )
  return matches.length
}

/** 文档变化时增量更新匹配：只重扫被改到的文本块，其他块的位置跟着 mapping 平移，
    避免查找面板开着时每键都全量扫整篇文档 */
function updateSearchOnDocChange(
  prev: SearchState,
  tr: import('@milkdown/kit/prose/state').Transaction,
  newDoc: PMNode,
): SearchState {
  const opts = prev.opts
  if (!opts?.query) return prev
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
  const size = newDoc.content.size
  const affected: Array<[number, number]> = []
  const seenBlocks = new Set<number>()
  for (const [rawFrom, rawTo] of ranges) {
    const from = Math.max(0, Math.min(rawFrom, size))
    const to = Math.max(0, Math.min(Math.max(rawTo, rawFrom), size))
    newDoc.nodesBetween(Math.max(0, from - 1), Math.min(size, to + 1), (node, pos) => {
      if (node.isTextblock) {
        if (!seenBlocks.has(pos)) {
          seenBlocks.add(pos)
          affected.push([pos, pos + node.nodeSize])
        }
        return false
      }
      return true
    })
  }
  const kept: Match[] = []
  for (const m of prev.matches) {
    const a = tr.mapping.mapResult(m.from, 1)
    const b = tr.mapping.mapResult(m.to, -1)
    if (a.deleted || b.deleted || a.pos >= b.pos) continue
    if (affected.some(([f, t]) => a.pos < t && b.pos > f)) continue
    const keptMatch: Match = { from: a.pos, to: b.pos }
    if (opts.regex) {
      keptMatch.raw = m.raw
      keptMatch.groups = m.groups
    }
    kept.push(keptMatch)
  }
  for (const [f, t] of affected) {
    newDoc.nodesBetween(f, t, (node, pos) => {
      if (!node.isTextblock) return true
      const { text, map } = blockText(node, pos)
      for (const m of findMatchesInText(text, opts)) {
        kept.push(toDocMatch(m, map, opts.regex))
      }
      return false
    })
  }
  kept.sort((x, y) => x.from - y.from || x.to - y.to)
  const matches = kept.filter(
    (m, i) => i === 0 || m.from !== kept[i - 1].from || m.to !== kept[i - 1].to,
  )
  const cur = matches.length
    ? Math.min(Math.max(prev.current, 0), matches.length - 1)
    : -1
  return { opts, current: cur, matches, decos: buildDecos(newDoc, matches, cur) }
}

const searchPlugin = $prose(
  () =>
    new Plugin<SearchState>({
      key: searchKey,
      state: {
        init: () => ({
          opts: null,
          current: 0,
          matches: [],
          decos: DecorationSet.empty,
        }),
        apply: (tr, prev, _old, newState) => {
          const meta = tr.getMeta(searchKey) as SearchMeta | undefined
          if (meta) {
            if (meta.opts) {
              return makeSearchState(newState.doc, meta.opts, meta.current ?? 0, meta.matches)
            }
            if (meta.current != null) {
              const cur = prev.matches.length
                ? Math.min(Math.max(meta.current, 0), prev.matches.length - 1)
                : -1
              return {
                ...prev,
                current: cur,
                decos: buildDecos(newState.doc, prev.matches, cur),
              }
            }
          }
          if (tr.docChanged) return updateSearchOnDocChange(prev, tr, newState.doc)
          return prev
        },
      },
      props: {
        decorations(state) {
          return searchState(state).decos
        },
      },
    }),
)

const focusKey = new PluginKey('inkmarkFocus')

/** 当前块打上 md-focus / md-focus-container（标题 H1~H6 角标依赖它，所以一直要）；
    md-end-block 只有专注模式开着才给所有顶层块打（.on-focus-mode 的压暗规则要用）。
    关键性能约束：专注模式关着时只能给 1 个块挂 node decoration ——
    给每个顶层块都挂会让 ProseMirror 每键重建整棵 ViewDesc（746KB 文档实测 3.4s/键的元凶）。 */
const focusPlugin = (focusOn: { current: boolean }) =>
  $prose(
    () =>
      new Plugin({
        key: focusKey,
        props: {
          decorations(state) {
            const $from = state.selection.$from
            if ($from.depth < 1) return null
            const blockPos = $from.before(1)
            if (!focusOn.current) {
              const node = state.doc.nodeAt(blockPos)
              if (!node) return null
              return DecorationSet.create(state.doc, [
                Decoration.node(blockPos, blockPos + node.nodeSize, {
                  class: 'md-focus md-focus-container',
                }),
              ])
            }
            const decos: Decoration[] = []
            state.doc.forEach((node, offset) => {
              const cls =
                offset === blockPos
                  ? 'md-end-block md-focus md-focus-container'
                  : 'md-end-block'
              decos.push(Decoration.node(offset, offset + node.nodeSize, { class: cls }))
            })
            return decos.length ? DecorationSet.create(state.doc, decos) : null
          },
        },
      }),
  )

/** 文档变化通知（O(1)）：只看 doc 引用是否变了，不做序列化。
    真正的全量序列化由 React 层去抖后按需做（原来的 listenerCtx.markdownUpdated 每键都全量序列化，
    是大文档卡顿的主因）。等不了去抖的路径由 App 的 freshMarkdown() 立即序列化兜底。
    注意必须用 view.update + doc 引用比较（和 Milkdown 原 listener 同一机制）：
    用 appendTransaction 会多抓到挂载期的初始化事务（同步 heading id 之类），把刚打开的文档误报成脏。
    顺带上报选区文本（状态栏「选中部分」字数统计用）。 */
const changeNotifyPlugin = (
  notify: { current: () => void },
  onSel: { current: ((text: string) => void) | undefined },
  onUserInput?: { current: () => void },
) =>
  $prose(
    () =>
      new Plugin({
        key: new PluginKey('inkmarkChangeNotify'),
        view: (view) => {
          const syncLarge = (v: EditorView) => {
            v.dom.classList.toggle('inkmark-large-doc', v.state.doc.content.size > 120000)
          }
          syncLarge(view)
          // 真实用户输入信号（beforeinput/组合输入）：用来区分「挂载期规范化」和「用户已开始打字」，
          // 避免 onReady 晚到时把用户刚输入的内容当成初始基线（见 App handleEditorReady 的 pristine）
          const markUserInput = () => onUserInput?.current()
          view.dom.addEventListener('beforeinput', markUserInput, true)
          view.dom.addEventListener('compositionstart', markUserInput, true)
          return {
            update(view, prev) {
              if (prev.doc !== view.state.doc) {
                syncLarge(view)
                notify.current()
              }
              if (!prev.selection.eq(view.state.selection)) {
                const { from, to, empty } = view.state.selection
                onSel.current?.(empty ? '' : view.state.doc.textBetween(from, to, '\n'))
              }
            },
            destroy() {
              view.dom.removeEventListener('beforeinput', markUserInput, true)
              view.dom.removeEventListener('compositionstart', markUserInput, true)
            },
          }
        },
      }),
  )

/** 新建代码块没有语言时：偏好设置 → 编辑器 → 默认语言 / 沿用上次使用的语言 */
function applyCodeLang(view: EditorView): void {
  const e = getSettings().editor
  const { $from } = view.state.selection
  const node = $from.parent
  if (node.type.name !== 'code_block' || node.attrs.language) return
  let lang = e.defaultCodeLang.trim()
  if (e.rememberCodeLang) {
    let last = ''
    view.state.doc.descendants((n) => {
      if (n.type.name === 'code_block' && n.attrs.language) last = String(n.attrs.language)
      return true
    })
    if (last) lang = last
  }
  if (!lang) return
  const pos = $from.before($from.depth)
  try {
    view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, language: lang }))
  } catch {
    /* 节点结构不允许时忽略 */
  }
}

/** 智能标点 + 用 Markdown 符号包裹选中文字（偏好设置 → 编辑器；每次输入时现读设置） */
const inputAssistPlugin = $prose(
  () =>
    new Plugin({
      key: new PluginKey('inkmarkInputAssist'),
      props: {
        handleTextInput(view, from, to, text) {
          const es = getSettings().editor
          const state = view.state
          const $from = state.doc.resolve(from)
          const inCode =
            $from.parent.type.name === 'code_block' ||
            $from.marks().some((m) => m.type.name === 'inlineCode')
          // 代码块/行内代码里不触发任何输入辅助（包括用符号包裹选区、智能标点）
          if (inCode) return false
          // 所见即所得括号/引号自动配对（偏好设置 → 编辑器 → 自动补全括号和引号）。
          // 引号交给智能引号逻辑处理（输入转换会变弯引号、渲染模式保持 ASCII 不配对）；
          // IME 组合输入期间不介入，避免打断组合。
          const isQuote = text === '"' || text === "'"
          const skipQuotePair = isQuote && (es.smartQuotes || es.smartPunctuationMode === 'render')
          if (es.autoPairBrackets && from === to && !view.composing && !skipQuotePair) {
            const nextChar = from < state.doc.content.size ? state.doc.textBetween(from, Math.min(from + 1, state.doc.content.size)) : ''
            const action = autoPairAction(text, nextChar)
            if (action) {
              if (action.insert) {
                const tr = state.tr.insertText(action.insert, from, to)
                view.dispatch(tr.setSelection(TextSelection.create(tr.doc, from + action.cursorOffset)))
              } else {
                view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, from + action.cursorOffset)))
              }
              return true
            }
          }
          // 用 Markdown 符号包裹选中文字：* ` ~ = $（有选区时输入）
          if (es.autoPairMarkdown && from !== to && '*`~=$'.includes(text)) {
            const schema = state.schema
            const picked = state.doc.textBetween(from, to)
            if (text === '$' && schema.nodes.math_inline) {
              if (!getSettings().markdown.inlineMath) return false
              view.dispatch(
                state.tr.replaceWith(from, to, schema.nodes.math_inline.create(null, schema.text(picked))),
              )
              return true
            }
            const markBySymbol: Record<string, string | undefined> = {
              '*': 'emphasis',
              '`': 'inlineCode',
              '~': 'strike_through',
              '=': 'mark',
            }
            const markName = markBySymbol[text]
            if (!markName) return false
            const markType = schema.marks[markName]
            if (!markType) return false
            const has = state.doc.rangeHasMark(from, to, markType)
            view.dispatch(
              has ? state.tr.removeMark(from, to, markType) : state.tr.addMark(from, to, markType.create()),
            )
            return true
          }
          if (from !== to) return false
          // 自动把网址转换为链接：网址后敲空格时给前面的 URL 加上 link mark（偏好设置 → Markdown）
          if (text === ' ' && getSettings().markdown.autoLink) {
            const linkMark = state.schema.marks.link
            const blockStart = $from.start()
            const before = state.doc.textBetween(blockStart, from, '\n')
            const lineStart = before.lastIndexOf('\n') + 1
            const line = before.slice(lineStart)
            const m = /(https?:\/\/[^\s<>"'`]+|www\.[^\s<>"'`]+)$/.exec(line)
            if (linkMark && m) {
              let raw = m[0]
              while (/[.,;:!?，。；：！？]$/.test(raw)) raw = raw.slice(0, -1)
              if (raw && !$from.marks().some((mk) => mk.type === linkMark)) {
                const uStart = blockStart + lineStart + m.index
                const uEnd = uStart + raw.length
                if (!state.doc.rangeHasMark(uStart, uEnd, linkMark)) {
                  const href = /^www\./i.test(raw) ? `http://${raw}` : raw
                  view.dispatch(
                    state.tr
                      .insertText(text, from)
                      .addMark(uStart, uEnd, linkMark.create({ href })),
                  )
                  return true
                }
              }
            }
          }
          // 智能标点只按所选模式生效：渲染时转换模式不能让输入时转换也跟着改文档内容
          if (es.smartPunctuationMode === 'render') return false
          // 智能破折号：-- → –，--- → —（只看当前文本块内，不能跨块取前一个块的字）
          if (es.smartDashes && text === '-') {
            const blockStart = $from.start()
            const before2 = from - blockStart >= 2 ? state.doc.textBetween(from - 2, from) : ''
            const before1 = from - blockStart >= 1 ? state.doc.textBetween(from - 1, from) : ''
            if (before2 === '--') {
              view.dispatch(state.tr.delete(from - 2, from).insertText('—', from - 2))
              return true
            }
            if (before1 === '–') {
              view.dispatch(state.tr.delete(from - 1, from).insertText('—', from - 1))
              return true
            }
            if (before1 === '-') {
              view.dispatch(state.tr.delete(from - 1, from).insertText('–', from - 1))
              return true
            }
          }
          // 智能引号：按前后文把直引号换成弯引号（同样只看当前文本块内）
          if (es.smartQuotes && (text === '"' || text === "'")) {
            const blockStart = $from.start()
            const prev = from - blockStart >= 1 ? state.doc.textBetween(from - 1, from) : ''
            const opening = prev === '' || /[\s([{"'“‘\-—]/.test(prev)
            const out = text === '"' ? (opening ? '“' : '”') : opening ? '‘' : '’'
            view.dispatch(state.tr.insertText(out, from, to))
            return true
          }
          return false
        },
      },
    }),
)

/**
 * 增量装饰插件工厂（遵守项目坑 2：不要在 props.decorations 里每键全量重建 DecorationSet）。
 * - 初始/开关变化（assistRefreshKey meta 事务）：全量扫描一次；
 * - 文档变化：先 `DecorationSet.map` 平移旧装饰，再只把受影响区间清掉重扫；
 * - 超过 8 步的事务（replaceAll/undo）直接全量重扫。
 * `scanRange` 返回受影响区间里需要扫描的 [from, to]（默认用变更区间的外层顶层块边界）；
 * `collect(doc, ranges, out)` 把范围内的装饰塞进 out（ranges 为 null 表示全量扫描）。
 */
function incrementalDecoPlugin(
  keyName: string,
  isEnabled: () => boolean,
  collect: (doc: PMNode, ranges: Array<[number, number]> | null, out: Decoration[]) => void,
): ReturnType<typeof $prose> {
  const key = new PluginKey<DecorationSet>(keyName)
  const scanAll = (doc: PMNode): DecorationSet => {
    const decos: Decoration[] = []
    collect(doc, null, decos)
    return decos.length ? DecorationSet.create(doc, decos) : DecorationSet.empty
  }
  const expandRanges = (doc: PMNode, tr: EditorState['tr']): Array<[number, number]> => {
    const ranges: Array<[number, number]> = []
    const maps = tr.mapping.maps
    for (let i = 0; i < maps.length; i++) {
      maps[i].forEach((_oldFrom, _oldTo, newFrom, newTo) => {
        let from = newFrom
        let to = Math.max(newFrom, newTo)
        for (let j = i + 1; j < maps.length; j++) {
          from = maps[j].map(from, -1)
          to = maps[j].map(to, 1)
        }
        const size = doc.content.size
        from = Math.max(0, Math.min(from, size))
        to = Math.max(from, Math.min(to, size))
        // 扩展到外层块边界：块级节点的文本/属性改了要能重新评估整块
        const $a = doc.resolve(from)
        const $b = doc.resolve(to)
        const depthA = Math.max(0, $a.depth - 1)
        const depthB = Math.max(0, $b.depth - 1)
        const bFrom = depthA > 0 ? $a.before(depthA) : 0
        const bTo = depthB > 0 ? $b.after(depthB) : doc.content.size
        ranges.push([bFrom, bTo])
      })
    }
    // 合并重叠区间
    ranges.sort((x, y) => x[0] - y[0])
    const merged: Array<[number, number]> = []
    for (const r of ranges) {
      const last = merged[merged.length - 1]
      if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1])
      else merged.push([r[0], r[1]])
    }
    return merged
  }
  return $prose(
    () =>
      new Plugin({
        key,
        state: {
          init: (_, { doc }) => (isEnabled() ? scanAll(doc) : DecorationSet.empty),
          apply(tr, set, _oldState, newState) {
            const refresh = Boolean(tr.getMeta(assistRefreshKey))
            const enabled = isEnabled()
            if (refresh) return enabled ? scanAll(newState.doc) : DecorationSet.empty
            if (!tr.docChanged) return set
            if (!enabled) return DecorationSet.empty
            if (tr.mapping.maps.length > 8) return scanAll(newState.doc)
            const ranges = expandRanges(newState.doc, tr)
            let next = set.map(tr.mapping, tr.doc)
            const toRemove: Decoration[] = []
            for (const [from, to] of ranges) toRemove.push(...next.find(from, to))
            if (toRemove.length) next = next.remove(toRemove)
            const added: Decoration[] = []
            collect(newState.doc, ranges, added)
            if (added.length) next = next.add(newState.doc, added)
            return next
          },
        },
        props: {
          decorations(state) {
            return key.getState(state) ?? DecorationSet.empty
          },
        },
      }),
  )
}

/** 警告框：给 `> [!NOTE]` 等引用块加 md-alert 样式并隐藏标记文字 */
const alertPlugin = incrementalDecoPlugin('inkmarkAlerts', () => true, (doc, ranges, out) => {
  const visit = (node: PMNode, offset: number) => {
    if (node.type.name !== 'blockquote') return
    const first = node.firstChild
    if (!first || first.type.name !== 'paragraph') return
    const m = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i.exec(first.textContent.trimStart())
    if (!m) return
    const kind = m[1].toUpperCase()
    out.push(
      Decoration.node(offset, offset + node.nodeSize, {
        class: `md-alert md-alert-${kind.toLowerCase()}`,
        'data-alert-kind': kind,
      }),
    )
    const lead = first.textContent.length - first.textContent.trimStart().length
    const from = offset + 1 + 1 + lead
    out.push(Decoration.inline(from, from + m[0].length, { class: 'inkmark-alert-marker' }))
  }
  if (!ranges) {
    doc.forEach((node, offset) => visit(node, offset))
    return
  }
  for (const [from, to] of ranges) {
    doc.forEach((node, offset) => {
      if (offset + node.nodeSize < from || offset > to) return
      visit(node, offset)
    })
  }
})

/** 找出 pos 所在警告框第一段的隐藏 `[!KIND]` 标记区间（没有则 null） */
function alertMarkerRangeAt(doc: PMNode, pos: number): { from: number; to: number } | null {
  let found: { from: number; to: number } | null = null
  doc.forEach((node, offset) => {
    if (found) return
    if (node.type.name !== 'blockquote') return
    if (pos < offset || pos > offset + node.nodeSize) return
    const first = node.firstChild
    if (!first || first.type.name !== 'paragraph') return
    const m = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i.exec(first.textContent.trimStart())
    if (!m) return
    const lead = first.textContent.length - first.textContent.trimStart().length
    const from = offset + 2 + lead
    found = { from, to: from + m[0].length }
  })
  return found
}

/** 警告框隐藏标记的键盘/输入保护：光标不能落进 display:none 的 `[!KIND]` 里盲编辑或删掉标记字母 */
const alertGuardPlugin = $prose(
  () =>
    new Plugin({
      key: new PluginKey('inkmarkAlertGuard'),
      props: {
        handleKeyDown(view, event) {
          const { state } = view
          const sel = state.selection
          if (!sel.empty) return false
          const range = alertMarkerRangeAt(state.doc, sel.from)
          if (!range) return false
          const p = sel.from
          const { from, to } = range
          const setSel = (pos: number) => {
            view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, pos)))
            return true
          }
          if (p > from && p < to) {
            // 已在隐藏标记内部：左移/退格跳到标记前，右移/Delete 跳到标记后，其余键不动光标
            if (event.key === 'ArrowLeft' || event.key === 'Backspace') return setSel(from)
            if (event.key === 'ArrowRight' || event.key === 'Delete') return setSel(to)
            return false
          }
          if (event.key === 'ArrowLeft' && p === to) return setSel(from)
          if (event.key === 'ArrowRight' && p === from) return setSel(to)
          if (event.key === 'Home' && p > from && p <= to) return setSel(to)
          if (event.key === 'Backspace' && p === to) return setSel(from)
          if (event.key === 'Delete' && p === from) return setSel(to)
          return false
        },
        handleTextInput(view, from) {
          const range = alertMarkerRangeAt(view.state.doc, from)
          if (!range) return false
          if (from >= range.from && from < range.to) return true
          return false
        },
      },
    }),
)

/** 「显示 <br/>」：在硬换行后渲染可见标记（不进入文档） */
const showLineBreaksPlugin = incrementalDecoPlugin(
  'inkmarkShowLineBreaks',
  () => getSettings().markdown.showLineBreaks,
  (doc, ranges, out) => {
    const visit = (node: PMNode, pos: number) => {
      if (node.type.name !== 'hardbreak') return
      out.push(
        Decoration.widget(
          pos + 1,
          () => {
            const span = document.createElement('span')
            span.className = 'inkmark-br-marker'
            span.contentEditable = 'false'
            span.textContent = '<br/>'
            return span
          },
          // key 不带位置：增量映射时 widget DOM 复用，位置移动不重建
          { side: 1, key: 'inkmark-br' },
        ),
      )
    }
    if (!ranges) {
      doc.descendants((node, pos) => {
        visit(node, pos)
        return true
      })
      return
    }
    for (const [from, to] of ranges) {
      doc.nodesBetween(from, to, (node, pos) => {
        visit(node, pos)
        return true
      })
    }
  },
)

/** 智能标点「渲染时转换」：底层仍保存 ASCII，显示时用 CSS 伪元素替换 */
const renderSmartPunctuationPlugin = incrementalDecoPlugin(
  'inkmarkSmartPunctuationRender',
  () => getSettings().editor.smartPunctuationMode === 'render',
  (doc, ranges, out) => {
    const es = getSettings().editor
    const visitText = (node: PMNode, pos: number) => {
      if (!node.isText || !node.text) return
      if (node.marks.some((m) => m.type.name === 'inlineCode')) return
      const text = node.text
      if (es.smartDashes) {
        for (const m of text.matchAll(/---|--/g)) {
          const start = pos + (m.index ?? 0)
          const cls = m[0] === '--' ? 'inkmark-smart-dash-en' : 'inkmark-smart-dash-em'
          out.push(Decoration.inline(start, start + m[0].length, { class: cls }))
        }
      }
      if (es.smartQuotes) {
        for (let i = 0; i < text.length; i++) {
          const ch = text[i]
          if (ch !== '"' && ch !== "'") continue
          const prev = text[i - 1] ?? ''
          const opening = prev === '' || /[\s([{\-—]/.test(prev)
          const cls =
            ch === '"'
              ? opening ? 'inkmark-smart-quote-double-open' : 'inkmark-smart-quote-double-close'
              : opening ? 'inkmark-smart-quote-single-open' : 'inkmark-smart-quote-single-close'
          out.push(Decoration.inline(pos + i, pos + i + 1, { class: cls }))
        }
      }
    }
    if (!ranges) {
      doc.descendants((node, pos) => {
        if (node.type.name === 'code_block') return false
        visitText(node, pos)
        return true
      })
      return
    }
    for (const [from, to] of ranges) {
      doc.nodesBetween(from, to, (node, pos) => {
        if (node.type.name === 'code_block') return false
        visitText(node, pos)
        return true
      })
    }
  },
)

/** 「检查拼写和语法」：轻量语法提示（重复词/标点）装饰，不修改文档 */
const grammarCheckPlugin = incrementalDecoPlugin(
  'inkmarkGrammarCheck',
  () => {
    const es = getSettings().editor
    return es.spellCheck && es.spellCheckGrammar
  },
  (doc, ranges, out) => {
    const visitText = (node: PMNode, pos: number) => {
      if (!node.isText || !node.text) return
      if (node.marks.some((m) => m.type.name === 'inlineCode')) return
      for (const m of findGrammarHints(node.text)) {
        const start = pos + m.start
        out.push(
          Decoration.inline(start, pos + m.end, {
            class: 'inkmark-grammar-mark',
            title: m.reason,
          }),
        )
      }
    }
    if (!ranges) {
      doc.descendants((node, pos) => {
        if (node.type.name === 'code_block') return false
        visitText(node, pos)
        return true
      })
      return
    }
    for (const [from, to] of ranges) {
      doc.nodesBetween(from, to, (node, pos) => {
        if (node.type.name === 'code_block') return false
        visitText(node, pos)
        return true
      })
    }
  },
)

/** 取当前选区/光标所在数学节点的 TeX 源 */
function currentMathValue(view: EditorView): string | null {
  const { state } = view
  const { from, to } = state.selection
  let value: string | null = null
  state.doc.nodesBetween(from, to, (node) => {
    if ((node.type.name === 'math_inline' || node.type.name === 'math_block') && value == null) {
      value = String(node.attrs.value ?? '')
    }
    return true
  })
  if (value != null) return value
  let depth = state.selection.$from.depth
  while (depth > 0) {
    const n = state.selection.$from.node(depth)
    if (n.type.name === 'math_inline' || n.type.name === 'math_block') {
      return String(n.attrs.value ?? '')
    }
    depth--
  }
  return null
}

/** 把所见即所得光标滚到滚动容器（卡片里的 .write-scroll）的垂直中心 */
function centerTypewriterCaret(view: EditorView): void {
  // 2026-12-24：滚动容器是卡片里的 .write-scroll（#write 是无滚动、裁圆角的卡片外壳）
  const scroller = view.dom.closest('.write-scroll') as HTMLElement | null
  if (!scroller) return
  const caret = view.coordsAtPos(view.state.selection.head)
  if (!caret) return
  const box = scroller.getBoundingClientRect()
  const delta = caret.top - (box.top + box.height / 2)
  if (Math.abs(delta) > 1) scroller.scrollTop += delta
}

/** 打字机模式：光标始终保持在可视区中间。enabled 用 ref 传，插件只建一次 */
const typewriterPlugin = (enabled: { current: boolean }) =>
  $prose(
    () =>
      new Plugin({
        key: new PluginKey('inkmarkTypewriter'),
        view: () => ({
          update(view, prev) {
            if (!enabled.current) return
            // doc 引用比较足够（任何文档改动都会产生新 doc 对象），不要用 .eq 全量比
            if (prev.selection.eq(view.state.selection) && prev.doc === view.state.doc) return
            centerTypewriterCaret(view)
          },
        }),
      }),
  )


/** 把拼写检查相关偏好同步到 contenteditable 属性 */
function applySpellSettings(dom: HTMLElement): void {
  const es = getSettings().editor
  dom.spellcheck = Boolean(es.spellCheck)
  const lang =
    es.spellCheckLanguage === 'auto'
      ? document.documentElement.lang.toLowerCase().startsWith('zh')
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

export interface MarkdownEditorHandle {
  /** 当前光标对应的 markdown 偏移（通过向临时事务插入哨兵再序列化精确定位），映射不出来返回 null */
  caretOffset: (markdown: string) => Promise<number | null>
  /** 导出用：把 ProseMirror 文档序列化成干净 HTML（代码块是 <pre><code>，不含 CodeMirror 内部 DOM）。未挂载返回 null */
  toHTML: () => string | null
  /** 菜单里的编辑/格式化命令，id 见 src-tauri/src/menu.rs 的 mod id */
  exec: (id: string) => void
  /** 按需把当前文档序列化成 markdown。
      不做每键全量序列化（那是大文档卡顿的主因），只在保存/导出这类时刻调它。
      不同 Milkdown 版本的 serializer 可能是同步或 Promise，这里统一成 Promise。 */
  getMarkdown: () => Promise<string | null>
  /** 插入链接（选区为空时用 url 当文字） */
  insertLink: (url: string) => void
  /** 插入图片（src 为文档内相对路径） */
  insertImage: (src: string, alt: string) => void
  /** 在当前选区插入纯文本（单行） */
  insertText: (text: string) => void
  /** 插入多行纯文本：每行一个段落（空行保留空段落），用于多行纯文本粘贴 */
  insertParagraphs: (lines: string[]) => void
  /** 当前选区（或整篇）序列化为 Markdown，供「复制为 Markdown」 */
  getSelectionMarkdown: () => Promise<string>
  getLinkUrl: () => string | null
  /** 文档内所有本地图片引用（src 为 Markdown 原文） */
  getLocalImages: () => Array<{ src: string; pos: number }>
  /** 按映射改写图片 src（同 src 全部替换） */
  replaceImageSrcs: (map: Record<string, string>) => void
  /** 删除匹配 src 的图片节点 */
  removeImageNodes: (src: string) => void
  /** 当前选中的图片 src */
  getSelectedImageSrc: () => string | null
  /** 当前选中的图片信息（含尺寸） */
  getSelectedImageInfo: () => { src: string; alt: string; width: number | null; height: number | null } | null
  /** 设置当前选中图片的宽高（null 清除） */
  setSelectedImageSize: (width: number | null, height: number | null) => boolean
  /** 设置查找条件，返回匹配数 */
  setSearch: (opts: SearchOpts) => number
  findNext: (backwards: boolean) => void
  findNth: (index: number) => void
  /** 把光标移到 Markdown 第 line 行（1 基）；用于侧栏全局搜索里只存在于源码语法的命中 */
  jumpToLine: (line: number) => void
  replaceCurrent: (replacement: string) => void
  replaceAllMatches: (replacement: string) => void
}

/** 图片 node view：Markdown 里保留相对路径，显示时按当前文档目录转成 asset 文件 URL */
function resolveImageDisplaySrc(
  raw: string,
  docDir: string | null,
  resolvePending?: (src: string) => string | undefined,
  imageRoot?: string | null,
): string {
  const pending = resolvePending?.(raw)
  if (pending !== undefined) return pending
  const root = imageRoot?.trim() || null
  // 图片根目录下 `/` 开头表示相对图片根：先去掉前导 `/` 再拼 root（resolveImagePath 见 `/` 会原样当绝对路径）
  if (raw.startsWith('/') && root) {
    const local = resolveImagePath(raw.replace(/^\/+/, ''), root)
    if (local) return convertFileSrc(local)
  }
  const base = raw.startsWith('/') ? root ?? docDir : docDir ?? root
  const local = resolveImagePath(raw, base)
  return local ? convertFileSrc(local) : raw
}

function imageViewPlugin(
  docDirRef: { current: string | null },
  resolveImageRef: { current: ((src: string) => string | undefined) | undefined },
) {
  return $view(sizedImageSchema.node, () => (initialNode: any) => {
    let node = initialNode
    const dom = document.createElement('img')
    dom.loading = 'lazy'
    dom.decoding = 'async'
    const sync = () => {
      const raw = String(node.attrs.src ?? '')
      const root = getSettings().image.rootPath ?? ''
      dom.dataset.mdSrc = raw
      dom.alt = String(node.attrs.alt ?? '')
      dom.title = String(node.attrs.title ?? '')
      const w = node.attrs.width
      const h = node.attrs.height
      if (w) dom.setAttribute('width', String(w))
      else dom.removeAttribute('width')
      if (h) dom.setAttribute('height', String(h))
      else dom.removeAttribute('height')
      dom.src = resolveImageDisplaySrc(raw, docDirRef.current, resolveImageRef.current, root)
    }
    const onReload = () => sync()
    sync()
    window.addEventListener('inkmark:reload-images', onReload)
    return {
      dom,
      update(next: any) {
        if (next.type !== node.type) return false
        node = next
        sync()
        return true
      },
      ignoreMutation: () => true,
      destroy() {
        window.removeEventListener('inkmark:reload-images', onReload)
      },
    }
  })
}

interface MarkdownEditorProps {
  defaultValue: string
  onChange: (markdown: string) => void
  /** 粘贴图片时调用：返回可用的相对路径（如 assets/xxx.png），返回 null 表示不处理 */
  onImage?: (file: File) => Promise<string | null>
  /** 挂载后把光标放到这个 markdown 偏移处（从源码模式切回来时用） */
  initialCaret?: number | null
  /** 打字机模式：光标始终保持在视口中间偏上 */
  typewriter?: boolean
  /** 专注模式：压暗非当前块（md-end-block 只在开着时才打） */
  focusMode?: boolean
  /** 挂载完成（编辑器可交互）后回一次序列化后的 markdown —— App 用它当「已保存基线」：
      解析会规范化（- → *、表格对齐），拿原始文件文本当基线会让「打开即脏」 */
  onReady?: (markdown: string, pristine?: boolean) => void
  /** 文档变化的同步通知（未去抖）：App 用来标记「有待同步的编辑」，避免去抖窗口内被误判成干净 */
  onDocChanged?: () => void
  /** 选区变化时上报选中文本（空选区上报 ''） */
  onSelectionChange?: (text: string) => void
  /** 拼写检查（contenteditable 的 spellcheck 属性） */
  spellCheck?: boolean
  /** 当前文档目录：把图片的相对 src 解析到文档目录下 */
  docDir?: string | null
  /** 未保存文档里暂存内存的图片（返回 data URL） */
  resolveImage?: (src: string) => string | undefined
  /** 代码块显示行号（重启编辑器生效） */
  codeLineNumbers?: boolean
  /** 代码块缩进宽度（空格数） */
  codeIndent?: number
  /** Markdown 扩展语法开关（偏好设置；在编辑器创建时读，改了由 App 重挂） */
  syntax?: SyntaxSwitches
  /** 只读预览（分栏预览模式的右侧）：不可编辑、不触发 onChange/序列化 */
  readOnly?: boolean
  /** 只读预览的外部 markdown 内容（App 的 content 变化时同步替换文档） */
  previewSource?: string
  ref?: Ref<MarkdownEditorHandle>
}

function EditorInner({
  defaultValue,
  onChange,
  onImage,
  initialCaret,
  typewriter,
  focusMode,
  onDocChanged,
  onReady,
  onSelectionChange,
  spellCheck,
  docDir,
  resolveImage,
  codeLineNumbers,
  codeIndent,
  syntax,
  readOnly,
  previewSource,
  ref,
}: MarkdownEditorProps) {
  const readOnlyRef = useRef(Boolean(readOnly))
  readOnlyRef.current = Boolean(readOnly)
  // useEditor 工厂只跑一次，用 ref 拿最新的回调
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  /** 挂载后是否已经出现过真实用户输入（区分挂载期规范化与用户编辑，防 onReady 晚到把输入当基线） */
  const userInputRef = useRef(false)
  const markUserInputRef = useRef(() => {
    userInputRef.current = true
  })
  // 序列化去抖：文档一变只重置计时器（O(1)），停下 250ms 才序列化一次
  const serializeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const notifyDocChanged = useRef<() => void>(() => {})
  const serializeNow = useRef<() => void>(() => {})
  const onImageRef = useRef(onImage)
  onImageRef.current = onImage
  const onSelRef = useRef(onSelectionChange)
  onSelRef.current = onSelectionChange
  const onReadyRef = useRef(onReady)
  onReadyRef.current = onReady
  const onDocChangedRef = useRef(onDocChanged)
  onDocChangedRef.current = onDocChanged
  const docDirRef = useRef(docDir ?? null)
  docDirRef.current = docDir ?? null
  const resolveImageRef = useRef(resolveImage)
  resolveImageRef.current = resolveImage

  const [loading, getInstance] = useInstance()
  const getView = () => (loading ? null : getInstance()?.ctx.get(editorViewCtx))

  serializeNow.current = () => {
    if (readOnlyRef.current) return
    const view = getView()
    const instance = getInstance()
    if (!view || !instance) return
    try {
      const doc = view.state.doc
      const out = serializeDocMarkdown(instance, doc)
      void Promise.resolve(out)
        .then((md) => {
          // 序列化是异步的：期间用户又改了文档则丢弃这次快照，交给新一次去抖（避免旧内容回写/误清待同步标记）
          if (view.state.doc !== doc) return
          onChangeRef.current(md)
        })
        .catch(() => {
          // 序列化失败不致命：保持上次内容，等待下一次输入触发
        })
    } catch {
      // 序列化失败不致命：下一次输入还会再触发
    }
  }
  notifyDocChanged.current = () => {
    if (readOnlyRef.current) return
    onDocChangedRef.current?.()
    if (serializeTimerRef.current) clearTimeout(serializeTimerRef.current)
    // 大文档全量序列化本身就是几百毫秒的活，250ms 去抖在慢打字时每次都触发、白干。
    // 按文档大小分两档：小文档保手感，大文档宁可让大纲/字数多落后一点
    const big = (getView()?.state.doc.nodeSize ?? 0) > 200_000
    serializeTimerRef.current = setTimeout(() => {
      serializeTimerRef.current = null
      serializeNow.current()
    }, big ? 800 : 250)
  }

  // 卸载（切源码模式/换文档）时补发还在去抖窗口里的那次序列化，
  // 否则 App 的 content 带着落后的内容去喂下一个编辑器 = 丢字
  useEffect(
    () => () => {
      if (serializeTimerRef.current) {
        clearTimeout(serializeTimerRef.current)
        serializeTimerRef.current = null
        serializeNow.current()
      }
    },
    [],
  )

  /** 菜单里的编辑/格式化命令（App 的 onMenu、斜杠菜单共用）；必须在 useImperativeHandle 之前定义 */
  const runExec = useCallback(
    (id: string) => {
      const view = getView()
      if (!view) return
      const instance = getInstance()
      if (!instance) return
      const commands = instance.ctx.get(commandsCtx)
      // cmd 的类型是泛型 Command，逐个显式写类型不划算；这里的 id 来自菜单，是封闭集合
      const run = (cmd: { key: unknown }, payload?: unknown) => {
        commands.call(cmd.key as never, payload as never)
        view.focus()
      }
      if (/^heading-[1-6]$/.test(id)) {
        setHeadingAtSelection(view, Number(id.slice('heading-'.length)))
      } else if (id === 'paragraph') {
        setHeadingAtSelection(view, 0) // 0 = 退成正文
      } else if (id === 'strong') {
        run(toggleStrongCommand)
      } else if (id === 'emphasis') {
        run(toggleEmphasisCommand)
      } else if (id === 'strikethrough') {
        run(toggleStrikethroughCommand)
      } else if (id === 'inline-code') {
        run(toggleInlineCodeCommand)
      } else if (id === 'blockquote') {
        run(wrapInBlockquoteCommand)
      } else if (id === 'code-block') {
        run(createCodeBlockCommand)
        applyCodeLang(view)
      } else if (id === 'bullet-list') {
        run(wrapInBulletListCommand)
      } else if (id === 'ordered-list') {
        run(wrapInOrderedListCommand)
      } else if (id === 'table') {
        run(insertTableCommand, { row: 3, col: 3 })
      } else if (id === 'hr') {
        run(insertHrCommand)
      } else if (id === 'undo') {
        run(undoCommand)
      } else if (id === 'redo') {
        run(redoCommand)
      } else if (id === 'select-all') {
        // ProseMirror 的 selectAll 是裸 Command（没有 .key），不能走 commandsCtx.call
        selectAllCommand(view.state, view.dispatch)
        view.focus()
      } else if (id === 'clear-format') {
        // Typora 的「清除格式」= 去掉行内标记 + 块级类型退回正文；Milkdown 没有现成命令，自己拼事务
        const { from, to } = view.state.selection
        const tr = view.state.tr
        for (const mark of Object.values(view.state.schema.marks)) {
          tr.removeMark(from, to, mark)
        }
        view.dispatch(tr)
        run(turnIntoTextCommand)
      } else if (id === 'heading-up' || id === 'heading-down') {
        const parent = view.state.selection.$from.parent
        if (id === 'heading-up') {
          if (parent.type.name === 'heading') {
            const level = Number(parent.attrs.level)
            if (level > 1) setHeadingAtSelection(view, level - 1)
          } else if (parent.type.name === 'paragraph') {
            setHeadingAtSelection(view, 1)
          }
        } else if (parent.type.name === 'heading') {
          const level = Number(parent.attrs.level)
          if (level < 6) setHeadingAtSelection(view, level + 1)
        }
      } else if (id === 'indent' || id === 'outdent') {
        run(id === 'indent' ? sinkListItemCommand : liftListItemCommand)
      } else if (
        id === 'highlight' ||
        id === 'superscript' ||
        id === 'subscript' ||
        id === 'underline'
      ) {
        const markType =
          view.state.schema.marks[
            id === 'highlight' ? 'mark' : id === 'underline' ? 'underline' : id
          ]
        if (!markType) return
        const { empty } = view.state.selection
        if (empty) view.dispatch(view.state.tr.addStoredMark(markType.create()))
        else toggleMark(markType)(view.state, view.dispatch)
        view.focus()
      } else if (id === 'comment') {
        const htmlType = view.state.schema.nodes.html
        if (!htmlType) return
        const { from, to, empty } = view.state.selection
        const selected = empty ? view.state.doc.nodeAt(from) : null
        if (selected?.type.name === 'html' && String(selected.attrs.value).startsWith('<!--')) {
          const inner = String(selected.attrs.value)
            .replace(/^<!--\s?/, '')
            .replace(/\s?-->$/, '')
          view.dispatch(view.state.tr.replaceWith(from, from + selected.nodeSize, view.state.schema.text(inner)))
          view.focus()
          return
        }
        const text = empty ? '注释' : view.state.doc.textBetween(from, to, ' ')
        const node = htmlType.create({ value: `<!-- ${text} -->` })
        const tr = empty ? view.state.tr.insert(from, node) : view.state.tr.replaceWith(from, to, node)
        view.dispatch(tr)
        view.focus()
      } else if (id === 'inline-math') {
        const type = view.state.schema.nodes.math_inline
        if (!type) return
        const { from, to, empty } = view.state.selection
        const text = empty ? '' : view.state.doc.textBetween(from, to, ' ')
        const node = type.create({ value: text })
        const tr = empty ? view.state.tr.insert(from, node) : view.state.tr.replaceWith(from, to, node)
        view.dispatch(tr)
        view.focus()
        // 刚插的原子公式直接打开编辑输入框，用户可立刻键入公式（要在 view.focus 之后，否则焦点被抢回正文）
        editInlineMathAt(view, from)
      } else if (id === 'insert-paragraph-before' || id === 'insert-paragraph-after') {
        const { $from } = view.state.selection
        if ($from.depth < 1) return
        const pos = $from.before(1)
        const block = $from.node(1)
        const paragraph = view.state.schema.nodes.paragraph
        if (!paragraph) return
        const insertAt = id === 'insert-paragraph-before' ? pos : pos + block.nodeSize
        const node = paragraph.create()
        const tr = view.state.tr.insert(insertAt, node)
        tr.setSelection(TextSelection.create(tr.doc, insertAt + 1))
        view.dispatch(tr.scrollIntoView())
        view.focus()
      } else if (id === 'task-list') {
        makeTaskListAtSelection(view)
      } else if (id === 'task-toggle' || id === 'task-complete' || id === 'task-incomplete') {
        const targets = new Map<number, PMNode>()
        const v2 = getView()
        if (!v2) return
        const { $from, from, to } = v2.state.selection
        let depth = $from.depth
        while (depth > 0) {
          const node = $from.node(depth)
          if (node.type.name === 'list_item') {
            targets.set($from.before(depth), node)
            break
          }
          depth--
        }
        if (targets.size === 0) {
          v2.state.doc.nodesBetween(from, to, (node, pos) => {
            if (node.type.name === 'list_item') targets.set(pos, node)
          })
        }
        if (!targets.size) return
        const tr = v2.state.tr
        for (const [pos, node] of targets) {
          if (!('checked' in node.attrs) || node.attrs.checked == null) continue
          const cur = Boolean(node.attrs.checked)
          if (id === 'task-toggle' && node.attrs.checked == null) continue
          const next =
            id === 'task-toggle' || node.attrs.checked == null
              ? !cur
              : id === 'task-complete'
                ? true
                : id === 'task-incomplete'
                  ? false
                  : cur
          tr.setNodeMarkup(pos, undefined, { ...node.attrs, checked: next })
        }
        if (tr.steps.length) v2.dispatch(tr)
        v2.focus()
      } else if (id.startsWith('table-')) {
        const state = view.state
        if (!isInTable(state)) return
        const rect = selectedRect(state)
        const map: Record<string, () => void> = {
          'table-row-before': () => addRowBefore(state, view.dispatch),
          'table-row-after': () => addRowAfter(state, view.dispatch),
          'table-row-delete': () => deleteRow(state, view.dispatch),
          'table-col-before': () => addColumnBefore(state, view.dispatch),
          'table-col-after': () => addColumnAfter(state, view.dispatch),
          'table-col-delete': () => deleteColumn(state, view.dispatch),
          'table-row-up': () => {
            if (rect.top > 0) moveTableRow({ from: rect.top, to: rect.top - 1 })(state, view.dispatch)
          },
          'table-row-down': () => {
            if (rect.bottom < rect.map.height) moveTableRow({ from: rect.top, to: rect.top + 1 })(state, view.dispatch)
          },
          'table-col-left': () => {
            if (rect.left > 0) moveTableColumn({ from: rect.left, to: rect.left - 1 })(state, view.dispatch)
          },
          'table-col-right': () => {
            if (rect.right < rect.map.width) moveTableColumn({ from: rect.left, to: rect.left + 1 })(state, view.dispatch)
          },
          'table-delete': () => deleteTable(state, view.dispatch),
          'table-copy': () => {
            const lines: string[] = []
            let tableNode: PMNode | null = null
            let d = state.selection.$from.depth
            while (d > 0) {
              const n = state.selection.$from.node(d)
              if (n.type.name === 'table') {
                tableNode = n
                break
              }
              d--
            }
            tableNode?.forEach((row) => {
              const cells: string[] = []
              row.forEach((cell) => {
                cells.push(cell.textContent)
              })
              lines.push(cells.join('\t'))
            })
            if (lines.length) copyText(lines.join('\n'))
          },
        }
        map[id]?.()
        if (id !== 'table-copy') view.focus()
      } else if (id === 'image-to-html' || id === 'image-from-html') {
        if (id === 'image-to-html') {
          const info = selectedImageNode(view)
          if (!info) {
            window.dispatchEvent(new CustomEvent('inkmark:image-convert-failed', { detail: '请先选中一张图片' }))
            return
          }
          const { node, pos } = info
          const html = htmlImageMarkup(node)
          const htmlType = view.state.schema.nodes.html
          if (!htmlType) return
          const next = htmlType.create({ value: html })
          const tr = view.state.tr.replaceWith(pos, pos + node.nodeSize, next)
          view.dispatch(tr)
          view.focus()
        } else {
          const sel = view.state.selection
          const htmlNode =
            sel instanceof NodeSelection && sel.node.type.name === 'html'
              ? { pos: sel.from, node: sel.node }
              : (() => {
                  const near = view.state.doc.resolve(sel.from).nodeAfter
                  if (near?.type.name === 'html') return { pos: sel.from, node: near }
                  return null
                })()
          if (!htmlNode) {
            window.dispatchEvent(new CustomEvent('inkmark:image-convert-failed', { detail: '请先选中一个 HTML 图片标签' }))
            return
          }
          const parsed = parseHtmlImage(htmlNode.node.attrs.value as string)
          if (!parsed) {
            window.dispatchEvent(new CustomEvent('inkmark:image-convert-failed', { detail: '选中的 HTML 不是单个 <img> 标签' }))
            return
          }
          const imageType = view.state.schema.nodes.image
          if (!imageType) return
          const next = imageType.create(parsed)
          const tr = view.state.tr.replaceWith(
            htmlNode.pos,
            htmlNode.pos + htmlNode.node.nodeSize,
            next,
          )
          view.dispatch(tr)
          view.focus()
        }
      } else if (id === 'image-delete-node') {
        const sel = view.state.selection
        // 点选图片是 NodeSelection（图片在 selection.node，不在祖先链上）；光标在图片旁时图片是 $from.nodeAfter
        if (sel instanceof NodeSelection && sel.node.type.name === 'image') {
          view.dispatch(view.state.tr.delete(sel.from, sel.to))
          view.focus()
        } else {
          const { $from } = sel
          const after = $from.nodeAfter
          if (after?.type.name === 'image') {
            view.dispatch(view.state.tr.delete($from.pos, $from.pos + after.nodeSize))
            view.focus()
          } else {
            for (let d = $from.depth; d > 0; d--) {
              const n = $from.node(d)
              if (n.type.name === 'image') {
                const pos = $from.before(d)
                view.dispatch(view.state.tr.delete(pos, pos + n.nodeSize))
                view.focus()
                break
              }
            }
          }
        }
      } else if (id === 'spellcheck-now') {
        const dom = view.dom
        const on = dom.spellcheck
        dom.spellcheck = false
        void dom.offsetHeight
        dom.spellcheck = on
        view.dispatch(view.state.tr.setMeta(assistRefreshKey, true))
      } else if (id === 'math-block') {
        insertMathBlock(view)
      } else if (id === 'front-matter') {
        insertFrontMatter(view)
      } else if (id === 'delete-block') {
        deleteCurrentBlock(view)
      } else if (id === 'code-auto-indent') {
        autoIndentCode(view)
      } else if (id === 'delete-range') {
        const { from, to, empty } = view.state.selection
        if (!empty) {
          view.dispatch(view.state.tr.delete(from, to))
          view.focus()
        }
      } else if (id === 'math-copy-mathml') {
        const value = currentMathValue(view)
        if (value != null) {
          void import('katex')
            .then((m) => {
              const katex = ((m as { default?: unknown }).default ?? m) as {
                renderToString: (tex: string, opts: Record<string, unknown>) => string
              }
              const html = katex.renderToString(value, {
                throwOnError: false,
                output: 'mathml',
                displayMode: false,
              })
              const math = /<math[\s\S]*?<\/math>/.exec(html)?.[0]
              if (math) copyText(math)
            })
            .catch(() => {})
        }
      } else if (id === 'math-refresh') {
        window.dispatchEvent(new Event('inkmark:refresh-math'))
      } else if (id === 'math-copy-tex') {
        const { from, to } = view.state.selection
        let value: string | null = null
        view.state.doc.nodesBetween(from, to, (node) => {
          if (
            (node.type.name === 'math_inline' || node.type.name === 'math_block') &&
            value == null
          ) {
            value = String(node.attrs.value ?? '')
          }
          return true
        })
        if (value == null) {
          let depth = view.state.selection.$from.depth
          while (depth > 0) {
            const n = view.state.selection.$from.node(depth)
            if (n.type.name === 'math_inline' || n.type.name === 'math_block') {
              value = String(n.attrs.value ?? '')
              break
            }
            depth--
          }
        }
        if (value != null) copyText(value)
      } else if (id === 'toc') {
        insertToc(view)
      } else if (id === 'footnote') {
        insertFootnoteRef(view)
      } else if (id === 'link-reference') {
        insertLinkReference(view)
      } else if (id.startsWith('alert-')) {
        insertAlertBlock(view, id.slice('alert-'.length).toUpperCase())
      } else if (id === 'code-copy' || id === 'code-delete') {
        const state = view.state
        const hit = findCodeBlock(view)
        if (!hit) return
        if (id === 'code-copy') {
          copyText(hit.node.textContent)
        } else {
          const paragraph = state.schema.nodes.paragraph
          if (!paragraph) return
          const tr = state.tr.replaceWith(hit.pos, hit.pos + hit.node.nodeSize, paragraph.create())
          view.dispatch(tr)
          view.focus()
        }
      } else if (
        id === 'select-word' ||
        id === 'select-line' ||
        id === 'select-block' ||
        id === 'delete-word' ||
        id === 'delete-line'
      ) {
        const state = view.state
        const { $from } = state.selection
        const parent = $from.parent
        if (!parent.isTextblock) return
        const blockStart = $from.start()
        const text = parent.textContent
        let from = blockStart
        let to = blockStart + text.length
        if (id === 'select-word' || id === 'delete-word') {
          const off = $from.parentOffset
          const isWord = (ch: string) => /[\p{L}\p{N}_]/u.test(ch)
          if (off < text.length && isWord(text[off])) {
            let a = off
            let b = off
            while (a > 0 && isWord(text[a - 1])) a--
            while (b < text.length && isWord(text[b])) b++
            from = blockStart + a
            to = blockStart + b
          } else if (off > 0 && isWord(text[off - 1])) {
            let a = off
            let b = off
            while (a > 0 && isWord(text[a - 1])) a--
            while (b < text.length && isWord(text[b])) b++
            from = blockStart + a
            to = blockStart + b
          } else {
            from = blockStart + off
            to = blockStart + off
          }
        }
        if (id === 'select-block') {
          if ($from.depth >= 1) {
            const start = $from.before(1)
            const node = $from.node(1)
            from = start + 1
            to = start + Math.max(1, node.nodeSize - 1)
          }
        }
        if (from === to && id !== 'select-block') return
        if (id.startsWith('delete-')) {
          if (from === to) return
          view.dispatch(state.tr.delete(from, to))
        } else {
          view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, from, to)).scrollIntoView())
        }
        view.focus()
      }
    },
    [loading], // eslint-disable-line react-hooks/exhaustive-deps
  )
  const execRef = useRef(runExec)
  execRef.current = runExec
  /**
   * 替换串按 Markdown 重新解析：单段落时取其行内内容插入（支持 **粗体** 等）；多块/解析失败退回纯文本。
   * 纯文本替换走 `insertText`（继承原位置的 strong/em/link 等 mark，旧行为）；
   * 只有带行内格式/链接时才用解析结果 replaceWith。
   */
  const insertMarkdownReplacement = (
    tr: EditorState['tr'],
    text: string,
    from: number,
    to: number,
  ) => {
    const instance = getInstance()
    if (!instance) {
      tr.insertText(text, from, to)
      return
    }
    try {
      const doc = parseMarkdownSource(instance, text)
      if (doc.childCount === 1 && doc.firstChild?.type.name === 'paragraph') {
        const content = doc.firstChild.content
        const only = content.childCount === 1 ? content.firstChild : null
        const plain = only?.isText && only.marks.length === 0
        if (plain) {
          tr.insertText(text, from, to)
        } else {
          tr.replaceWith(from, to, content)
        }
        return
      }
    } catch {
      /* 解析失败退回纯文本 */
    }
    tr.insertText(text, from, to)
  }


  useImperativeHandle(
    ref,
    () => ({
      async caretOffset(markdown) {
        const view = getView()
        const instance = getInstance()
        if (!view) return null
        const fallback = () => {
          const before = view.state.doc.textBetween(0, view.state.selection.from, '\n')
          return before ? findOffset(markdown, before) : 0
        }
        if (!instance) return fallback()
        // 精确映射：在临时事务的光标处插入哨兵文本再序列化，哨兵在 Markdown 中的下标就是光标偏移。
        // 不修改真实文档；只发生在切模式/切标签等非高频路径。
        const marker = `\u2063INKMARK_CARET_${Date.now()}_${Math.floor(Math.random() * 1e6)}\u2063`
        try {
          const tr = view.state.tr.insertText(marker, view.state.selection.from, view.state.selection.from)
          const out = await serializeDocMarkdown(instance, tr.doc)
          const idx = out.indexOf(marker)
          if (idx >= 0) return idx
        } catch (e) {
          console.warn('exact caret mapping failed, falling back', e)
        }
        return fallback()
      },
      toHTML() {
        const view = getView()
        if (!view) return null
        const frag = DOMSerializer.fromSchema(
          view.state.schema,
        ).serializeFragment(view.state.doc.content)
        const box = document.createElement('div')
        box.appendChild(frag)
        return box.innerHTML
      },
      getMarkdown: async () => {
        const view = getView()
        const instance = getInstance()
        if (!view || !instance) return null
        return await serializeDocMarkdown(instance, view.state.doc)
      },
      exec: runExec,
      insertLink(url) {
        const view = getView()
        if (!view) return
        const { empty, from, to } = view.state.selection
        if (empty) {
          // 没有选中文字：把 URL 自身当链接文字插进去（同 Typora 的行为）
          const mark = view.state.schema.marks.link
          if (!mark) return
          view.dispatch(
            view.state.tr
              .insertText(url, from, to)
              .addMark(from, from + url.length, mark.create({ href: url })),
          )
        } else {
          view.dispatch(view.state.tr.addMark(from, to, view.state.schema.marks.link.create({ href: url })))
        }
        view.focus()
      },
      insertImage(src, alt) {
        const view = getView()
        if (!view) return
        const commands = getInstance()?.ctx.get(commandsCtx)
        if (!commands) return
        commands.call(insertImageCommand.key, { src, alt })
        view.focus()
      },
      insertText(text) {
        const view = getView()
        if (!view) return
        view.dispatch(view.state.tr.insertText(text))
        view.focus()
      },
      insertParagraphs(lines) {
        const view = getView()
        if (!view) return
        const { state } = view
        const { paragraph } = state.schema.nodes
        if (!paragraph || !lines.length) return
        const mk = (text: string) => paragraph.create(null, text ? state.schema.text(text) : null)
        const { from, to, $from } = state.selection
        if ($from.depth >= 1 && $from.parent.type.name === 'paragraph') {
          // 光标在段落内：当前段落拆成 [prefix + lines[0]]、lines[1..n-2]、[lines[n-1] + suffix]
          const topPos = $from.before(1)
          const topNode = $from.node(1)
          const start = topPos + 1
          const before = topNode.textBetween(0, from - start)
          const after = topNode.textBetween(to - start, topNode.content.size)
          const parts: PMNode[] = []
          if (lines.length === 1) {
            parts.push(mk(before + lines[0] + after))
          } else {
            parts.push(mk(before + lines[0]))
            for (let i = 1; i < lines.length - 1; i++) parts.push(mk(lines[i]))
            parts.push(mk(lines[lines.length - 1] + after))
          }
          const tr = state.tr.replaceWith(topPos, topPos + topNode.nodeSize, parts)
          // 光标放到最后一段末尾
          const caretAt =
            topPos + parts.slice(0, -1).reduce((n, p) => n + p.nodeSize, 0) + 1 + lines[lines.length - 1].length
          view.dispatch(tr.setSelection(TextSelection.create(tr.doc, Math.min(caretAt, tr.doc.content.size))))
          view.focus()
          return
        }
        const nodes = lines.map(mk)
        const tr = state.tr.replaceWith(from, to, nodes)
        view.dispatch(tr.setSelection(TextSelection.create(tr.doc, Math.min(from + 1, tr.doc.content.size))))
        view.focus()
      },
      getLinkUrl() {
        const view = getView()
        return view ? activeLinkUrl(view) : null
      },
      getLocalImages() {
        const view = getView()
        if (!view) return []
        const out: Array<{ src: string; pos: number }> = []
        view.state.doc.descendants((node, pos) => {
          if (node.type.name !== 'image') return true
          const src = String(node.attrs.src ?? '')
          if (src && !/^(https?:|data:|mailto:)/i.test(src)) out.push({ src, pos })
          return false
        })
        return out
      },
      replaceImageSrcs(map) {
        const view = getView()
        if (!view) return
        const tr = view.state.tr
        view.state.doc.descendants((node, pos) => {
          if (node.type.name !== 'image') return true
          const src = String(node.attrs.src ?? '')
          const next = map[src]
          if (next && next !== src) {
            tr.setNodeMarkup(pos, undefined, { ...node.attrs, src: next })
          }
          return false
        })
        if (tr.docChanged) view.dispatch(tr)
      },
      removeImageNodes(src) {
        const view = getView()
        if (!view) return
        const tr = view.state.tr
        const ranges: Array<{ from: number; to: number }> = []
        view.state.doc.descendants((node, pos) => {
          if (node.type.name === 'image' && String(node.attrs.src ?? '') === src) {
            ranges.push({ from: pos, to: pos + node.nodeSize })
            return false
          }
          return true
        })
        for (let i = ranges.length - 1; i >= 0; i--) tr.delete(ranges[i].from, ranges[i].to)
        if (tr.docChanged) view.dispatch(tr)
      },
      getSelectedImageInfo() {
        const view = getView()
        if (!view) return null
        const hit = selectedImageNode(view)
        if (!hit) return null
        const { node } = hit
        const nw = node.attrs.width
        const nh = node.attrs.height
        return {
          src: String(node.attrs.src ?? ''),
          alt: String(node.attrs.alt ?? ''),
          width: nw === null || nw === undefined || nw === '' ? null : Number(nw),
          height: nh === null || nh === undefined || nh === '' ? null : Number(nh),
        }
      },
      setSelectedImageSize(width, height) {
        const view = getView()
        if (!view) return false
        const hit = selectedImageNode(view)
        if (!hit) return false
        const w = width && width > 0 ? String(Math.round(width)) : null
        const h = height && height > 0 ? String(Math.round(height)) : null
        view.dispatch(
          view.state.tr.setNodeMarkup(hit.pos, undefined, {
            ...hit.node.attrs,
            width: w,
            height: h,
          }),
        )
        view.focus()
        return true
      },
      getSelectedImageSrc() {
        const view = getView()
        if (!view) return null
        const hit = selectedImageNode(view)
        return hit ? String(hit.node.attrs.src ?? '') : null
      },
      async getSelectionMarkdown() {
        const view = getView()
        const instance = getInstance()
        if (!view || !instance) return ''
        const serializer = (d: PMNode) => serializeDocMarkdown(instance, d)
        const sel = view.state.selection
        if (sel.empty) return await serializer(view.state.doc)
        const slice = sel.content()
        const schema = view.state.schema
        const content = slice.content.firstChild?.isBlock
          ? slice.content
          : schema.nodes.paragraph.create(null, slice.content)
        const temp = schema.topNodeType.createAndFill(null, content)
        return temp ? await serializer(temp) : ''
      },
      setSearch(opts) {
        const view = getView()
        if (!view) return 0
        return applySearch(view, opts)
      },
      findNext(backwards) {
        const view = getView()
        if (!view) return
        const { opts, matches } = searchState(view.state)
        if (!opts?.query || !matches.length) return
        const head = view.state.selection.from
        let i: number
        if (backwards) {
          i = -1
          for (let k = matches.length - 1; k >= 0; k--) {
            if (matches[k].from < head) {
              i = k
              break
            }
          }
          if (i < 0) i = matches.length - 1
        } else {
          i = matches.findIndex((m) => m.from > head)
          if (i < 0) i = 0
        }
        const m = matches[i]
        view.dispatch(
          view.state.tr
            .setMeta(searchKey, { current: i } as SearchMeta)
            .setSelection(TextSelection.create(view.state.doc, m.from, m.to))
            .scrollIntoView(),
        )
        view.focus()
      },
      findNth(index) {
        const view = getView()
        if (!view) return
        const { matches } = searchState(view.state)
        if (!matches.length) return
        const i = Math.max(0, Math.min(matches.length - 1, index))
        const m = matches[i]
        view.dispatch(
          view.state.tr
            .setMeta(searchKey, { current: i } as SearchMeta)
            .setSelection(TextSelection.create(view.state.doc, m.from, m.to))
            .scrollIntoView(),
        )
        view.focus()
      },
      jumpToLine(line) {
        const view = getView()
        const instance = getInstance()
        if (!view || !instance) return
        const doc = view.state.doc
        void (async () => {
          try {
            const md = await serializeDocMarkdown(instance, doc)
            // 序列化是异步的：期间文档变了就丢弃这次定位
            if (view.state.doc !== doc) return
            const offset = markdownLineStart(md, line)
            const pos = markdownOffsetToDocPos(instance, md, offset)
            if (pos === null) return
            const target = Math.min(Math.max(pos, 0), view.state.doc.content.size)
            const $pos = view.state.doc.resolve(target)
            const sel = $pos.parent.inlineContent
              ? TextSelection.create(view.state.doc, target)
              : TextSelection.near($pos, 1)
            view.dispatch(view.state.tr.setSelection(sel).scrollIntoView())
            view.focus()
          } catch (e) {
            console.warn('jumpToLine failed', e)
          }
        })()
      },
      replaceCurrent(replacement) {
        const view = getView()
        if (!view) return
        const { opts, matches } = searchState(view.state)
        if (!opts?.query) return
        const { from, to } = view.state.selection
        const hit =
          matches.find((m) => m.from === from && m.to === to) ??
          matches.find((m) => m.from <= from && m.to >= to)
        if (!hit) return
        const tr = view.state.tr
        const text = expandReplacement(replacement, hit, Boolean(opts.regex))
        insertMarkdownReplacement(tr, text, hit.from, hit.to)
        view.dispatch(tr)
        applySearch(view, opts)
      },
      replaceAllMatches(replacement) {
        const view = getView()
        if (!view) return
        const { opts, matches } = searchState(view.state)
        if (!opts?.query) return
        // 从后往前替换，前面的位置才不会被顶掉；替换串按 Markdown 解析出行内格式
        const tr = view.state.tr
        for (let i = matches.length - 1; i >= 0; i--) {
          const m = matches[i]
          const text = expandReplacement(replacement, m, Boolean(opts.regex))
          insertMarkdownReplacement(tr, text, m.from, m.to)
        }
        view.dispatch(tr)
        applySearch(view, opts)
      },
    }),
    [loading],
  )

  // 挂载完成（loading 变 false = Milkdown Created，编辑器此刻才可交互，用户不可能已输入）
  // → 序列化一次回给 App 当「已保存基线」。在可交互之前做，没有吞掉用户输入的窗口
  useEffect(() => {
    if (loading || readOnlyRef.current) return
    const view = getView()
    const instance = getInstance()
    if (!view || !instance) return
    try {
      const out = serializeDocMarkdown(instance, view.state.doc)
      void Promise.resolve(out)
        .then((md) => onReadyRef.current?.(md, !userInputRef.current))
        .catch(() => {
          // 序列化失败不致命：基线维持原文本，守卫最多多弹一次确认（安全方向）
        })
    } catch {
      // 序列化失败不致命：基线维持原文本，守卫最多多弹一次确认（安全方向）
    }
  }, [loading]) // eslint-disable-line react-hooks/exhaustive-deps

  // 只读预览：App 的 content（源码编辑器 250ms 去抖回传）变化时把 markdown 解析后换进文档
  useEffect(() => {
    if (!readOnlyRef.current || loading) return
    const view = getView()
    const instance = getInstance()
    if (!view || !instance) return
    try {
      const src = previewSource ?? ''
      const doc = parseMarkdownSource(instance, src)
      if (doc.eq(view.state.doc)) return
      const tr = view.state.tr
        .replaceWith(0, view.state.doc.content.size, doc.content)
        .setMeta('addToHistory', false)
      view.dispatch(tr)
    } catch {
      // 解析失败保留上一次预览，不让整个预览区崩掉
    }
  }, [previewSource, loading]) // eslint-disable-line react-hooks/exhaustive-deps

  // 拼写检查：直接改 contenteditable 的 spellcheck 属性，不用重挂
  useEffect(() => {
    const view = getView()
    if (view) applySpellSettings(view.dom)
  }, [spellCheck, loading]) // eslint-disable-line react-hooks/exhaustive-deps

  // 文档目录变化（移动文件/首次保存）时刷新已渲染图片的地址
  useEffect(() => {
    const view = getView()
    if (!view) return
    for (const img of view.dom.querySelectorAll<HTMLImageElement>('img[data-md-src]')) {
      img.src = resolveImageDisplaySrc(img.dataset.mdSrc ?? '', docDir ?? null, resolveImage)
    }
  }, [docDir, resolveImage, loading]) // eslint-disable-line react-hooks/exhaustive-deps

  // 代码块配置只在编辑器创建时读（改了由 App 重挂编辑器生效）
  const codeLineNumbersRef = useRef(Boolean(codeLineNumbers))
  codeLineNumbersRef.current = Boolean(codeLineNumbers)
  const codeIndentRef = useRef(codeIndent ?? 4)
  codeIndentRef.current = codeIndent ?? 4
  // 语法开关只在编辑器创建时读（改了由 App 重挂编辑器生效）
  const syntaxRef = useRef<SyntaxSwitches>({ highlight: false, subscript: false, superscript: false, math: false, diagram: true })
  syntaxRef.current = syntax ?? { highlight: false, subscript: false, superscript: false, math: false, diagram: true }

  // 从源码模式切回来：在 Markdown 光标偏移处插入哨兵再解析，哨兵在 ProseMirror 的位置就是目标位置；
  // 解析失败/哨兵被语法吞掉时退回「光标前那个词」的近似定位
  useEffect(() => {
    if (loading || initialCaret == null || readOnlyRef.current) return
    const view = getView()
    const instance = getInstance()
    if (!view) return
    let cancelled = false
    const applyFallback = () => {
      const key = wordAt(defaultValue, initialCaret)
      if (!key) return
      const hits: number[] = []
      view.state.doc.descendants((node, pos) => {
        if (hits.length) return false
        if (!node.isText) return true
        const i = node.text?.indexOf(key) ?? -1
        if (i >= 0) hits.push(pos + i + key.length)
        return true
      })
      if (hits.length) {
        view.dispatch(
          view.state.tr
            .setSelection(TextSelection.create(view.state.doc, Math.min(hits[0], view.state.doc.content.size)))
            .scrollIntoView(),
        )
      }
    }
    void (async () => {
      if (instance && initialCaret >= 0) {
        const clamped = Math.min(initialCaret, defaultValue.length)
        const marker = `\u2063INKMARK_CARET_${Date.now()}_${Math.floor(Math.random() * 1e6)}\u2063`
        const marked = defaultValue.slice(0, clamped) + marker + defaultValue.slice(clamped)
        try {
          const parsed = parseMarkdownSource(instance, marked)
          let pos: number | null = null
          parsed.descendants((node, p) => {
            if (pos !== null) return false
            if (!node.isText) return true
            const i = node.text?.indexOf(marker) ?? -1
            if (i >= 0) pos = p + i
            return true
          })
          if (!cancelled && pos !== null && pos <= view.state.doc.content.size) {
            const $pos = view.state.doc.resolve(pos)
            // 哨兵解析出的位置必须落在行内内容上（文档以列表/引用开头时哨兵会让首块解析成段落，位置可能落在块边界）
            if ($pos.parent.inlineContent) {
              view.dispatch(
                view.state.tr
                  .setSelection(TextSelection.create(view.state.doc, pos))
                  .scrollIntoView(),
              )
              view.focus()
              return
            }
          }
        } catch (e) {
          console.warn('exact reverse caret mapping failed, falling back', e)
        }
      }
      if (!cancelled) {
        applyFallback()
        view.focus()
      }
    })()
    return () => {
      cancelled = true
    }
  }, [loading, initialCaret, defaultValue])

  // 偏好设置变化（不重挂编辑器的交互类设置）：发一个空事务让 assist 插件立即重算
  useEffect(() => {
    const un = subscribeSettings(() => {
      const view = getView()
      if (view) {
        applySpellSettings(view.dom)
        view.dispatch(view.state.tr.setMeta(assistRefreshKey, true))
      }
    })
    return un
  }, [loading]) // eslint-disable-line react-hooks/exhaustive-deps

  // 打字机模式：开关状态用 ref 给插件读（插件只在挂载时建一次）
  const typewriterRef = useRef(false)
  typewriterRef.current = Boolean(typewriter)
  const focusModeRef = useRef(false)
  focusModeRef.current = Boolean(focusMode)

  // 专注模式开关变化时强制重算装饰（decorations 只在事务后重算）
  useEffect(() => {
    const view = getView()
    if (view) view.dispatch(view.state.tr.setMeta(focusKey, true))
  }, [focusMode, loading]) // eslint-disable-line react-hooks/exhaustive-deps

  // 打字机模式开关变化时立即居中一次（插件只在选区/文档变化时触发）
  useEffect(() => {
    if (!typewriter) return
    const view = getView()
    if (view) centerTypewriterCaret(view)
  }, [typewriter, loading]) // eslint-disable-line react-hooks/exhaustive-deps

  useEditor((root) => {
    const sw = syntaxRef.current
    let builder = Editor.make()
      .config((ctx) => {
        ctx.set(rootCtx, root)
        const initial = preprocessImageSizeSyntax(
          getSettings().markdown.unicodePunctuation
            ? preprocessUnicodePunctuation(defaultValue)
            : defaultValue,
        )
        ctx.set(defaultValueCtx, initial)
        // 只读预览：ProseMirror 从一开始就不可编辑（否则会先可编辑一帧再被关掉）
        ctx.update(editorViewOptionsCtx, (prev) => ({
          ...prev,
          editable: () => !readOnlyRef.current,
        }))
        // 代码块：CodeMirror 内编辑 + 语法高亮（语言懒加载，用到才进包）
        ctx.update(codeBlockConfig.key, (prev) => ({
          ...prev,
          copyText: t('复制'), // Typora locale 的 Copy；图标在 CSS 里隐藏（用户要求按钮只显示文字）
          languages: [...languages],
          extensions: [
            ...prev.extensions,
            syntaxHighlighting(inkmarkHighlightStyle, { fallback: true }),
            // 括号自动配对（偏好设置 → 编辑器 → 自动补全括号和引号）
            ...(getSettings().editor.autoPairBrackets ? [closeBrackets()] : []),
            indentUnit.of(' '.repeat(codeIndentRef.current)),
            ...(getSettings().editor.codeWrap ? [CMView.lineWrapping] : []),
            ...(codeLineNumbersRef.current ? [lineNumbers()] : []),
          ],
        }))
        // 粘贴图片：落盘到 assets/ 并插入相对路径引用
        ctx.update(uploadConfig.key, (prev) => ({
          ...prev,
          uploader: async (files, schema) => {
            const nodes = []
            for (const file of files) {
              if (!file.type.startsWith('image/')) continue
              const src = await onImageRef.current?.(file)
              if (!src) continue
              nodes.push(
                schema.nodes.image.create({ src, alt: file.name || 'image' }),
              )
            }
            return nodes
          },
        }))
      })
    // 输入即时转换的规则要在 gfm 之前注册：下标规则必须抢到单波浪线
    // （删除线的输入规则 ~{1,2} 连单个 ~ 也吃，先注册先赢）
    if (sw.highlight) builder = builder.use(highlightInputRule)
    if (sw.subscript) builder = builder.use(subscriptInputRule)
    if (sw.superscript) builder = builder.use(superscriptInputRule)
    // SAFETY: preset 把 $remark 元组 [plugin, options] 展平后放进 gfm 数组，数组里是元组成员而不是
    // 元组对象本身；这里按成员身份过滤（按元组对象比较会漏掉，导致 remark-gfm 仍被注册、~x~ 被删掉）
    const remarkGfmParts = new Set<unknown>(remarkGFMPlugin as unknown as unknown[])
    const gfmPlugins = gfm.filter((plugin) => !remarkGfmParts.has(plugin as unknown))
    builder = builder
      .use(commonmark)
      // 去掉 remark-gfm 预设插件：GFM 改由 remarkSyntax 里的受控注册（能按 autoLink 开关决定是否启用自动链接）
      .use(gfmPlugins)
    // Markdown 扩展语法（Typora 偏好设置的开关）：remark 插件必须在 gfm 之后注册
    // （下标要把 GFM 的单波浪线删除线换掉），schema/view 顺序无所谓
    // remarkSyntax 永远注册：里面的 GFM 单波浪线补丁无条件生效（不关，~2~ 会被
    // GFM 抢走并在保存时归一成 ~~2~~）；高亮/公式等扩展的注册在插件内部按开关走
    builder = builder
      .use(sizedImageSchema)
      .use(remarkSyntax(sw))
      .use(metaBlockSchema)
      .use(metaBlockView)
      .use(underlineSchema)
      .use(linkReferenceSchema)
      .use(linkReferenceView)
      .use(linkDefinitionSchema)
      .use(linkDefinitionView)
      .use(tocSchema)
      .use(tocView)
      .use(footnoteReferenceView)
      .use(footnoteDefinitionView)
    if (sw.highlight) builder = builder.use(highlightSchema)
    if (sw.subscript) builder = builder.use(subscriptSchema)
    if (sw.superscript) builder = builder.use(superscriptSchema)
    // 块级公式与「内联公式」开关解耦：公式块菜单在默认关闭 inlineMath 时也必须可用
    builder = builder.use(mathBlockSchema).use(mathBlockView)
    if (sw.math) {
      builder = builder.use(mathInlineSchema).use(mathInlineView)
    }
    if (sw.diagram) builder = builder.use(mermaidPlugin)
    builder = builder.use(imageViewPlugin(docDirRef, resolveImageRef))
    builder = builder
      .use(alertPlugin)
      .use(alertGuardPlugin)
      .use(showLineBreaksPlugin)
      .use(renderSmartPunctuationPlugin)
      .use(grammarCheckPlugin)
    // 只读预览不挂编辑辅助插件（斜杠菜单/表情补全/格式条/语法提示）
    if (!readOnlyRef.current) {
      builder = builder
        .use(inputAssistPlugin)
        .use(syntaxHintsPlugin())
        .use(bubbleMenuPlugin())
        .use(slashMenuPlugin(execRef))
        .use(emojiAutocompletePlugin())
        .use(
          copyMarkdownPlugin(() => {
            const instance = getInstance()
            if (!instance) return null
            return (doc: PMNode) => serializeDocMarkdown(instance, doc)
          }),
        )
    }
    return builder
      .use(taskCheckboxPlugin)
      .use(searchPlugin)
      .use(focusPlugin(focusModeRef))
      .use(changeNotifyPlugin(notifyDocChanged, onSelRef, markUserInputRef))
      .use(typewriterPlugin(typewriterRef))
      .use(history)
      .use(codeBlockComponent)
      .use(upload)
  })
  // id="write"：内容层与主题 CSS 的全部排版都挂在 #write 上（选择器是 #write xxx 后代形式），同 Typora 的内容根。
  // .write-scroll 是真正的滚动容器：卡片 #write overflow:hidden + 圆角先把滚动条裁进卡片里（滚动条顶不超出圆角），
  // 内层再留出 --card-radius 的顶部边（见 App.css .write-scroll margin-top）。
  return (
    <div id="write" className={readOnly ? 'preview-readonly' : undefined}>
      <div className="write-scroll">
        <Milkdown />
      </div>
    </div>
  )
}

export function MarkdownEditor(props: MarkdownEditorProps) {
  return (
    <MilkdownProvider>
      <EditorInner {...props} />
    </MilkdownProvider>
  )
}
