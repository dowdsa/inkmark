import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import './App.css'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { listen } from '@tauri-apps/api/event'
import { MarkdownEditor } from './editor/MarkdownEditor'
import { SourceEditor } from './editor/SourceEditor'
import { Outline } from './Outline'
import { Titlebar } from './Titlebar'
import { basename, dirname } from './paths'
import {
  openFileDialog,
  pushRecentFile,
  readFile,
  saveFileDialog,
  saveImage,
  setDirty,
  writeFile,
} from './ipc'

// 自动保存间隔（毫秒），0 = 关闭（M1 默认关闭）
// shortcut: 后续做设置 UI，当前要开就改这里
const AUTOSAVE_MS = 0

const IMG_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
}

interface DocState {
  path: string | null
  savedContent: string
}

type Mode = 'wysiwyg' | 'source'

export default function App() {
  const [doc, setDoc] = useState<DocState>({ path: null, savedContent: '' })
  const [content, setContent] = useState('')
  const [editorKey, setEditorKey] = useState(0) // 打开/新建/切回所见即所得时重挂编辑器
  const [mode, setMode] = useState<Mode>('wysiwyg')
  const [outlineVisible, setOutlineVisible] = useState(true)
  const [pendingAction, setPendingAction] = useState<null | (() => void)>(null) // 未保存确认弹窗
  const [error, setError] = useState<string | null>(null)

  // 可变状态走 ref，保证一次性注册的监听器（快捷键/关窗/拖拽）拿到最新值
  const contentRef = useRef('')
  const savedRef = useRef('')
  const pathRef = useRef<string | null>(null)

  const dirty = content !== doc.savedContent
  const fileName = doc.path ? basename(doc.path) : '未命名文档'

  // 状态栏统计
  const stats = useMemo(() => {
    const cjk = (content.match(/[\u4e00-\u9fff\u3040-\u30ff]/g) ?? []).length
    const latin = (content.match(/[A-Za-z0-9]+(?:[''-][A-Za-z]+)*/g) ?? []).length
    const lines = content ? content.split('\n').length : 0
    return { words: cjk + latin, chars: content.length, lines }
  }, [content])

  const handleChange = useCallback((markdown: string) => {
    contentRef.current = markdown
    setContent(markdown)
  }, [])

  const showError = useCallback((e: unknown) => {
    setError(String(e))
  }, [])

  const doSave = useCallback(async (): Promise<boolean> => {
    try {
      let path = pathRef.current
      if (!path) {
        path = await saveFileDialog()
        if (!path) return false
        pathRef.current = path
      }
      await writeFile(path, contentRef.current)
      savedRef.current = contentRef.current
      setDoc({ path, savedContent: contentRef.current })
      await pushRecentFile(path)
      return true
    } catch (e) {
      showError(e)
      return false
    }
  }, [showError])

  const loadDoc = useCallback(
    async (path: string) => {
      try {
        const text = await readFile(path)
        contentRef.current = text
        savedRef.current = text
        pathRef.current = path
        setContent(text)
        setDoc({ path, savedContent: text })
        setMode('wysiwyg')
        setEditorKey((v) => v + 1)
        await pushRecentFile(path)
      } catch (e) {
        showError(e)
      }
    },
    [showError],
  )

  const newDoc = useCallback(() => {
    contentRef.current = ''
    savedRef.current = ''
    pathRef.current = null
    setContent('')
    setDoc({ path: null, savedContent: '' })
    setMode('wysiwyg')
    setEditorKey((v) => v + 1)
  }, [])

  /** 有未保存修改时先弹确认，再执行 action */
  const withUnsavedGuard = useCallback((action: () => void | Promise<void>) => {
    if (contentRef.current === savedRef.current) {
      void action()
      return
    }
    setPendingAction(() => action)
  }, [])

  const openFlow = useCallback(async () => {
    const path = await openFileDialog()
    if (path) await loadDoc(path)
  }, [loadDoc])

  const saveAs = useCallback(async () => {
    try {
      const path = await saveFileDialog()
      if (!path) return
      pathRef.current = path
      await writeFile(path, contentRef.current)
      savedRef.current = contentRef.current
      setDoc({ path, savedContent: contentRef.current })
      await pushRecentFile(path)
    } catch (e) {
      showError(e)
    }
  }, [showError])

  const toggleMode = useCallback(() => {
    setMode((m) => {
      if (m === 'wysiwyg') return 'source'
      setEditorKey((v) => v + 1) // 切回时用最新内容重挂 Milkdown
      return 'wysiwyg'
    })
  }, [])

  /** 关闭窗口：干净则直接关，脏则弹确认 */
  const requestClose = useCallback(() => {
    const win = getCurrentWindow()
    if (contentRef.current === savedRef.current) {
      void win.destroy().catch(showError)
      return
    }
    setPendingAction(() => () => {
      void win.destroy().catch(showError)
    })
  }, [showError])

  // 脏状态同步给 Rust（系统关窗时由 Rust 拦截并回通知）
  useEffect(() => {
    void setDirty(dirty).catch(showError)
  }, [dirty, showError])

  // Rust 侧拦下系统关窗（Alt+F4 / 任务栏关闭）后，走同一套确认流程
  useEffect(() => {
    const p = listen('inkmark://close-requested', () => requestClose())
    return () => {
      void p.then((f) => f())
    }
  }, [requestClose])

  /** 粘贴图片：落盘到文档目录 assets/，返回相对路径 */
  const handleImage = useCallback(
    async (file: File): Promise<string | null> => {
      const dir = pathRef.current ? dirname(pathRef.current) : null
      const ext = IMG_EXT[file.type]
      if (!dir || !ext) {
        if (!ext) showError(`不支持的图片类型：${file.type || '未知'}`)
        else showError('请先保存文档，再粘贴图片')
        return null
      }
      try {
        const bytes = new Uint8Array(await file.arrayBuffer())
        let bin = ''
        for (let i = 0; i < bytes.length; i += 0x8000) {
          bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
        }
        return await saveImage(dir, `img-${Date.now()}.${ext}`, btoa(bin))
      } catch (e) {
        showError(e)
        return null
      }
    },
    [showError],
  )

  // 快捷键：Ctrl+O 打开 / Ctrl+S 保存 / Ctrl+Shift+S 另存为 / Ctrl+N 新建 / Ctrl+/ 源码模式
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      const k = e.key.toLowerCase()
      if (k === 's' && e.shiftKey) {
        e.preventDefault()
        void saveAs()
      } else if (k === 's') {
        e.preventDefault()
        void doSave()
      } else if (k === 'o') {
        e.preventDefault()
        void withUnsavedGuard(openFlow)
      } else if (k === 'n') {
        e.preventDefault()
        withUnsavedGuard(newDoc)
      } else if (k === '/') {
        e.preventDefault()
        toggleMode()
      } else if (k === '!' || e.code === 'Digit1') {
        // Ctrl+Shift+1 切大纲（不同键盘布局下 e.key 不同，用 e.code 兼容）
        if (e.shiftKey) {
          e.preventDefault()
          setOutlineVisible((v) => !v)
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [doSave, saveAs, openFlow, newDoc, withUnsavedGuard, toggleMode])

  // 关闭窗口前未保存确认：由 Rust 侧拦截系统关窗 + 标题栏关闭按钮走 requestClose()
  // （不用 JS 的 onCloseRequested：各平台 preventDefault 行为不一致）

  // 拖拽 .md 文件打开
  useEffect(() => {
    const p = listen<{ paths: string[] }>('tauri://drag-drop', (e) => {
      const path = e.payload.paths?.[0]
      if (path && /\.(md|markdown)$/i.test(path)) {
        withUnsavedGuard(() => loadDoc(path))
      }
    })
    return () => {
      void p.then((f) => f())
    }
  }, [withUnsavedGuard, loadDoc])

  // 自动保存（默认关闭）
  useEffect(() => {
    if (!AUTOSAVE_MS || !doc.path || !dirty) return
    const t = setTimeout(() => {
      void doSave()
    }, AUTOSAVE_MS)
    return () => clearTimeout(t)
  }, [content, dirty, doc.path, doSave])

  // 原生窗口标题
  useEffect(() => {
    void getCurrentWindow().setTitle(`${fileName}${dirty ? ' *' : ''} — inkmark`)
  }, [fileName, dirty])


  /** 大纲点击：滚动到第 index 个标题（仅所见即所得模式） */
  const jumpToHeading = useCallback(
    (index: number) => {
      if (mode !== 'wysiwyg') return
      const heads = document.querySelectorAll<HTMLElement>(
        '.editor-container h1, .editor-container h2, .editor-container h3, .editor-container h4, .editor-container h5, .editor-container h6',
      )
      heads[index]?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    },
    [mode],
  )

  const handleModal = async (save: boolean) => {
    const action = pendingAction
    setPendingAction(null)
    if (save) {
      const ok = await doSave()
      if (!ok) return // 保存被取消，留在当前文档
    }
    await action?.()
  }

  return (
    <div className="app">
      <Titlebar
        filePath={doc.path}
        dirty={dirty}
        outlineVisible={outlineVisible}
        onOpen={() => void withUnsavedGuard(openFlow)}
        onNew={() => withUnsavedGuard(newDoc)}
        onOpenPath={(p) => withUnsavedGuard(() => loadDoc(p))}
        onToggleOutline={() => setOutlineVisible((v) => !v)}
        onToggleSource={toggleMode}
        onError={showError}
        onClose={requestClose}
      />
      {error && (
        <div className="errorbar" onClick={() => setError(null)}>
          {error}（点击关闭）
        </div>
      )}
      <div className="body-row">
        {outlineVisible && <Outline content={content} onJump={jumpToHeading} />}
        <main className="editor-container">
          {mode === 'wysiwyg' ? (
            <MarkdownEditor
              key={editorKey}
              defaultValue={content}
              onChange={handleChange}
              onImage={handleImage}
            />
          ) : (
            <SourceEditor value={content} onChange={handleChange} />
          )}
        </main>
      </div>
      <footer className="statusbar">
        <span>{stats.words} 字</span>
        <span className="statusbar-right">
          {stats.chars} 字符 · {stats.lines} 行 · {mode === 'source' ? '源码模式' : '所见即所得'}
        </span>
      </footer>
      {pendingAction && (
        <div className="modal-overlay">
          <div className="modal">
            <p>是否保存对「{fileName}」的修改？</p>
            <div className="modal-buttons">
              <button onClick={() => void handleModal(true)}>保存</button>
              <button onClick={() => void handleModal(false)}>不保存</button>
              <button className="modal-cancel" onClick={() => setPendingAction(null)}>
                取消
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
