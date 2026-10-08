import { useRef } from 'react'
import 'prosemirror-view/style/prosemirror.css'
import { Editor, rootCtx, defaultValueCtx } from '@milkdown/kit/core'
import { commonmark } from '@milkdown/kit/preset/commonmark'
import { listener, listenerCtx } from '@milkdown/kit/plugin/listener'
import { upload, uploadConfig } from '@milkdown/kit/plugin/upload'
import {
  codeBlockComponent,
  codeBlockConfig,
} from '@milkdown/kit/component/code-block'
import { Milkdown, MilkdownProvider, useEditor } from '@milkdown/react'
import Prism from 'prismjs'
import 'prismjs/components/prism-bash'
import 'prismjs/components/prism-json'
import 'prismjs/components/prism-python'
import 'prismjs/components/prism-rust'
import 'prismjs/components/prism-typescript'
import 'prismjs/components/prism-yaml'

interface MarkdownEditorProps {
  defaultValue: string
  onChange: (markdown: string) => void
  /** 粘贴图片时调用：返回可用的相对路径（如 assets/xxx.png），返回 null 表示不处理 */
  onImage?: (file: File) => Promise<string | null>
}

function EditorInner({ defaultValue, onChange, onImage }: MarkdownEditorProps) {
  // useEditor 工厂只跑一次，用 ref 拿最新的回调
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const onImageRef = useRef(onImage)
  onImageRef.current = onImage

  useEditor((root) =>
    Editor.make()
      .config((ctx) => {
        ctx.set(rootCtx, root)
        ctx.set(defaultValueCtx, defaultValue)
        ctx.get(listenerCtx).markdownUpdated((_, markdown) =>
          onChangeRef.current(markdown),
        )
        // 代码块：CodeMirror 编辑（同 Typora），预览切换时用 prism 高亮
        ctx.update(codeBlockConfig.key, (prev) => ({
          ...prev,
          renderPreview: (language, content) => {
            const grammar = Prism.languages[language]
            if (!grammar) return null
            return `<pre class="code-preview"><code>${Prism.highlight(content, grammar, language)}</code></pre>`
          },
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
      .use(listener)
      .use(codeBlockComponent)
      .use(upload),
  )
  return <Milkdown />
}

export function MarkdownEditor(props: MarkdownEditorProps) {
  return (
    <MilkdownProvider>
      <EditorInner {...props} />
    </MilkdownProvider>
  )
}
