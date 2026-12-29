import { useEffect, useImperativeHandle, useRef } from 'react'
import type { Ref } from 'react'
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLineGutter,
  highlightSpecialChars,
  drawSelection,
  dropCursor,
  rectangularSelection,
  crosshairCursor,
  highlightActiveLine,
} from '@codemirror/view'
import { Compartment, EditorState, Prec, type StateEffect } from '@codemirror/state'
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
  dom.setAttribute('autocorrect', es.autoCorrectSpelling ? 'on' : 'off')
  dom.setAttribute('data-grammar-check', es.spellCheckGrammar ? 'on' : 'off')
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
  /** 拼写检查 */
  spellCheck?: boolean
  ref?: Ref<SourceEditorHandle>
}

/** 源码模式编辑器（Ctrl+/ 切换）。挂载时以 value 初始化，之后内容变化由用户编辑驱动 */
export function SourceEditor({
  value,
  onChange,
  initialCaret,
  onSelectionChange,
  onReady,
  spellCheck,
  ref,
}: SourceEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const onChangeRef = useRef(onChange)
  const onSelRef = useRef(onSelectionChange)
  const onReadyRef = useRef(onReady)
  const spellCheckRef = useRef(spellCheck)

  // 在渲染阶段写 ref 会被 React 警告/在并发渲染下提交过期值；放到 effect 里同步，
  // 声明在挂载 effect 之前，保证首次挂载时回调已是最新值
  useEffect(() => {
    onChangeRef.current = onChange
    onSelRef.current = onSelectionChange
    onReadyRef.current = onReady
    spellCheckRef.current = spellCheck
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
      literal: query.literal,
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
    const view = new EditorView({
      parent: container,
      state: EditorState.create({
        doc: value,
        extensions: [
          ...sourceSetup(compartments),
          markdown(),
          keymap.of([indentWithTab]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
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
        ],
      }),
    })
    viewRef.current = view
    applySpellSettings(view.contentDOM)
    let lastSettings = {
      autoPairBrackets: getSettings().editor.autoPairBrackets,
      codeWrap: getSettings().editor.codeWrap,
      indentSize: getSettings().editor.indentSize,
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
      lastSettings = {
        autoPairBrackets: e.autoPairBrackets,
        codeWrap: e.codeWrap,
        indentSize: e.indentSize,
      }
      if (effects.length) view.dispatch({ effects })
    })
    // 挂载完成：回一次内容当基线（源码模式无规范化，就是 value 本身）
    onReadyRef.current?.(value)
    // 从所见即所得切过来：光标落到对应偏移（CodeMirror 自己会夹到合法范围内）
    if (initialCaret !== null && initialCaret !== undefined) {
      view.dispatch({
        selection: { anchor: initialCaret },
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

  // 大纲跳转：用同一套 parseHeadings，行号与 CodeMirror 文档一致
  useImperativeHandle(
    ref,
    () => ({
      caretOffset: () => viewRef.current?.state.selection.main.head ?? null,
      exec(id) {
        const view = viewRef.current
        if (!view) return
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
