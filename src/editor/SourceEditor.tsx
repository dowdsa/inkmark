import { useEffect, useImperativeHandle, useRef } from 'react'
import type { Ref } from 'react'
import { basicSetup } from 'codemirror'
import { EditorView, keymap } from '@codemirror/view'
import { EditorState, Prec } from '@codemirror/state'
import { markdown } from '@codemirror/lang-markdown'
import { indentWithTab } from '@codemirror/commands'
import { parseHeadings } from '../Outline'

export interface SourceEditorHandle {
  jumpToHeading: (index: number) => void
  /** 当前光标在 markdown 文本里的偏移 */
  caretOffset: () => number | null
}

interface SourceEditorProps {
  value: string
  onChange: (value: string) => void
  /** 挂载后把光标放到这个 markdown 偏移处（从所见即所得切过来时用） */
  initialCaret?: number | null
  ref?: Ref<SourceEditorHandle>
}

/** 源码模式编辑器（Ctrl+/ 切换）。挂载时以 value 初始化，之后内容变化由用户编辑驱动 */
export function SourceEditor({
  value,
  onChange,
  initialCaret,
  ref,
}: SourceEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  useEffect(() => {
    const view = new EditorView({
      parent: containerRef.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          basicSetup,
          markdown(),
          keymap.of([indentWithTab]),
          EditorView.lineWrapping,
          EditorView.updateListener.of((update) => {
            if (update.docChanged) onChangeRef.current(update.state.doc.toString())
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
    // 从所见即所得切过来：光标落到对应偏移（CodeMirror 自己会夹到合法范围内）
    if (initialCaret != null) {
      view.dispatch({
        selection: { anchor: initialCaret },
        scrollIntoView: true,
      })
    }
    view.focus()
    return () => {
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

  return <div ref={containerRef} className="source-editor" />
}
