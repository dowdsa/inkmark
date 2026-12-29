/**
 * 段落菜单的结构类语法（不随偏好设置「Markdown 扩展语法」开关关闭）：
 * - `linkReferenceSchema`：引用链接 `[文字][label]`（mdast `linkReference` ↔ PM `link_reference` mark）
 * - `linkDefinitionSchema`：引用链接定义 `[label]: url`（mdast `link_definition` ↔ PM `link_definition` 块节点，
 *   渲染为可直接编辑 label / url 两个输入框的卡片；必须独立于 CommonMark `definition` 存在，因为 Milkdown
 *   commonmark 自带的 `remarkInlineLinks` 会把 `definition` 节点删掉）
 * - `tocSchema`：内容目录 `[TOC]`（mdast `toc` ↔ PM `toc` 块节点，渲染实时标题列表，点击条目跳到对应标题）
 */
import { $markSchema, $nodeSchema, $view } from '@milkdown/kit/utils'
import { footnoteDefinitionSchema, footnoteReferenceSchema } from '@milkdown/kit/preset/gfm'
import type { Mark, MarkType, Node as PMNode, NodeType } from '@milkdown/kit/prose/model'
import { TextSelection } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'
import type { MarkdownNode, ParserState, SerializerState } from '@milkdown/kit/transformer'
import { t } from '../i18n.ts'

/** 下划线 `<u>x</u>` → <u>（Typora 的原始语法，mdast 层由 transformUnderline 转出 underline 节点） */
export const underlineSchema = $markSchema('underline', () => ({
  inclusive: false,
  parseDOM: [{ tag: 'u' }],
  toDOM: () => ['u', 0] as const,
  parseMarkdown: {
    match: (node: { type: string }) => node.type === 'underline',
    runner: (state: ParserState, node: MarkdownNode, markType: MarkType) => {
      state.openMark(markType)
      state.next(node.children)
      state.closeMark(markType)
    },
  },
  toMarkdown: {
    match: (mark: Mark) => mark.type.name === 'underline',
    runner: (state: SerializerState, mark: Mark) => {
      state.withMark(mark, 'underline')
    },
  },
}))

function stringField(value: unknown, key: string, fallback: string): string {
  if (!value || typeof value !== 'object') return fallback
  const v = (value as Record<string, unknown>)[key]
  return typeof v === 'string' && v ? v : fallback
}

export const linkReferenceSchema = $markSchema('link_reference', () => ({
  inclusive: false,
  attrs: { label: { default: 'ref' } },
  parseDOM: [
    {
      tag: 'span[data-link-reference]',
      getAttrs: (dom) => ({
        label: (dom as HTMLElement).getAttribute('data-link-reference') || 'ref',
      }),
    },
  ],
  toDOM: (node) => [
    'span',
    {
      'data-link-reference': String(node.attrs.label ?? 'ref'),
      class: 'inkmark-link-reference',
    },
    0,
  ] as const,
  parseMarkdown: {
    match: (node: { type: string }) => node.type === 'linkReference',
    runner: (state: ParserState, node: MarkdownNode, markType: MarkType) => {
      state.openMark(markType, {
        label: stringField(node, 'label', stringField(node, 'identifier', 'ref')),
      })
      state.next(node.children)
      state.closeMark(markType)
    },
  },
  toMarkdown: {
    match: (mark: Mark) => mark.type.name === 'link_reference',
    runner: (state: SerializerState, mark: Mark) => {
      const label = String(mark.attrs.label ?? 'ref')
      state.withMark(mark, 'linkReference', undefined, {
        label,
        identifier: label,
        referenceType: 'full',
      })
    },
  },
}))

/** 在文档顶层找到某个 label 对应的引用定义（CommonMark 标识符不区分大小写） */
function findDefinitionByLabel(doc: PMNode, label: string): { pos: number; node: PMNode } | null {
  const target = label.trim().toLowerCase()
  if (!target) return null
  let found: { pos: number; node: PMNode } | null = null
  doc.forEach((child, offset) => {
    if (found || child.type.name !== 'link_definition') return
    if (String(child.attrs.label ?? '').trim().toLowerCase() === target) {
      found = { pos: offset, node: child }
    }
  })
  return found
}

export const linkReferenceView = $view(linkReferenceSchema.mark, () => {
  return (mark: Mark, view: EditorView) => {
    const dom = document.createElement('span')
    dom.className = 'inkmark-link-reference'
    dom.setAttribute('data-link-reference', String(mark.attrs.label ?? 'ref'))
    const label = String(mark.attrs.label ?? 'ref')
    const def = findDefinitionByLabel(view.state.doc, label)
    dom.title = def
      ? String(def.node.attrs.url ?? '')
      : t('未找到引用定义 [{label}]', { label })
    dom.addEventListener('click', (e) => {
      if (!view.editable) return
      const found = findDefinitionByLabel(view.state.doc, label)
      if (!found) return
      e.preventDefault()
      e.stopPropagation()
      const tr = view.state.tr.setSelection(TextSelection.create(view.state.doc, found.pos + 1))
      view.dispatch(tr)
      view.focus()
      const targetDom = view.nodeDOM(found.pos) as HTMLElement | null
      targetDom?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
    })
    return { dom }
  }
})

export const linkDefinitionSchema = $nodeSchema('link_definition', () => ({
  group: 'block',
  atom: true,
  selectable: true,
  attrs: {
    label: { default: 'ref' },
    url: { default: '' },
  },
  parseDOM: [
    {
      tag: 'div[data-link-definition]',
      getAttrs: (dom) => ({
        label: (dom as HTMLElement).getAttribute('data-label') || 'ref',
        url: (dom as HTMLElement).getAttribute('data-url') ?? '',
      }),
    },
  ],
  toDOM: (node) => [
    'div',
    {
      'data-link-definition': '',
      'data-label': String(node.attrs.label ?? ''),
      'data-url': String(node.attrs.url ?? ''),
    },
  ],
  parseMarkdown: {
    match: (node: { type: string }) => node.type === 'link_definition',
    runner: (state: ParserState, node: MarkdownNode, type: NodeType) => {
      state.addNode(type, {
        label: stringField(node, 'label', 'ref'),
        url: String(node.url ?? ''),
      })
    },
  },
  toMarkdown: {
    match: (node: PMNode) => node.type.name === 'link_definition',
    runner: (state: SerializerState, node: PMNode) => {
      state.addNode('link_definition', undefined, undefined, {
        label: String(node.attrs.label ?? 'ref'),
        url: String(node.attrs.url ?? ''),
      })
    },
  },
}))

/** 光标跳到 `pos` 所在的下一块（或文档末尾新建段落） */
function focusOutsideBlock(view: EditorView, pos: number, dir: 1 | -1) {
  const doc = view.state.doc
  const after = dir === 1 ? pos + (view.state.doc.nodeAt(pos)?.nodeSize ?? 1) : pos
  const clamped = Math.max(0, Math.min(after, doc.content.size))
  const $pos = doc.resolve(clamped)
  const sel = TextSelection.near($pos, dir)
  view.dispatch(view.state.tr.setSelection(sel).scrollIntoView())
  view.focus()
}

export const linkDefinitionView = $view(linkDefinitionSchema.node, () => {
  return (initialNode: PMNode, view: EditorView, getPos: () => number | undefined) => {
    let node = initialNode
    const dom = document.createElement('div')
    dom.className = 'inkmark-link-definition'
    dom.setAttribute('data-link-definition', '')
    dom.setAttribute('data-label', String(node.attrs.label ?? ''))
    dom.setAttribute('data-url', String(node.attrs.url ?? ''))
    dom.contentEditable = 'false'

    const labelInput = document.createElement('input')
    labelInput.className = 'inkmark-link-definition-label'
    labelInput.setAttribute('aria-label', 'Reference label')
    labelInput.spellcheck = false

    const colon = document.createElement('span')
    colon.className = 'inkmark-link-definition-colon'
    colon.textContent = ']: '

    const openBracket = document.createElement('span')
    openBracket.className = 'inkmark-link-definition-bracket'
    openBracket.textContent = '['

    const urlInput = document.createElement('input')
    urlInput.className = 'inkmark-link-definition-url'
    urlInput.setAttribute('placeholder', 'https://')
    urlInput.setAttribute('aria-label', 'URL')
    urlInput.spellcheck = false

    const syncValues = () => {
      if (document.activeElement !== labelInput) labelInput.value = String(node.attrs.label ?? '')
      if (document.activeElement !== urlInput) urlInput.value = String(node.attrs.url ?? '')
      const labelWidth = Math.max(2, labelInput.value.length)
      labelInput.style.width = `${labelWidth}ch`
    }
    syncValues()

    const commit = () => {
      const pos = typeof getPos === 'function' ? getPos() : undefined
      if (typeof pos !== 'number') return
      const nextLabel = labelInput.value.trim() || 'ref'
      const nextUrl = urlInput.value.trim()
      if (nextLabel === String(node.attrs.label ?? '') && nextUrl === String(node.attrs.url ?? '')) return
      view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { label: nextLabel, url: nextUrl }))
    }

    labelInput.addEventListener('input', () => {
      labelInput.style.width = `${Math.max(2, labelInput.value.length)}ch`
      commit()
    })
    urlInput.addEventListener('input', commit)

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return
      const pos = typeof getPos === 'function' ? getPos() : undefined
      if (typeof pos !== 'number') return
      if (e.key === 'Enter') {
        e.preventDefault()
        commit()
        focusOutsideBlock(view, pos, 1)
      } else if (e.key === 'ArrowDown') {
        e.preventDefault()
        focusOutsideBlock(view, pos, 1)
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        focusOutsideBlock(view, pos, -1)
      } else if (e.key === 'Escape') {
        e.preventDefault()
        commit()
        view.focus()
      }
    }
    labelInput.addEventListener('keydown', onKeyDown)
    urlInput.addEventListener('keydown', onKeyDown)

    dom.append(openBracket, labelInput, colon, urlInput)

    return {
      dom,
      update(next: PMNode) {
        if (next.type.name !== node.type.name) return false
        node = next
        dom.setAttribute('data-label', String(next.attrs.label ?? ''))
        dom.setAttribute('data-url', String(next.attrs.url ?? ''))
        syncValues()
        return true
      },
      stopEvent(event: Event) {
        const target = event.target as HTMLElement | null
        return Boolean(target && (target === labelInput || target === urlInput || target.closest('input')))
      },
      ignoreMutation() {
        return true
      },
    }
  }
})

export const tocSchema = $nodeSchema('toc', () => ({
  group: 'block',
  atom: true,
  selectable: true,
  parseDOM: [{ tag: 'div[data-toc]' }],
  toDOM: () => ['div', { 'data-toc': '', class: 'inkmark-toc' }],
  parseMarkdown: {
    match: (node: { type: string }) => node.type === 'toc',
    runner: (state: ParserState, _node: MarkdownNode, type: NodeType) => {
      state.addNode(type)
    },
  },
  toMarkdown: {
    match: (node: PMNode) => node.type.name === 'toc',
    runner: (state: SerializerState) => {
      state.addNode('toc')
    },
  },
}))

export const tocView = $view(tocSchema.node, () => {
  return (initialNode: PMNode, view: EditorView) => {
    let node = initialNode
    const dom = document.createElement('div')
    dom.className = 'inkmark-toc'
    dom.setAttribute('data-toc', '')
    dom.contentEditable = 'false'

    const title = document.createElement('div')
    title.className = 'inkmark-toc-title'
    title.textContent = t('内容目录')

    const list = document.createElement('ul')
    list.className = 'inkmark-toc-list'
    dom.append(title, list)

    let lastSignature = ''
    const renderList = () => {
      const items: Array<{ pos: number; level: number; text: string }> = []
      view.state.doc.descendants((child, pos) => {
        if (child.type.name !== 'heading') return true
        items.push({ pos, level: Number(child.attrs.level ?? 1), text: child.textContent })
        return false
      })
      const signature = JSON.stringify(items)
      if (signature === lastSignature) return
      lastSignature = signature
      list.textContent = ''
      if (!items.length) {
        const empty = document.createElement('li')
        empty.className = 'inkmark-toc-empty'
        empty.textContent = t('文档中还没有标题')
        list.appendChild(empty)
        return
      }
      for (const item of items) {
        const li = document.createElement('li')
        li.className = `inkmark-toc-item inkmark-toc-level-${item.level}`
        li.textContent = item.text || t('未命名标题')
        li.title = item.text
        li.addEventListener('click', (e) => {
          e.preventDefault()
          e.stopPropagation()
          if (!view.editable) return
          const tr = view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(item.pos + 1)))
          view.dispatch(tr)
          view.focus()
          const headingDom = view.nodeDOM(item.pos) as HTMLElement | null
          headingDom?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
        })
        list.appendChild(li)
      }
    }
    renderList()
    // 文档其他位置变动后 PM 不一定调 atom 的 update，鼠标移入目录时刷新即可（不轮询大文档）
    dom.addEventListener('mouseenter', renderList)

    return {
      dom,
      update(next: PMNode) {
        if (next.type.name !== node.type.name) return false
        node = next
        renderList()
        return true
      },
      stopEvent(event: Event) {
        // 列表项点击由我们自己处理；点在目录外框仍交给 PM（可选中块、按 Backspace 删除）
        const target = event.target as HTMLElement | null
        return Boolean(target && target.closest('.inkmark-toc-list'))
      },
      ignoreMutation() {
        return true
      },
      destroy() {
        dom.removeEventListener('mouseenter', renderList)
      },
    }
  }
})


/** 在文档顶层找脚注定义；label 大小写不敏感（与 GFM 脚注标识符一致） */
function findFootnoteDefinition(doc: PMNode, label: string): { pos: number; node: PMNode } | null {
  const target = label.trim().toLowerCase()
  if (!target) return null
  let found: { pos: number; node: PMNode } | null = null
  doc.forEach((child, offset) => {
    if (found || child.type.name !== 'footnote_definition') return
    if (String(child.attrs.label ?? '').trim().toLowerCase() === target) {
      found = { pos: offset, node: child }
    }
  })
  return found
}

let activeFootnotePopover: { el: HTMLElement; hide: () => void } | null = null

export const footnoteReferenceView = $view(footnoteReferenceSchema.node, () => {
  return (initialNode: PMNode, view: EditorView) => {
    let node = initialNode
    const dom = document.createElement('sup')
    dom.className = 'inkmark-footnote-ref'
    dom.setAttribute('data-type', 'footnote_reference')
    dom.contentEditable = 'false'
    let hideTimer: ReturnType<typeof setTimeout> | null = null
    let flashTimer: ReturnType<typeof setTimeout> | undefined
    const label = () => String(node.attrs.label ?? '')
    let popoverCleanup: (() => void) | null = null

    const hidePopover = () => {
      popoverCleanup?.()
      popoverCleanup = null
      if (!activeFootnotePopover) return
      const current = activeFootnotePopover
      activeFootnotePopover = null
      current.el.remove()
      current.hide()
    }

    const showPopover = () => {
      hidePopover()
      const found = findFootnoteDefinition(view.state.doc, label())
      if (!found) return
      if (hideTimer) clearTimeout(hideTimer)
      const el = document.createElement('div')
      el.className = 'inkmark-footnote-popover'
      el.setAttribute('role', 'tooltip')
      // 多段落脚注：块之间用空行分隔，不能把各段首尾直接拼在一起
      const text = found.node.textBetween(0, found.node.content.size, '\n\n', ' ').trim()
      el.textContent = text.length > 240 ? `${text.slice(0, 240)}…` : text || t('空脚注')
      document.body.appendChild(el)
      const position = () => {
        const r = dom.getBoundingClientRect()
        const height = el.offsetHeight || 60
        const width = Math.min(360, Math.max(180, el.offsetWidth || 260))
        el.style.left = `${Math.max(8, Math.min(window.innerWidth - width - 8, r.left))}px`
        // 靠近窗口底部时翻到引用上方；上下都放不下再夹到视口内
        let top = r.bottom + 6
        if (top + height > window.innerHeight - 8) {
          const above = r.top - height - 6
          top = above >= 8 ? above : Math.max(8, window.innerHeight - height - 8)
        }
        el.style.top = `${top}px`
      }
      position()
      const prevTitle = dom.title
      dom.title = ''
      activeFootnotePopover = {
        el,
        hide: () => {
          dom.title = prevTitle
        },
      }
      // 滚动时跟随引用元素重定位（不要直接关闭：hover 触发的自动滚动也会派发 scroll 事件，
      // 直接关闭会让正常的悬停预览偶发消失）；编辑器失焦时关闭
      let raf = 0
      const onScroll = () => {
        if (raf) return
        raf = requestAnimationFrame(() => {
          raf = 0
          position()
        })
      }
      const scrollEl = view.dom.closest('.write-scroll') ?? window
      scrollEl.addEventListener('scroll', onScroll, { passive: true })
      const onBlur = () => hidePopover()
      view.dom.addEventListener('blur', onBlur, true)
      popoverCleanup = () => {
        if (raf) cancelAnimationFrame(raf)
        scrollEl.removeEventListener('scroll', onScroll)
        view.dom.removeEventListener('blur', onBlur, true)
      }
    }

    const hideLater = () => {
      if (hideTimer) clearTimeout(hideTimer)
      hideTimer = setTimeout(hidePopover, 120)
    }

    const render = () => {
      const l = label()
      dom.textContent = `[${l}]`
      dom.dataset.label = l
      dom.title = ''
    }
    render()
    dom.addEventListener('mouseenter', showPopover)
    dom.addEventListener('mouseleave', hideLater)
    dom.addEventListener('click', (e) => {
      e.preventDefault()
      e.stopPropagation()
      hidePopover()
      const found = findFootnoteDefinition(view.state.doc, label())
      if (!found) return
      const tr = view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(found.pos + 1)))
      view.dispatch(tr.scrollIntoView())
      if (view.editable) view.focus()
      const target = view.nodeDOM(found.pos) as HTMLElement | null
      if (target) {
        clearTimeout(flashTimer)
        // 连续点击要重新触发动画：先移除 class 强制 reflow 再加回
        target.classList.remove('inkmark-footnote-flash')
        void target.offsetWidth
        target.classList.add('inkmark-footnote-flash')
        flashTimer = setTimeout(() => target.classList.remove('inkmark-footnote-flash'), 1200)
      }
    })

    return {
      dom,
      update(next: PMNode) {
        if (next.type.name !== node.type.name) return false
        node = next
        render()
        return true
      },
      stopEvent(event: Event) {
        return event.type === 'click' || event.type === 'mousedown'
      },
      ignoreMutation() {
        return true
      },
      destroy() {
        if (hideTimer) clearTimeout(hideTimer)
        clearTimeout(flashTimer)
        dom.removeEventListener('mouseenter', showPopover)
        dom.removeEventListener('mouseleave', hideLater)
        hidePopover()
      },
    }
  }
})

export const footnoteDefinitionView = $view(footnoteDefinitionSchema.node, () => {
  return (initialNode: PMNode) => {
    let node = initialNode
    const dom = document.createElement('div')
    dom.className = 'inkmark-footnote-definition'
    dom.setAttribute('data-type', 'footnote_definition')
    dom.setAttribute('data-label', String(node.attrs.label ?? ''))
    const badge = document.createElement('span')
    badge.className = 'inkmark-footnote-definition-label'
    badge.contentEditable = 'false'
    const contentDOM = document.createElement('div')
    contentDOM.className = 'inkmark-footnote-definition-body'
    dom.append(badge, contentDOM)
    const sync = () => {
      const l = String(node.attrs.label ?? '')
      dom.setAttribute('data-label', l)
      badge.textContent = `[${l}]`
    }
    sync()
    return {
      dom,
      contentDOM,
      update(next: PMNode) {
        if (next.type.name !== node.type.name) return false
        node = next
        sync()
        return true
      },
      ignoreMutation(mutation: { target: Node }) {
        return Boolean(mutation.target === badge)
      },
    }
  }
})
