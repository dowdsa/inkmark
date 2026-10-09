import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import './App.css'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { listen } from '@tauri-apps/api/event'
import { revealItemInDir } from '@tauri-apps/plugin-opener'
import { MarkdownEditor, type MarkdownEditorHandle } from './editor/MarkdownEditor'
import { SourceEditor, type SourceEditorHandle } from './editor/SourceEditor'
import { Megamenu } from './Megamenu'
import { Sidebar } from './Sidebar'
import type { SidebarTab } from './Sidebar'
import { Statusbar } from './Statusbar'
import { Titlebar } from './Titlebar'
import { basename, dirname } from './paths'
import {
  clearSnapshot,
  openFolderDialog,
  readDirTree,
  openFileDialog,
  pushRecentFile,
  readFile,
  readSnapshot,
  saveFileDialog,
  saveImage,
  setDirty,
  statMtime,
  writeFile,
  writeSnapshot,
} from './ipc'
import type { FileNode, Snapshot } from './ipc'

// 自动保存间隔（毫秒），0 = 关闭；间隔从 ☰ 菜单设置，持久化在 localStorage
const AUTOSAVE_KEY = 'inkmark.autosaveMs'

// 输入停下多久把未保存内容写进崩溃快照
const SNAPSHOT_DEBOUNCE_MS = 3000

/** File → base64（分块拼接，避免 fromCharCode 参数过多栈溢出） */
async function toBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(bin)
}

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
  const [sidebarVisible, setSidebarVisible] = useState(true)
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('outline')
  const [menuOpen, setMenuOpen] = useState(false)
  // 文件树：当前文件夹 + 已加载的层（懒加载）+ 展开集合
  const [folder, setFolder] = useState<string | null>(null)
  const [tree, setTree] = useState<FileNode[]>([])
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [treeBusy, setTreeBusy] = useState(false)
  const [sidebarWidth, setSidebarWidth] = useState(
    () => Number(localStorage.getItem('inkmark.sidebarWidth')) || 270,
  )
  const [pendingAction, setPendingAction] = useState<null | (() => void)>(null) // 未保存确认弹窗
  const [error, setError] = useState<string | null>(null)
  const [autosaveMs, setAutosaveMs] = useState(
    () => Number(localStorage.getItem(AUTOSAVE_KEY)) || 0,
  )
  const [conflict, setConflict] = useState(false) // 文件被外部改过
  const [recovered, setRecovered] = useState<Snapshot | null>(null) // 崩溃快照待确认

  // 可变状态走 ref，保证一次性注册的监听器（快捷键/关窗/拖拽）拿到最新值
  const contentRef = useRef('')
  const savedRef = useRef('')
  const pathRef = useRef<string | null>(null)
  // 最近一次已知的文件 mtime（读进来/自己写完之后记录），用来判断是否被外部改过
  const mtimeRef = useRef<number | null>(null)
  const sourceRef = useRef<SourceEditorHandle>(null)
  const wysiwygRef = useRef<MarkdownEditorHandle>(null)
  // 切换模式时传给新编辑器恢复光标（markdown 偏移）
  const caretRef = useRef<number | null>(null)
  // 未保存文档粘贴的图片：先存内存，首次保存时落到 doc目录/assets/
  const pendingImages = useRef<{ name: string; data: string }[]>([])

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

  /** 首次保存后，把内存里暂存的图片写进 doc目录/assets/ */
  const flushPendingImages = useCallback(async (dir: string) => {
    const items = pendingImages.current
    if (!items.length) return
    for (const item of items) await saveImage(dir, item.name, item.data)
    // 全部成功后才清空；中途失败则保留，下次保存重试
    pendingImages.current = []
  }, [])

  const doSave = useCallback(async (): Promise<boolean> => {
    try {
      let path = pathRef.current
      if (!path) {
        path = await saveFileDialog()
        if (!path) return false
        pathRef.current = path
      }
      mtimeRef.current = await writeFile(path, contentRef.current)
      savedRef.current = contentRef.current
      setDoc({ path, savedContent: contentRef.current })
      // 文档已写入，图片失败只报错，不能把「已保存」说成失败
      try {
        await flushPendingImages(dirname(path))
      } catch (e) {
        showError(e)
      }
      await pushRecentFile(path)
      return true
    } catch (e) {
      showError(e)
      return false
    }
  }, [showError, flushPendingImages])

  const loadDoc = useCallback(
    async (path: string) => {
      try {
        const { content: text, mtime } = await readFile(path)
        pendingImages.current = [] // 换文档，上一份未落盘的图片不跟过来
        caretRef.current = null
        mtimeRef.current = mtime
        contentRef.current = text
        savedRef.current = text
        pathRef.current = path
        setFolder(dirname(path)) // 同 Typora：打开文件时父文件夹自动加载
        void loadTree(dirname(path))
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
    pendingImages.current = []
    caretRef.current = null
    mtimeRef.current = null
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

  /** 读一层目录进树；打开文件/文件夹时调用（懒加载，一次一层） */
  const loadTree = useCallback(async (dir: string) => {
    setTreeBusy(true)
    try {
      const nodes = await readDirTree(dir)
      // 只读一层进树，不改「当前文件夹」——懒加载子目录时 folder 必须留在原处，
      // 否则顶层过滤会只剩刚展开的子目录内容
      setTree((prev) => [...prev.filter((n) => dirname(n.path) !== dir), ...nodes])
    } catch (e) {
      showError(e)
    } finally {
      setTreeBusy(false)
    }
  }, [showError])

  /** 展开/折叠文件夹：第一次展开时读那一层 */
  const toggleDir = useCallback(
    (path: string) => {
      setExpanded((prev) => {
        const next = new Set(prev)
        if (next.has(path)) {
          next.delete(path)
        } else {
          next.add(path)
          if (!tree.some((n) => dirname(n.path) === path)) void loadTree(path)
        }
        return next
      })
    },
    [tree, loadTree],
  )

  /** File → 打开文件夹（同 Typora） */
  const openFolderFlow = useCallback(async () => {
    try {
      const dir = await openFolderDialog()
      if (!dir) return
      setTree([])
      setExpanded(new Set())
      setFolder(dir)
      await loadTree(dir)
    } catch (e) {
      showError(e)
    }
  }, [loadTree, showError])

  const revealFolder = useCallback((path: string) => {
    void revealItemInDir(path).catch(showError)
  }, [showError])

  const refreshTree = useCallback(() => {
    if (!folder) return
    setTree([])
    setExpanded(new Set())
    void loadTree(folder)
  }, [folder, loadTree])

  // 侧栏宽度持久化
  useEffect(() => {
    localStorage.setItem('inkmark.sidebarWidth', String(sidebarWidth))
  }, [sidebarWidth])

  /** 窗口重新获得焦点时检查文件是否被外部改过（同 Typora） */
  const checkExternalChange = useCallback(async () => {
    const path = pathRef.current
    if (!path || mtimeRef.current == null) return
    try {
      const current = await statMtime(path)
      // 文件被删/读不到：不在这处理，保存时自然重建
      if (current == null || current === mtimeRef.current) return
      if (contentRef.current === savedRef.current) {
        // 本地没改动，直接跟进外部内容，不用问
        await loadDoc(path)
      } else {
        setConflict(true)
      }
    } catch (e) {
      showError(e)
    }
  }, [loadDoc, showError])

  /** 冲突：重新加载外部版本 */
  const reloadFromDisk = useCallback(async () => {
    setConflict(false)
    const path = pathRef.current
    if (path) await loadDoc(path)
  }, [loadDoc])

  /** 冲突：保留本地，同时记下当前 mtime，否则每次聚焦都要问一遍 */
  const keepLocal = useCallback(async () => {
    setConflict(false)
    const path = pathRef.current
    if (!path) return
    const current = await statMtime(path)
    if (current != null) mtimeRef.current = current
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
      mtimeRef.current = await writeFile(path, contentRef.current)
      savedRef.current = contentRef.current
      setDoc({ path, savedContent: contentRef.current })
      try {
        await flushPendingImages(dirname(path))
      } catch (e) {
        showError(e)
      }
      await pushRecentFile(path)
    } catch (e) {
      showError(e)
    }
  }, [showError, flushPendingImages])

  const toggleMode = useCallback(() => {
    setMode((m) => {
      if (m === 'wysiwyg') {
        // 先把当前位置换算成 markdown 偏移，新编辑器挂载时自己恢复
        caretRef.current =
          wysiwygRef.current?.caretOffset(contentRef.current) ?? null
        return 'source'
      }
      caretRef.current = sourceRef.current?.caretOffset() ?? null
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
      // 主动关闭：保存或不保存都是用户的选择，快照该清掉，下次启动不该再报恢复
      void clearSnapshot().catch(showError)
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

  /** 粘贴图片：落盘到文档目录 assets/ 并返回相对路径；文档未保存时先暂存内存 */
  const handleImage = useCallback(
    async (file: File): Promise<string | null> => {
      const ext = IMG_EXT[file.type]
      if (!ext) {
        showError(`不支持的图片类型：${file.type || '未知'}`)
        return null
      }
      try {
        const data = await toBase64(file)
        const name = `img-${Date.now()}.${ext}`
        const dir = pathRef.current ? dirname(pathRef.current) : null
        if (!dir) {
          pendingImages.current.push({ name, data })
          return `assets/${name}`
        }
        return await saveImage(dir, name, data)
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
      } else if (
        e.shiftKey &&
        (k === 'l' ||
          e.code === 'Digit1' ||
          e.code === 'Digit2' ||
          e.code === 'Digit3')
      ) {
        // Typora：Ctrl+Shift+L 侧边栏；Ctrl+Shift+1 大纲；2/3 文件列表/文件树（暂归到文件 tab）
        e.preventDefault()
        if (k === 'l') {
          setSidebarVisible((v) => !v)
        } else {
          setSidebarVisible(true)
          setSidebarTab(e.code === 'Digit1' ? 'outline' : 'files')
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

  // 焦点变化时比对 mtime
  useEffect(() => {
    const p = getCurrentWindow().onFocusChanged(({ payload: focused }) => {
      if (focused) void checkExternalChange()
    })
    return () => {
      void p.then((f) => f())
    }
  }, [checkExternalChange])

  // 启动时看有没有上次崩溃留下的未保存内容
  useEffect(() => {
    void readSnapshot()
      .then((snap) => {
        if (snap?.content) setRecovered(snap)
      })
      .catch(showError)
  }, [showError])

  // 崩溃恢复快照：停手 3 秒后把未保存内容落盘；干净了就清掉
  useEffect(() => {
    if (recovered) return // 等用户决定是否恢复，别把快照清了
    const t = setTimeout(() => {
      if (dirty) {
        void writeSnapshot(pathRef.current, contentRef.current).catch(showError)
      } else {
        void clearSnapshot().catch(showError)
      }
    }, SNAPSHOT_DEBOUNCE_MS)
    return () => clearTimeout(t)
  }, [content, dirty, recovered, showError])

  // 自动保存（间隔由 ☰ 菜单设置，默认关闭）
  useEffect(() => {
    if (!autosaveMs || !doc.path || !dirty) return
    const t = setTimeout(() => {
      void doSave()
    }, autosaveMs)
    return () => clearTimeout(t)
  }, [autosaveMs, content, dirty, doc.path, doSave])

  // 自动保存间隔持久化
  useEffect(() => {
    localStorage.setItem(AUTOSAVE_KEY, String(autosaveMs))
  }, [autosaveMs])

  // 原生窗口标题
  useEffect(() => {
    void getCurrentWindow().setTitle(`${fileName}${dirty ? ' *' : ''} — inkmark`)
  }, [fileName, dirty])


  /** 大纲点击：跳到第 index 个标题（两种模式各自定位） */
  const jumpToHeading = useCallback(
    (index: number) => {
      if (mode === 'source') {
        sourceRef.current?.jumpToHeading(index)
        return
      }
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

  /** 恢复崩溃快照：磁盘内容当“已保存版本”，这样 dirty 状态是准的 */
  const restoreSnapshot = useCallback(async () => {
    const snap = recovered
    setRecovered(null)
    if (!snap) return
    try {
      let saved = ''
      let mtime: number | null = null
      if (snap.path) {
        try {
          const f = await readFile(snap.path)
          saved = f.content
          mtime = f.mtime
        } catch {
          saved = '' // 原文件没了，就当全新内容
        }
      }
      contentRef.current = snap.content
      savedRef.current = saved
      pathRef.current = snap.path
      mtimeRef.current = mtime
      setContent(snap.content)
      setDoc({ path: snap.path, savedContent: saved })
      setEditorKey((v) => v + 1)
    } catch (e) {
      showError(e)
    }
  }, [recovered, showError])

  const discardSnapshot = useCallback(() => {
    setRecovered(null)
    void clearSnapshot().catch(showError)
  }, [showError])

  // 状态类照 Typora 的 body class 模型：native-window / megamenu-opened / typora-sourceview-on / active-tab-*
  const rootClass = [
    'app',
    'typora-node',
    'no-collapse-outline',
    'pin-outline',
    'show-footer',
    menuOpen && 'megamenu-opened',
    mode === 'source' && 'typora-sourceview-on',
    `active-tab-${sidebarTab}`,
    sidebarVisible ? 'sidebar-open' : '',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div className={rootClass}>
      <header className="ty-header">
        {sidebarVisible && (
          <Sidebar
            tab={sidebarTab}
            onTab={setSidebarTab}
            content={content}
            onJump={jumpToHeading}
            folder={folder}
            tree={tree}
            expanded={expanded}
            onToggleDir={toggleDir}
            onOpenFile={(p) => withUnsavedGuard(() => loadDoc(p))}
            activePath={doc.path}
            onNewFile={() => withUnsavedGuard(newDoc)}
            onOpenFolder={() => void withUnsavedGuard(openFolderFlow)}
            onReveal={revealFolder}
            onRefresh={refreshTree}
            sidebarWidth={sidebarWidth}
            onResizeWidth={setSidebarWidth}
            busy={treeBusy}
          />
        )}
        <Titlebar
          filePath={doc.path}
          dirty={dirty}
          menuOpen={menuOpen}
          onToggleMenu={() => setMenuOpen((v) => !v)}
          onError={showError}
          onClose={requestClose}
        />
        <Megamenu
          open={menuOpen}
          dirty={dirty}
          autosaveMs={autosaveMs}
          onSetAutosave={setAutosaveMs}
          onNew={() => {
            setMenuOpen(false)
            withUnsavedGuard(newDoc)
          }}
          onOpen={() => {
            setMenuOpen(false)
            void withUnsavedGuard(openFlow)
          }}
          onSave={() => {
            setMenuOpen(false)
            void doSave()
          }}
          onSaveAs={() => {
            setMenuOpen(false)
            void saveAs()
          }}
          onCloseWindow={() => {
            setMenuOpen(false)
            requestClose()
          }}
        />
      </header>
      <div className="typora-content" onMouseDown={() => setMenuOpen(false)}>
        {error && (
          <div className="errorbar" onClick={() => setError(null)}>
            {error}（点击关闭）
          </div>
        )}
            {mode === 'wysiwyg' ? (
              <MarkdownEditor
                key={editorKey}
                ref={wysiwygRef}
                defaultValue={content}
                initialCaret={caretRef.current}
                onChange={handleChange}
                onImage={handleImage}
              />
            ) : (
              <SourceEditor
                ref={sourceRef}
                value={content}
                initialCaret={caretRef.current}
                onChange={handleChange}
              />
            )}
      </div>
      <Statusbar
        sidebarVisible={sidebarVisible}
        onToggleSidebar={() => setSidebarVisible((v) => !v)}
        sourceMode={mode === 'source'}
        onExitSource={toggleMode}
        stats={stats}
      />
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
      {conflict && (
        <div className="modal-overlay">
          <div className="modal">
            <p>「{fileName}」已被其他程序修改，要重新加载吗？</p>
            <div className="modal-buttons">
              <button onClick={() => void reloadFromDisk()}>重新加载</button>
              <button className="modal-cancel" onClick={() => void keepLocal()}>
                保留本地
              </button>
            </div>
          </div>
        </div>
      )}
      {recovered && (
        <div className="modal-overlay">
          <div className="modal">
            <p>
              检测到上次未保存的内容
              {recovered.path ? `（${basename(recovered.path)}）` : ''}，要恢复吗？
            </p>
            <div className="modal-buttons">
              <button onClick={() => void restoreSnapshot()}>恢复</button>
              <button className="modal-cancel" onClick={discardSnapshot}>
                丢弃
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
