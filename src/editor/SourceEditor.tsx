import { useEffect, useRef } from 'react'
import { basicSetup } from 'codemirror'
import { EditorView, keymap } from '@codemirror/view'
import { EditorState } from '@codemirror/state'
import { markdown } from '@codemirror/lang-markdown'
import { indentWithTab } from '@codemirror/commands'

interface SourceEditorProps {
  value: string
  onChange: (value: string) => void
}

/** 源码模式编辑器（Ctrl+/ 切换）。挂载时以 value 初始化，之后内容变化由用户编辑驱动 */
export function SourceEditor({ value, onChange }: SourceEditorProps) {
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
          // 快捷键（Ctrl+S 等）冒泡到 window 由 App 处理，这里只拦 Ctrl+/ 防止被输入
          keymap.of([
            {
              key: 'Mod-/',
              run: () => true,
            },
          ]),
        ],
      }),
    })
    viewRef.current = view
    view.focus()
    return () => {
      view.destroy()
      viewRef.current = null
    }
    // 仅挂载时初始化；外部 value 变化不回写（切换模式时整个组件重挂载）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return <div ref={containerRef} className="source-editor" />
}
