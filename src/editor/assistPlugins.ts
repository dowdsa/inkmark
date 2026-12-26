/**
 * 偏好设置 → 编辑器 / Markdown 的交互类功能（ProseMirror 插件层）：
 *   - 选中文字时显示格式条（bubbleMenu）
 *   - 光标附近显示 Markdown 标记（syntaxHints）
 *   - 斜杠菜单（slashMenu）
 *   - 表情自动补全（emojiAutocomplete）
 *   - 复制时以 Markdown 源码作为纯文本（copyAsMarkdown）
 * 每个 update 都重新读 getSettings()，设置面板改动后立即生效（不需要重挂编辑器）。
 */
import { Plugin, PluginKey } from '@milkdown/kit/prose/state'
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view'
import type { EditorView } from '@milkdown/kit/prose/view'
import type { Node as PMNode } from '@milkdown/kit/prose/model'
import { $prose } from '@milkdown/kit/utils'
import { isImeComposing } from '../ime.ts'
import { getSettings } from '../settings.ts'
import { t } from '../i18n.ts'
import { EMOJI_SHORTCODES } from './emojiShortcodes.ts'

export const assistRefreshKey = new PluginKey('inkmarkAssistRefresh')

interface CompletionEntry {
  id: string
  label: string
  detail?: string
  apply: (view: EditorView) => void
}

function placePopup(el: HTMLElement, rect: { left: number; top: number; bottom: number }) {
  // 编辑器重挂/隐藏时 coordsAtPos 可能给出 NaN，直接写 style 会触发浏览器报错
  if (![rect.left, rect.top, rect.bottom].every(Number.isFinite)) {
    el.hidden = true
    return
  }
  el.hidden = false
  const w = el.offsetWidth
  const h = el.offsetHeight
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - w - 8))
  let top = rect.bottom + 6
  if (top + h > window.innerHeight - 8) top = Math.max(8, rect.top - h - 6)
  el.style.left = `${left}px`
  el.style.top = `${top}px`
}

class CompletionPopup {
  private el: HTMLDivElement
  entries: CompletionEntry[] = []
  active = 0
  visible = false

  constructor(className: string) {
    this.el = document.createElement('div')
    this.el.className = `inkmark-completion-popup ${className}`
    this.el.hidden = true
    this.el.setAttribute('role', 'listbox')
    document.body.appendChild(this.el)
  }

  private choose(view: EditorView, idx: number) {
    const e = this.entries[idx]
    if (!e) return
    this.hide()
    e.apply(view)
    view.focus()
  }

  reposition(rect: { left: number; top: number; bottom: number }) {
    if (!this.visible) return
    placePopup(this.el, rect)
  }

  render(view: EditorView, entries: CompletionEntry[], active: number, rect: { left: number; top: number; bottom: number }) {
    this.entries = entries
    this.active = Math.max(0, Math.min(active, entries.length - 1))
    this.el.replaceChildren()
    entries.forEach((entry, i) => {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = `completion-item${i === this.active ? ' active' : ''}`
      btn.setAttribute('role', 'option')
      btn.setAttribute('aria-selected', String(i === this.active))
      const label = document.createElement('span')
      label.className = 'completion-label'
      label.textContent = entry.label
      btn.appendChild(label)
      if (entry.detail) {
        const detail = document.createElement('span')
        detail.className = 'completion-detail'
        detail.textContent = entry.detail
        btn.appendChild(detail)
      }
      btn.addEventListener('mousedown', (e) => {
        e.preventDefault()
        // 保持编辑区选区，click 时再落实；直接在这里选也可以，但让 click 统一处理
      })
      btn.addEventListener('click', (e) => {
        e.preventDefault()
        this.choose(view, i)
      })
      this.el.appendChild(btn)
    })
    this.visible = true
    placePopup(this.el, rect)
  }

  move(delta: number) {
    if (!this.entries.length) return
    this.active = (this.active + delta + this.entries.length) % this.entries.length
    const nodes = this.el.querySelectorAll<HTMLButtonElement>('.completion-item')
    nodes.forEach((n, i) => {
      n.classList.toggle('active', i === this.active)
      n.setAttribute('aria-selected', String(i === this.active))
    })
    nodes[this.active]?.scrollIntoView({ block: 'nearest' })
  }

  hide() {
    this.visible = false
    this.entries = []
    this.el.hidden = true
    this.el.replaceChildren()
  }

  destroy() {
    this.el.remove()
  }
}

interface CompletionResult {
  from: number
  to: number
  query: string
  entries: CompletionEntry[]
}

function makeCompletionPlugin(opts: {
  key: string
  className: string
  find: (view: EditorView) => CompletionResult | null
}) {
  return $prose(() => {
    const popup = new CompletionPopup(opts.className)
    let signature = ''
    let renderedRect = ''
    let active = 0
    let dismissed = false
    const clearPopup = () => {
      signature = ''
      renderedRect = ''
      popup.hide()
    }
    const refresh = (view: EditorView) => {
      if (dismissed || !view.hasFocus() || view.composing) {
        clearPopup()
        return
      }
      const res = opts.find(view)
      if (!res || !res.entries.length) {
        clearPopup()
        return
      }
      const sig = `${res.from}:${res.to}:${res.query}:${res.entries.map((e) => e.id).join(',')}`
      const rect = view.coordsAtPos(view.state.selection.from)
      const rectSig = `${Math.round(rect.left)}:${Math.round(rect.top)}:${Math.round(rect.bottom)}`
      if (sig !== signature) {
        signature = sig
        renderedRect = rectSig
        active = 0
        popup.render(view, res.entries, active, rect)
        return
      }
      if (rectSig !== renderedRect) {
        renderedRect = rectSig
        popup.reposition(rect)
      }
    }
    return new Plugin({
      key: new PluginKey(opts.key),
      props: {
        handleKeyDown(view, e) {
          if (!popup.visible) return false
          if (isImeComposing(e)) return false
          const entries = popup.entries
          if (!entries.length) return false
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            active = (active + 1) % entries.length
            popup.move(1)
            return true
          }
          if (e.key === 'ArrowUp') {
            e.preventDefault()
            active = (active - 1 + entries.length) % entries.length
            popup.move(-1)
            return true
          }
          if (e.key === 'Enter' || e.key === 'Tab') {
            e.preventDefault()
            const entry = entries[active]
            popup.hide()
            if (entry) entry.apply(view)
            view.focus()
            return true
          }
          if (e.key === 'Escape') {
            e.preventDefault()
            popup.hide()
            return true
          }
          return false
        },
        handleDOMEvents: {
          blur() {
            dismissed = true
            clearPopup()
            return false
          },
          focus(view) {
            dismissed = false
            refresh(view)
            return false
          },
        },
      },
      view(view) {
        const onScroll = () => {
          if (popup.visible) refresh(view)
        }
        window.addEventListener('scroll', onScroll, true)
        window.addEventListener('resize', onScroll)
        return {
          update(v) {
            refresh(v)
          },
          destroy() {
            window.removeEventListener('scroll', onScroll, true)
            window.removeEventListener('resize', onScroll)
            popup.destroy()
          },
        }
      },
    })
  })
}

const EMOJI_KEYS = Object.keys(EMOJI_SHORTCODES)
const emojiQueryCache = new Map<string, string[]>()

function emojiCandidates(query: string): string[] {
  const cached = emojiQueryCache.get(query)
  if (cached) return cached
  const keys = EMOJI_KEYS.filter((k) => k.startsWith(query) || k.includes(query))
    .sort(
      (a, b) =>
        Number(b.startsWith(query)) - Number(a.startsWith(query)) ||
        a.length - b.length ||
        a.localeCompare(b),
    )
    .slice(0, 8)
  if (emojiQueryCache.size >= 64) {
    const oldest = emojiQueryCache.keys().next().value
    if (oldest !== undefined) emojiQueryCache.delete(oldest)
  }
  emojiQueryCache.set(query, keys)
  return keys
}

const SLASH_ITEMS: { id: string; label: string; detail?: string; keys: string }[] = [
  { id: 'paragraph', label: '正文', detail: 'Text', keys: 'text paragraph zhengwen' },
  { id: 'heading-1', label: '标题 1', detail: '#', keys: 'h1 heading title biaoti' },
  { id: 'heading-2', label: '标题 2', detail: '##', keys: 'h2 heading title biaoti' },
  { id: 'heading-3', label: '标题 3', detail: '###', keys: 'h3 heading title biaoti' },
  { id: 'bullet-list', label: '无序列表', detail: '-', keys: 'ul bullet list liebiao' },
  { id: 'ordered-list', label: '有序列表', detail: '1.', keys: 'ol ordered list liebiao' },
  { id: 'blockquote', label: '引用', detail: '>', keys: 'quote blockquote yinyong' },
  { id: 'code-block', label: '代码块', detail: '```', keys: 'code block daimakuai' },
  { id: 'table', label: '表格', detail: 'table', keys: 'table biaoge' },
  { id: 'hr', label: '分割线', detail: '---', keys: 'hr line fengexian' },
]

/** 斜杠菜单：空段落/行首输入 / 唤起插入菜单，调用 App 同一个菜单命令分发 */
export function slashMenuPlugin(runCommand: { current: ((id: string) => void) | null }) {
  return makeCompletionPlugin({
    key: 'inkmarkSlashMenu',
    className: 'slash-menu-popup',
    find(view) {
      if (!getSettings().editor.slashMenu) return null
      const sel = view.state.selection
      if (!sel.empty) return null
      const $head = sel.$head
      const parent = $head.parent
      if (!parent.isTextblock || parent.type.name === 'code_block') return null
      const text = view.state.doc.textBetween($head.start(), $head.pos, '\n')
      const m = /(?:^|\s)\/([^\s/]*)$/.exec(text)
      if (!m) return null
      const query = m[1].toLowerCase()
      const from = $head.pos - (query.length + 1)
      const items = SLASH_ITEMS.filter(
        (it) =>
          !query ||
          t(it.label).toLowerCase().includes(query) ||
          it.label.toLowerCase().includes(query) ||
          it.keys.includes(query),
      )
      return {
        from,
        to: $head.pos,
        query,
        entries: items.map((it) => ({
          id: it.id,
          label: t(it.label),
          detail: it.detail,
          apply(v) {
            v.dispatch(v.state.tr.delete(from, $head.pos))
            runCommand.current?.(it.id)
          },
        })),
      }
    },
  })
}

/** 表情自动补全：输入 :smile 显示候选，回车/点击插入 😄 */
export function emojiAutocompletePlugin() {
  return makeCompletionPlugin({
    key: 'inkmarkEmojiAutocomplete',
    className: 'emoji-autocomplete-popup',
    find(view) {
      if (!getSettings().editor.emojiAutocomplete) return null
      const sel = view.state.selection
      if (!sel.empty) return null
      const $head = sel.$head
      const parent = $head.parent
      if (!parent.isTextblock || parent.type.name === 'code_block') return null
      if ($head.marks().some((m) => m.type.name === 'inlineCode')) return null
      const text = view.state.doc.textBetween($head.start(), $head.pos, '\n')
      const m = /:([a-z0-9_+-]{1,30})$/i.exec(text)
      if (!m) return null
      const query = m[1].toLowerCase()
      const keys = emojiCandidates(query)
      if (!keys.length) return null
      const from = $head.pos - (query.length + 1)
      return {
        from,
        to: $head.pos,
        query,
        entries: keys.map((k) => ({
          id: k,
          label: `:${k}:`,
          detail: EMOJI_SHORTCODES[k],
          apply(v) {
            v.dispatch(v.state.tr.insertText(EMOJI_SHORTCODES[k], from, $head.pos))
          },
        })),
      }
    },
  })
}

const HINT_MARKS: Record<string, [string, string]> = {
  strong: ['**', '**'],
  emphasis: ['*', '*'],
  strike_through: ['~~', '~~'],
  strikethrough: ['~~', '~~'],
  inlineCode: ['`', '`'],
  mark: ['==', '=='],
  subscript: ['~', '~'],
  superscript: ['^', '^'],
}

function hintEl(text: string): HTMLElement {
  const span = document.createElement('span')
  span.className = 'md-syntax-hint'
  span.setAttribute('contenteditable', 'false')
  span.setAttribute('aria-hidden', 'true')
  span.textContent = text
  return span
}

/** 光标附近显示 Markdown 标记（只加 decoration，不进入文档内容） */
export function syntaxHintsPlugin() {
  return $prose(
    () =>
      new Plugin({
        key: new PluginKey('inkmarkSyntaxHints'),
        props: {
          decorations(state) {
            if (!getSettings().editor.syntaxHints) return null
            const sel = state.selection
            if (!sel.empty) return null
            const $pos = sel.$from
            const parent = $pos.parent
            if (!parent.isTextblock || parent.type.name === 'code_block') return null
            const start = $pos.start()
            const cursor = sel.from
            const decos: Decoration[] = []
            if (parent.type.name === 'heading') {
              const level = Math.max(1, Math.min(6, Number(parent.attrs.level ?? 1)))
              decos.push(
                Decoration.widget(start, () => hintEl(`${'#'.repeat(level)} `), {
                  side: -1,
                  key: `hint-heading-${start}-${level}`,
                  ignoreSelection: true,
                }),
              )
            }
            const active = $pos.marks()
            for (const mark of active) {
              const markName = mark.type.name
              let open = ''
              let close = ''
              if (markName === 'link') {
                open = '['
                const href = String(mark.attrs.href ?? '')
                close = `](${href.length > 48 ? `${href.slice(0, 47)}…` : href})`
              } else if (HINT_MARKS[markName]) {
                ;[open, close] = HINT_MARKS[markName]
              } else {
                continue
              }
              let compStart = -1
              let compEnd = -1
              let found: [number, number] | null = null
              parent.forEach((child, offset) => {
                const s = start + offset
                const e = s + child.nodeSize
                if (child.isText && mark.isInSet(child.marks)) {
                  if (compStart < 0) {
                    compStart = s
                    compEnd = e
                  } else if (s === compEnd) {
                    compEnd = e
                  } else {
                    if (compStart <= cursor && cursor <= compEnd) found = [compStart, compEnd]
                    compStart = s
                    compEnd = e
                  }
                } else if (compStart >= 0) {
                  if (compStart <= cursor && cursor <= compEnd) found = [compStart, compEnd]
                  compStart = -1
                  compEnd = -1
                }
              })
              if (compStart >= 0 && compStart <= cursor && cursor <= compEnd) {
                found = [compStart, compEnd]
              }
              if (!found) continue
              const [a, b] = found as [number, number]
              decos.push(
                Decoration.widget(a, () => hintEl(open), {
                  side: -1,
                  key: `hint-open-${markName}-${a}`,
                  ignoreSelection: true,
                }),
                  Decoration.widget(b, () => hintEl(close), {
                    side: 1,
                    key: `hint-close-${markName}-${b}-${close}`,
                    ignoreSelection: true,
                  }),
              )
            }
            return decos.length ? DecorationSet.create(state.doc, decos) : null
          },
        },
      }),
  )
}

const BUBBLE_BUTTONS: { mark: string; text: string; title: string }[] = [
  { mark: 'strong', text: 'B', title: '粗体 (Ctrl+B)' },
  { mark: 'emphasis', text: 'I', title: '斜体 (Ctrl+I)' },
  { mark: 'strike_through', text: 'S', title: '删除线' },
  { mark: 'inlineCode', text: '</>', title: '行内代码' },
  { mark: 'mark', text: '==', title: '高亮' },
]

/** 选中文字时显示格式条（固定在选区上方；点击不丢选区） */
export function bubbleMenuPlugin() {
  return $prose(() => {
    // 每个编辑器实例独立维护收起标记：分栏时一个编辑器失焦/点外部不能影响另一个的格式条；
    // 新挂载的编辑器初始收起，必须等用户再次在本编辑器内按下鼠标或键盘才恢复。
    let bubbleSuppressed = true
    let panel: HTMLDivElement | null = null
    let currentView: EditorView | null = null
    let buttons: HTMLButtonElement[] = []
    const ensurePanel = (view: EditorView) => {
      if (panel) return panel
      panel = document.createElement('div')
      panel.className = 'inkmark-bubble-menu'
      panel.setAttribute('role', 'toolbar')
      panel.setAttribute('aria-label', t('格式'))
      panel.hidden = true
      for (const b of BUBBLE_BUTTONS) {
        if (!view.state.schema.marks[b.mark]) continue
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.textContent = b.text
        btn.title = t(b.title)
        btn.dataset.mark = b.mark
        btn.addEventListener('mousedown', (e) => e.preventDefault())
        btn.addEventListener('click', (e) => {
          e.preventDefault()
          const v = currentView
          const markType = v?.state.schema.marks[b.mark]
          if (!v || !markType) return
          const { from, to } = v.state.selection
          if (from === to) return
          const tr = v.state.tr
          if (v.state.doc.rangeHasMark(from, to, markType)) tr.removeMark(from, to, markType)
          else tr.addMark(from, to, markType.create())
          v.dispatch(tr)
          v.focus()
          refresh(v)
        })
        panel.appendChild(btn)
        buttons.push(btn)
      }
      document.body.appendChild(panel)
      return panel
    }
    const refresh = (view: EditorView) => {
      const el = ensurePanel(view)
      const sel = view.state.selection
      const enabled = getSettings().editor.bubbleMenu
      const show =
        enabled &&
        !bubbleSuppressed &&
        !sel.empty &&
        view.hasFocus() &&
        sel.$from.parent.type.name !== 'code_block'
      if (!show) {
        el.hidden = true
        return
      }
      for (const btn of buttons) {
        const markType = view.state.schema.marks[btn.dataset.mark ?? '']
        if (!markType) continue
        btn.classList.toggle('active', view.state.doc.rangeHasMark(sel.from, sel.to, markType))
      }
      const a = view.coordsAtPos(sel.from)
      const b = view.coordsAtPos(sel.to)
      if (![a.left, a.top, a.bottom, b.left, b.top, b.bottom].every(Number.isFinite)) {
        el.hidden = true
        return
      }
      el.style.left = `${(a.left + b.left) / 2}px`
      el.style.top = `${Math.min(a.top, b.top) - 42}px`
      el.hidden = false
      const w = el.offsetWidth
      const left = Math.max(8, Math.min((a.left + b.left) / 2 - w / 2, window.innerWidth - w - 8))
      let top = Math.min(a.top, b.top) - 42
      if (top < 8) top = Math.max(a.bottom, b.bottom) + 8
      el.style.left = `${left}px`
      el.style.top = `${top}px`
    }
    return new Plugin({
      key: new PluginKey('inkmarkBubbleMenu'),
      view(view) {
        currentView = view
        const onScroll = () => {
          if (currentView) refresh(currentView)
        }
        const hide = () => {
          if (panel) panel.hidden = true
        }
        const onEditorBlur = () => {
          bubbleSuppressed = true
          hide()
        }
        const onEditorFocus = () => {
          if (currentView) refresh(currentView)
        }
        const onEditorInteraction = () => {
          bubbleSuppressed = false
        }
        const onOutsidePointerDown = (event: PointerEvent) => {
          const target = event.target
          if (!(target instanceof Node)) return
          if (view.dom.contains(target)) return
          if (panel && panel.contains(target)) return
          bubbleSuppressed = true
          hide()
        }
        view.dom.addEventListener('blur', onEditorBlur)
        view.dom.addEventListener('focus', onEditorFocus)
        view.dom.addEventListener('pointerdown', onEditorInteraction)
        view.dom.addEventListener('keydown', onEditorInteraction)
        document.addEventListener('pointerdown', onOutsidePointerDown, true)
        window.addEventListener('scroll', onScroll, true)
        window.addEventListener('resize', onScroll)
        return {
          update(v) {
            currentView = v
            refresh(v)
          },
          destroy() {
            window.removeEventListener('scroll', onScroll, true)
            window.removeEventListener('resize', onScroll)
            document.removeEventListener('pointerdown', onOutsidePointerDown, true)
            view.dom.removeEventListener('blur', onEditorBlur)
            view.dom.removeEventListener('focus', onEditorFocus)
            view.dom.removeEventListener('pointerdown', onEditorInteraction)
            view.dom.removeEventListener('keydown', onEditorInteraction)
            bubbleSuppressed = true
            panel?.remove()
            panel = null
            buttons = []
            currentView = null
          },
        }
      },
    })
  })
}

/** 复制时以 Markdown 源码作为纯文本（富文本粘贴仍保留 HTML） */
export function copyMarkdownPlugin(
  getSerializer: () => ((doc: PMNode) => string | Promise<string>) | null,
) {
  return $prose(
    () =>
      new Plugin({
        key: new PluginKey('inkmarkCopyMarkdown'),
        props: {
          handleDOMEvents: {
            copy(view, event) {
              if (!getSettings().editor.copyAsMarkdown) return false
              const sel = view.state.selection
              if (sel.empty) return false
              const serializer = getSerializer()
              if (!serializer) return false
              const slice = sel.content()
              if (!slice.content.size) return false
              const schema = view.state.schema
              const content = slice.content.firstChild?.isBlock
                ? slice.content
                : schema.nodes.paragraph.create(null, slice.content)
              const temp = schema.topNodeType.createAndFill(null, content)
              if (!temp) return false
              try {
                const out = serializer(temp)
                const serializedHtml = () => {
                  const { dom } = view.serializeForClipboard(slice)
                  const box = document.createElement('div')
                  box.appendChild(dom)
                  return box.innerHTML
                }
                const apply = (md: string) => {
                  event.clipboardData?.setData('text/plain', md)
                  event.clipboardData?.setData('text/html', serializedHtml())
                  event.preventDefault()
                }
                if (typeof out === 'string') {
                  apply(out)
                  return true
                }
                // serializer 返回 Promise 时不取消默认复制（先保住系统默认的富文本复制，
                // Clipboard API 不可用/失败时用户仍有内容）；解析完成后尽量同时写入 Markdown 纯文本与 HTML
                const html = serializedHtml()
                void Promise.resolve(out)
                  .then((md) => {
                    const clipboard = navigator.clipboard
                    if (!clipboard) return
                    if (typeof ClipboardItem !== 'undefined' && typeof clipboard.write === 'function') {
                      const item = new ClipboardItem({
                        'text/plain': new Blob([md], { type: 'text/plain' }),
                        'text/html': new Blob([html], { type: 'text/html' }),
                      })
                      return clipboard.write([item]).catch(() => clipboard.writeText(md).catch(() => {}))
                    }
                    return clipboard.writeText(md).catch(() => {})
                  })
                  .catch(() => {})
                return false
              } catch {
                return false
              }
            },
          },
        },
      }),
  )
}
