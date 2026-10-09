import { useEffect, useImperativeHandle, useRef } from 'react'
import type { Ref } from 'react'
import 'prosemirror-view/style/prosemirror.css'
import {
  Editor,
  defaultValueCtx,
  editorViewCtx,
  rootCtx,
} from '@milkdown/kit/core'
import { commonmark } from '@milkdown/kit/preset/commonmark'
// 表格 / 任务列表 / 删除线在 gfm preset 里，commonmark 不含（PRD P0 要求）
import { gfm } from '@milkdown/kit/preset/gfm'
import { listener, listenerCtx } from '@milkdown/kit/plugin/listener'
import { history } from '@milkdown/kit/plugin/history'
import { TextSelection } from '@milkdown/kit/prose/state'
import { upload, uploadConfig } from '@milkdown/kit/plugin/upload'
import {
  codeBlockComponent,
  codeBlockConfig,
} from '@milkdown/kit/component/code-block'
// 代码块内嵌的 CodeMirror 既不自带语言也不带高亮样式，两个都得显式给
import { defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import {
  Milkdown,
  MilkdownProvider,
  useEditor,
  useInstance,
} from '@milkdown/react'
import { findOffset, wordAt } from '../caret'
import { taskCheckboxPlugin } from './taskCheckbox'

export interface MarkdownEditorHandle {
  /** 当前光标对应的 markdown 偏移，映射不出来返回 null */
  caretOffset: (markdown: string) => number | null
}

interface MarkdownEditorProps {
  defaultValue: string
  onChange: (markdown: string) => void
  /** 粘贴图片时调用：返回可用的相对路径（如 assets/xxx.png），返回 null 表示不处理 */
  onImage?: (file: File) => Promise<string | null>
  /** 挂载后把光标放到这个 markdown 偏移处（从源码模式切回来时用） */
  initialCaret?: number | null
  ref?: Ref<MarkdownEditorHandle>
}

function EditorInner({
  defaultValue,
  onChange,
  onImage,
  initialCaret,
  ref,
}: MarkdownEditorProps) {
  // useEditor 工厂只跑一次，用 ref 拿最新的回调
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const onImageRef = useRef(onImage)
  onImageRef.current = onImage

  const [loading, getInstance] = useInstance()
  const getView = () => (loading ? null : getInstance().ctx.get(editorViewCtx))

  useImperativeHandle(
    ref,
    () => ({
      caretOffset(markdown) {
        const view = getView()
        if (!view) return null
        // 不 trim 行尾换行：块之间的 \n 本来就在 markdown 里，留着能定位得更准
        const before = view.state.doc.textBetween(
          0,
          view.state.selection.from,
          '\n',
        )
        // 光标在文档开头时没有可匹配的片段，直接给 0
        return before ? findOffset(markdown, before) : 0
      },
    }),
    [loading],
  )

  // 从源码模式切回来：拿光标前那个词在文档里找回大致位置
  useEffect(() => {
    if (loading || initialCaret == null) return
    const view = getView()
    if (!view) return
    const key = wordAt(defaultValue, initialCaret)
    const hits: number[] = []
    if (key) {
      // 用数组收结果：在 descendants 回调里赋值局部变量会被 TS 的控制流分析收窄成 never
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
            .setSelection(TextSelection.create(view.state.doc, hits[0]))
            .scrollIntoView(),
        )
      }
    }
    // 定位失败（光标前没有可匹配的词，比如空文档或行首）也要给焦点，否则切过来打不了字
    view.focus()
  }, [loading, initialCaret, defaultValue])

  useEditor((root) =>
    Editor.make()
      .config((ctx) => {
        ctx.set(rootCtx, root)
        ctx.set(defaultValueCtx, defaultValue)
        ctx.get(listenerCtx).markdownUpdated((_, markdown) =>
          onChangeRef.current(markdown),
        )
        // 代码块：CodeMirror 内编辑 + 语法高亮（语言懒加载，用到才进包）
        ctx.update(codeBlockConfig.key, (prev) => ({
          ...prev,
          languages: [...languages],
          extensions: [
            ...prev.extensions,
            syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
          ],
        }))
        // 粘贴图片：落盘到 assets/ 并插入相对路径引用
        ctx.update(uploadConfig.key, (prev) => ({
          ...prev,
          uploader: async (files, schema) => {
            const nodes = []
            for (const file of Array.from(files)) {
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
      .use(commonmark)
      .use(gfm)
      .use(taskCheckboxPlugin)
      .use(listener)
      .use(history)
      .use(codeBlockComponent)
      .use(upload),
  )
  // id="write"：Typora 的 base.css 与主题的全部排版都挂在 #write 上（选择器是 #write xxx 后代形式）
  return (
    <div id="write">
      <Milkdown />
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
