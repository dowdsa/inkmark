import { Suspense, lazy, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import './App.css'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { listen } from '@tauri-apps/api/event'
import { openPath, openUrl, revealItemInDir } from '@tauri-apps/plugin-opener'
import { ask } from '@tauri-apps/plugin-dialog'
import { version } from '../package.json'
import type { MarkdownEditorHandle } from './editor/MarkdownEditor'
import type { SourceEditorHandle } from './editor/SourceEditor'
import { EDITOR_KEYS, eventKey } from './shortcuts'
import { parseShellArgs } from './shellArgs'
import { AboutPanel, HistoryPanel, PrefsPanel, ShortcutsPanel } from './panels'
import { MarkdownReference } from './MarkdownReference'
import { useSettings, getSettings, updateSettings } from './settings'
import { useI18n, resolveLang, applyDocumentLang, localizeError } from './i18n'
import { setMenuLanguage } from './ipc'
import { addHtmlOutline } from './exportOutline'
import { SearchPanel } from './SearchPanel'
import { EMPTY_SEARCH, type SearchOpts } from './search'
import { initZoom, zoomIn, zoomOut, zoomReset } from './zoom'
import { allThemes, refreshUserThemes, type Theme } from './theme'
import { Sidebar } from './Sidebar'
import type { SidebarTab } from './Sidebar'
import { DevToolsPanel } from './DevToolsPanel'
import { Statusbar } from './Statusbar'
import {
  applyLineEnding,
  detectLineEnding,
  normalizeLineEndings,
  type LineEnding,
} from './lineEndings'
import { normalizeEncoding, type TextEncoding } from './encoding'
import { QuickOpen } from './QuickOpen'
import { Titlebar, type TabInfo } from './Titlebar'
import type { MenuCheckState } from './menus'
import { UpdateDialog, type UpdateDownloadState } from './UpdateDialog'
import type { SyntaxSwitches } from './editor/syntaxExtensions'
import {
  basename,
  dirname,
  isSameOrInside,
  joinPath,
  relativePath,
  replacePathPrefix,
  resolveImagePath,
  samePath,
} from './paths'
import { isImeComposing } from './ime.ts'
import type { DocEntry, PandocExportFormat, PandocImportFormat } from './ipc'
import { pendingImageName, remapPendingImagePaths } from './imagePaths.ts'
import {
  clearSnapshot,
  copyImage,
  exportPdfNative,
  pdfExportNativeSupported,
  getRecentFiles,
  listMarkdownFiles,
  listDocuments,
  renamePath,
  deletePath,
  createTreeEntry,
  uniqueDuplicatePath,
  HTML_FILTERS,
  openFolderDialog,
  openImageDialog,
  readDirTree,
  openFileDialog,
  pushRecentFile,
  readFile,
  readFileWithEncoding,
  readFileBase64,
  readSnapshot,
  saveFileDialog,
  exportPandoc,
  PANDOC_EXPORT_FORMATS,
  PANDOC_FILTERS,
  confirmDialog,
  saveImage,
  saveImageDialog,
  savePdfDialog,
  saveHistoryVersion,
  uploadImage,
  uploadImageHttp,
  searchInFolder,
  watchFile,
  IMPORT_FILTERS,
  importPandoc,
  checkUpdate,
  updateTarget,
  downloadUpdate,
  restartUpdate,
  openFileWithFilters,
  clearRecentFiles,
  newWindow,
  statMtime,
  takeLaunchFiles,
  themesDir,
  updateMenu,
  writeBase64File,
  writeFile,
  writeSnapshot,
} from './ipc'
import type { FileNode, FolderSearchOptions, SearchHit, Snapshot, SnapshotTab, UpdateInfo, UpdateProgress } from './ipc'
import { applyTheme, applyThemeTransient, currentThemeId, themeCss } from './theme'
import type { ThemeId } from './theme'

// 编辑器（Milkdown / ProseMirror / CodeMirror / KaTeX / mermaid…）是重代码，拆成异步 chunk：
// 首屏只加载外壳，先画出导航栏/侧栏/卡片，编辑器 chunk 到了再渲染（Suspense fallback 是卡片骨架）
const MarkdownEditor = lazy(() =>
  import('./editor/MarkdownEditor').then((m) => ({ default: m.MarkdownEditor })),
)
const SourceEditor = lazy(() =>
  import('./editor/SourceEditor').then((m) => ({ default: m.SourceEditor })),
)

// 输入停下多久把未保存内容写进崩溃快照；持续输入时最多隔这么久也写一次
const SNAPSHOT_DEBOUNCE_MS = 3000
const SNAPSHOT_MAX_INTERVAL_MS = 8000

/** 官网（inkmark.lhaox.com）上的检查更新清单 */
const UPDATE_URL = 'https://inkmark.lhaox.com/latest.json'

/** File → base64（分块拼接，避免 fromCharCode 参数过多栈溢出） */
async function toBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(bin)
}

async function writeClipboardText(text: string): Promise<void> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return
    }
  } catch {
    /* 权限失败时退回 execCommand */
  }
  const ta = document.createElement('textarea')
  ta.value = text
  ta.style.position = 'fixed'
  ta.style.opacity = '0'
  document.body.appendChild(ta)
  ta.select()
  try {
    document.execCommand('copy')
  } finally {
    ta.remove()
  }
}

/**
 * 把编辑器里的图片元素转成 PNG Blob 写剪贴板。
 * `asset://` / `http://asset.localhost` 是跨源地址，直接 drawImage 会污染 canvas 让 toBlob 抛 SecurityError；
 * 本地图片通过 `readFileBase64` 读字节再构造 Blob（非 PNG 才用 Image 解码重绘，此时用的是 blob: URL 同源）。
 */
async function imageElementToPngBlob(img: HTMLImageElement, localAbs: string | null): Promise<Blob | null> {
  if (localAbs) {
    try {
      const b64 = await readFileBase64(localAbs)
      const bin = atob(b64)
      const bytes = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
      const type = img.src.toLowerCase().endsWith('.png') || /\.png$/i.test(localAbs) ? 'image/png' : 'image/jpeg'
      if (type === 'image/png') return new Blob([bytes], { type })
      const blobUrl = URL.createObjectURL(new Blob([bytes], { type }))
      try {
        const decoded = new Image()
        await new Promise<void>((resolve, reject) => {
          decoded.onload = () => resolve()
          decoded.onerror = () => reject(new Error('图片解码失败'))
          decoded.src = blobUrl
        })
        return await drawToPng(decoded)
      } finally {
        URL.revokeObjectURL(blobUrl)
      }
    } catch {
      /* 回退 canvas 路径 */
    }
  }
  return drawToPng(img)
}

async function drawToPng(img: HTMLImageElement): Promise<Blob | null> {
  if (!img.naturalWidth || !img.naturalHeight) {
    await new Promise<void>((resolve, reject) => {
      img.addEventListener('load', () => resolve(), { once: true })
      img.addEventListener('error', () => reject(new Error('图片加载失败')), { once: true })
    })
  }
  const canvas = document.createElement('canvas')
  canvas.width = img.naturalWidth || img.width
  canvas.height = img.naturalHeight || img.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.drawImage(img, 0, 0)
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
}

/** 导出 HTML 时把文件名放进 <title>，顺手转义 */
function htmlEscape(s: string): string {
  return s.replace(
    /[&<>"]/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string,
  )
}

const IMG_EXT = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
} as const

const SESSION_KEY = 'inkmark.session.v1'

/** 文件名主干（去扩展名） */
function fileStem(p: string): string {
  const b = basename(p)
  const i = b.lastIndexOf('.')
  return i > 0 ? b.slice(0, i) : b
}

/** 插入图片时按偏好设置（图像）算复制目标子目录；null = 不复制（保持原位置） */
function imageCopySubdir(docPath: string): string | null {
  const im = getSettings().image
  switch (im.insertAction) {
    case 'none':
      return null
    case 'copyCurrent':
      return '.'
    case 'copyNamedAssets':
      return `${fileStem(docPath)}.assets`
    case 'custom': {
      const custom = im.customFolder.trim() || './images'
      return custom.replace(/\$\{filename\}/g, fileStem(docPath))
    }
    case 'copyAssets':
    default:
      return 'assets'
  }
}

/** 图片引用路径的显示规则：相对路径以 ./ 开头、空格转义为 %20（偏好设置 → 图像） */
function imageFormatSrc(src: string): string {
  const im = getSettings().image
  let out = src
  const isLocalRel =
    !/^(?:[a-z][a-z0-9+.-]*:|[\\/]|[A-Za-z]:[\\/])/i.test(out) &&
    !out.startsWith('../') &&
    !out.startsWith('..\\')
  if (isLocalRel && im.addDotSlash && !out.startsWith('./')) out = './' + out
  if (im.autoEscape) out = out.replace(/ /g, '%20')
  return out
}

/** 新建文档保存时的默认文件过滤器（偏好设置 → 文件 → 默认扩展名） */
function defaultSaveFilters(): { name: string; extensions: string[] }[] {
  const ext = getSettings().files.defaultExt
  if (ext === 'txt') return [{ name: 'Text', extensions: ['txt'] }]
  if (ext === 'markdown') return [{ name: 'Markdown', extensions: ['markdown', 'md'] }]
  return [{ name: 'Markdown', extensions: ['md', 'markdown'] }]
}

/** 侧栏文件树选项（偏好设置 → 文件） */
function treeOptions() {
  const f = getSettings().files
  return {
    filter: f.filter,
    glob: f.glob,
    showHidden: f.showHidden,
    foldersFirst: f.foldersFirst,
    sort: f.sort,
    sortDir: f.sortDir,
  }
}

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
}
function mimeFromName(name: string): string {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
  return MIME_BY_EXT[ext] ?? 'application/octet-stream'
}

type PendingImage = { name: string; data: string; mime: string }

type FlushedImages = { remap: Map<string, string>; written: string[] }

/** 回滚本次新写出的图片文件；删除失败不掩盖原始错误 */
async function removeImageFiles(paths: string[]): Promise<void> {
  await Promise.all(paths.map((p) => deletePath(p).catch(() => {})))
}

interface StashEntry {
  path: string | null
  content: string
  savedContent: string
  mtime: number | null
  caret: number | null
  images: PendingImage[]
  lineEnding: LineEnding
  savedLineEnding: LineEnding
  encoding: TextEncoding
  savedEncoding: TextEncoding
  /** 启动恢复时从磁盘原样读入、还没过 Milkdown 解析规范化：首次切入要做基线换基 */
  needsNormalize?: boolean
}

interface DocState {
  path: string | null
  savedContent: string
}

type Mode = 'wysiwyg' | 'source' | 'split'

const LAST_EXPORT_STORAGE_KEY = 'inkmark.lastExport.v1'
type LastExportKind = 'html' | 'html-plain' | 'pdf' | 'image' | 'pandoc'
interface LastExportRecord {
  kind: LastExportKind
  format?: PandocExportFormat
  path?: string
}

function isPandocExportFormat(value: string): value is PandocExportFormat {
  return PANDOC_EXPORT_FORMATS.some((f) => f === value)
}

/** 从 localStorage 读上次导出记录：逐字段校验，损坏/旧形状直接丢弃（不当边界数据直接信任） */
function loadLastExport(): LastExportRecord | null {
  try {
    const raw = localStorage.getItem(LAST_EXPORT_STORAGE_KEY)
    if (!raw) return null
    const data: unknown = JSON.parse(raw)
    if (!data || typeof data !== 'object' || !('kind' in data)) return null
    if (typeof data.kind !== 'string') return null
    if (!['html', 'html-plain', 'pdf', 'image', 'pandoc'].includes(data.kind)) return null
    const kind = data.kind as LastExportKind
    const path = 'path' in data && typeof data.path === 'string' && data.path ? data.path : undefined
    if (kind === 'pandoc') {
      const format = 'format' in data && typeof data.format === 'string' ? data.format : null
      if (!format || !isPandocExportFormat(format)) return null
      return { kind, format, path }
    }
    return { kind, path }
  } catch {
    return null
  }
}

/** 新建/重命名名称校验；合法返回 null，否则返回错误文案 */
function entryNameError(name: string): string | null {
  const trimmed = name.trim()
  if (!trimmed) return '名称不能为空'
  if (trimmed === '.' || trimmed === '..' || trimmed.includes('/') || trimmed.includes('\\')) {
    return '名称不能包含路径分隔符'
  }
  if (/[:<>"|?*\u0000-\u001f]/.test(trimmed)) return '名称不能包含非法字符'
  return null
}

export default function App() {
  const [doc, setDoc] = useState<DocState>({ path: null, savedContent: '' })
  // ── 多标签页 ──
  // live 状态（doc/content/refs）永远是「当前 tab」；非当前 tab 整个收在 stashRef 里，
  // 切换 = flush 当前 → 收进 stash → 从 stash 恢复目标 → 重挂编辑器
  const [tabs, setTabs] = useState<TabInfo[]>([{ id: 0, path: null, dirty: false }])
  const [activeId, setActiveId] = useState(0)
  const tabsRef = useRef(tabs)
  tabsRef.current = tabs
  const activeIdRef = useRef(0)
  const stashRef = useRef(new Map<number, StashEntry>())
  const nextTabIdRef = useRef(1)
  const [content, setContent] = useState('')
  const [lineEnding, setLineEndingState] = useState<LineEnding>(() => getSettings().editor.lineEnding)
  const [savedLineEnding, setSavedLineEnding] = useState<LineEnding>(() => getSettings().editor.lineEnding)
  const [encoding, setEncodingState] = useState<TextEncoding>('utf8')
  const [savedEncoding, setSavedEncoding] = useState<TextEncoding>('utf8')
  const [editorKey, setEditorKey] = useState(0) // 打开/新建/切回所见即所得时重挂编辑器
  const [mode, setMode] = useState<Mode>('wysiwyg')
  const modeRef = useRef<Mode>('wysiwyg')
  modeRef.current = mode
  const editorReadyRef = useRef(false)
  const readyWaitRef = useRef<(() => void) | null>(null)
  /** 导出互斥：并发导出会互相覆盖临时预览/恢复模式 */
  const exportBusyRef = useRef(false)
  const pendingHitRef = useRef<SearchHit | null>(null)
  const [sidebarVisible, setSidebarVisible] = useState(true)
  const [statusBarVisible, setStatusBarVisible] = useState(true)
  const [fullscreen, setFullscreen] = useState(false)
  const [alwaysOnTop, setAlwaysOnTop] = useState(false)
  // 上次导出记录：state 驱动菜单禁用态（hasLastExport），ref 给回调闭包读最新值
  const [lastExport, setLastExport] = useState<LastExportRecord | null>(() => loadLastExport())
  const lastExportRef = useRef<LastExportRecord | null>(lastExport)
  lastExportRef.current = lastExport
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('files')
  // 右侧开发者工具面板（独立于左侧边栏；视图 → 开发者工具 / Shift+F12 开关）
  const [devToolsOpen, setDevToolsOpen] = useState(false)
  // 菜单栏里弹出的面板；null = 没开
  const [dialog, setDialog] = useState<
    | null
    | 'prefs'
    | 'export-settings'
    | 'about'
    | 'shortcuts'
    | 'link'
    | 'history'
    | 'properties'
    | 'quick-start'
    | 'markdown-reference'
    | 'pandoc-help'
    | 'themes-help'
    | 'images-help'
    | 'recovery-help'
    | 'emoji'
    | 'image-settings'
    | 'new-entry'
    | 'rename-file'
    | 'editor-settings'
    | 'image-resize'
  >(null)
  const [linkUrl, setLinkUrl] = useState('')
  const [entryDraft, setEntryDraft] = useState('')
  const [entryParent, setEntryParent] = useState<string | null>(null)
  const [entryIsDir, setEntryIsDir] = useState(false)
  const [renameDraft, setRenameDraft] = useState('')
  const [imgResizeW, setImgResizeW] = useState('')
  const [imgResizeH, setImgResizeH] = useState('')
  // ── 检查更新 ──
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null)
  const updateDownloadingRef = useRef(false)
  const [updateDownload, setUpdateDownload] = useState<UpdateDownloadState>({
    state: 'idle',
    downloaded: 0,
    total: null,
    percent: null,
  })
  const [updateStatus, setUpdateStatus] = useState<'idle' | 'checking' | 'latest'>('idle')
  // 查找/替换面板
  const [searchOpen, setSearchOpen] = useState(false)
  const [replaceMode, setReplaceMode] = useState(false)
  const [searchOpts, setSearchOpts] = useState<SearchOpts>(EMPTY_SEARCH)
  const searchOptsRef = useRef<SearchOpts>(EMPTY_SEARCH)
  searchOptsRef.current = searchOpts
  const [replacement, setReplacement] = useState('')
  const [matchCount, setMatchCount] = useState(0)
  const [matchIndex, setMatchIndex] = useState(0)
  // 视图菜单里的两个开关（勾选状态要推给原生菜单）
  const [focusMode, setFocusMode] = useState(() => localStorage.getItem('inkmark.focusMode') === '1')
  // ── 偏好设置（src/settings.ts，复刻 Inkora 0.3.1 除「外观」外的全部分类）──
  const settings = useSettings()
  const { t: tr } = useI18n()
  const spellCheck = settings.editor.spellCheck
  const preferRelativeImage = settings.image.preferRelative
  const codeLineNumbers = settings.editor.codeLineNumbers
  const codeIndent = settings.editor.indentSize
  const syntax = useMemo<SyntaxSwitches>(
    () => ({
      highlight: settings.markdown.highlight,
      subscript: settings.markdown.subscript,
      superscript: settings.markdown.superscript,
      math: settings.markdown.inlineMath,
      diagram: settings.markdown.diagrams,
      emoji: settings.markdown.emoji,
      headingStyle: settings.markdown.headingStyle,
      bulletMarker: settings.markdown.bulletMarker,
      autoLink: settings.markdown.autoLink,
    }),
    [
      settings.markdown.highlight,
      settings.markdown.subscript,
      settings.markdown.superscript,
      settings.markdown.inlineMath,
      settings.markdown.diagrams,
      settings.markdown.emoji,
      settings.markdown.headingStyle,
      settings.markdown.bulletMarker,
      settings.markdown.autoLink,
    ],
  )
  const autosaveMs = settings.general.autoSave ? settings.general.autoSaveDelay : 0
  /** 选区文本（状态栏「选中部分」统计用；空选区为 ''） */
  const [selText, setSelText] = useState('')
  const [typewriterMode, setTypewriterMode] = useState(
    () => localStorage.getItem('inkmark.typewriterMode') === '1',
  )
  const typewriterActive = typewriterMode && settings.editor.typewriterCenter
  const toggleTypewriterMode = useCallback(() => {
    if (typewriterActive) {
      setTypewriterMode(false)
      return
    }
    // 打字机模式的唯一作用是光标居中；设置关闭时按 F9/菜单开启模式顺手恢复该设置，避免勾选态与实际效果不一致
    if (!getSettings().editor.typewriterCenter) updateSettings({ editor: { typewriterCenter: true } })
    setTypewriterMode(true)
  }, [typewriterActive])
  // 内置 + 用户主题（用户主题从「打开主题文件夹」的目录里读）
  const [themes, setThemes] = useState<Theme[]>(() => allThemes())
  const [folderHits, setFolderHits] = useState<SearchHit[]>([]) // 侧栏全局搜索
  const [folderQuery, setFolderQuery] = useState('')
  const folderQueryRef = useRef('')
  folderQueryRef.current = folderQuery
  const [folderSearchOpts, setFolderSearchOpts] = useState<FolderSearchOptions>({
    caseSensitive: false,
    wholeWord: false,
    regex: false,
  })
  const folderSearchOptsRef = useRef(folderSearchOpts)
  folderSearchOptsRef.current = folderSearchOpts
  const [searchTruncated, setSearchTruncated] = useState(false)
  // 文件树：当前文件夹 + 已加载的层（懒加载）+ 展开集合
  const [folder, setFolder] = useState<string | null>(null)
  const [tree, setTree] = useState<FileNode[]>([])
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [treeBusy, setTreeBusy] = useState(false)
  const [loadedDirs, setLoadedDirs] = useState<string[]>([])
  // 文档列表视图（文件 tab 切到列表）：当前文件夹下所有 Markdown 的扁平列表
  const [docFiles, setDocFiles] = useState<DocEntry[]>([])
  const [docFilesBusy, setDocFilesBusy] = useState(false)
  const [docsReload, setDocsReload] = useState(0)
  // 当前打开的文件树的根目录；与「当前文档所在目录」不是一回事
  const folderRef = useRef<string | null>(null)
  const loadedDirsRef = useRef<string[]>([])
  folderRef.current = folder
  loadedDirsRef.current = loadedDirs
  const [sidebarWidth, setSidebarWidth] = useState(
    () => Number(localStorage.getItem('inkmark.sidebarWidth')) || 248,
  )
  const [pendingAction, setPendingAction] = useState<null | (() => void)>(null) // 未保存确认弹窗
  const [error, setError] = useState<string | null>(null)
  const [conflict, setConflict] = useState(false) // 文件被外部改过
  const [recovered, setRecovered] = useState<Snapshot | null>(null) // 崩溃快照待确认
  const [themeId, setThemeId] = useState<ThemeId>(() => currentThemeId())
  const [recentFiles, setRecentFiles] = useState<string[]>([])
  const [recentFolders, setRecentFolders] = useState<string[]>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem('inkmark.recentFolders.v1') ?? '[]')
      return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : []
    } catch {
      return []
    }
  })
  const [pinnedFiles, setPinnedFiles] = useState<string[]>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem('inkmark.pinnedFiles.v1') ?? '[]')
      return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : []
    } catch {
      return []
    }
  })
  const [pinnedFolders, setPinnedFolders] = useState<string[]>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem('inkmark.pinnedFolders.v1') ?? '[]')
      return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : []
    } catch {
      return []
    }
  })
  /** 重命名/移动/删除后同步固定列表：移动改路径前缀，删除移除该项及其后代 */
  const movePinnedPaths = useCallback((oldPath: string, newPath: string | null) => {
    const rewrite = (list: string[]): string[] => {
      let changed = false
      const next: string[] = []
      for (const p of list) {
        if (samePath(p, oldPath) || isSameOrInside(p, oldPath)) {
          changed = true
          if (newPath) next.push(replacePathPrefix(p, oldPath, newPath))
        } else {
          next.push(p)
        }
      }
      return changed ? next : list
    }
    setPinnedFiles((prev) => {
      const next = rewrite(prev)
      if (next !== prev) {
        try {
          localStorage.setItem('inkmark.pinnedFiles.v1', JSON.stringify(next))
        } catch {
          /* 忽略 */
        }
      }
      return next
    })
    setPinnedFolders((prev) => {
      const next = rewrite(prev)
      if (next !== prev) {
        try {
          localStorage.setItem('inkmark.pinnedFolders.v1', JSON.stringify(next))
        } catch {
          /* 忽略 */
        }
      }
      return next
    })
  }, [])
  // 原生菜单 / 自绘菜单共用同一份状态，避免两处 updateMenu 与 Titlebar 的字段各自漂移
  const menuSyncState = useMemo(
    () => ({
      canEdit: true,
      themeId,
      sidebarVisible,
      sidebarTab,
      sourceMode: mode === 'source',
      splitMode: mode === 'split',
      focusMode,
      typewriterMode: typewriterActive,
      highlight: settings.markdown.highlight,
      superscript: settings.markdown.superscript,
      subscript: settings.markdown.subscript,
      inlineMath: settings.markdown.inlineMath,
      statusBarVisible,
      fullscreen,
      alwaysOnTop,
      hasPath: doc.path !== null,
      hasFolder: folder !== null,
      wysiwyg: mode === 'wysiwyg',
      hasLastExport: lastExport !== null,
      recentFiles: settings.general.saveRecent ? recentFiles : [],
      recentFolders,
      pinnedFiles,
      pinnedFolders,
      lineEnding,
      spellCheck: settings.editor.spellCheck,
      spellCheckGrammar: settings.editor.spellCheckGrammar,
      autoCorrectSpelling: settings.editor.autoCorrectSpelling,
      spellCheckLanguage: settings.editor.spellCheckLanguage,
      smartQuotes: settings.editor.smartQuotes,
      smartDashes: settings.editor.smartDashes,
      smartPunctuationMode: settings.editor.smartPunctuationMode,
      showLineBreaks: settings.markdown.showLineBreaks,
      unicodePunctuation: settings.markdown.unicodePunctuation,
      indentFirstLine: settings.editor.indentFirstLine,
      preserveLineBreaks: settings.markdown.preserveLineBreaks,
      allowDevTools: settings.security.allowDevTools,
    }),
    [
      mode,
      themeId,
      sidebarVisible,
      sidebarTab,
      focusMode,
      typewriterMode,
      typewriterActive,
      recentFiles,
      recentFolders,
      pinnedFiles,
      pinnedFolders,
      settings.general.saveRecent,
      settings.editor.spellCheck,
      settings.editor.spellCheckGrammar,
      settings.editor.autoCorrectSpelling,
      settings.editor.spellCheckLanguage,
      settings.editor.smartQuotes,
      settings.editor.smartDashes,
      settings.editor.smartPunctuationMode,
      settings.markdown.showLineBreaks,
      settings.markdown.unicodePunctuation,
      settings.editor.indentFirstLine,
      settings.markdown.preserveLineBreaks,
      settings.security.allowDevTools,
      settings.markdown.highlight,
      settings.markdown.superscript,
      settings.markdown.subscript,
      settings.markdown.inlineMath,
      statusBarVisible,
      fullscreen,
      alwaysOnTop,
      doc.path,
      folder,
      lineEnding,
      lastExport,
    ],
  )
  const menuState = useMemo<MenuCheckState>(
    () => ({ ...menuSyncState, themes }),
    [menuSyncState, themes],
  )

  // 可变状态走 ref，保证一次性注册的监听器（快捷键/关窗/拖拽）拿到最新值
  const contentRef = useRef('')
  const savedRef = useRef('')
  const pathRef = useRef<string | null>(null)
  const lineEndingRef = useRef<LineEnding>(getSettings().editor.lineEnding)
  const savedLineEndingRef = useRef<LineEnding>(getSettings().editor.lineEnding)
  const encodingRef = useRef<TextEncoding>('utf8')
  const savedEncodingRef = useRef<TextEncoding>('utf8')
  // 最近一次已知的文件 mtime（读进来/自己写完之后记录），用来判断是否被外部改过
  const mtimeRef = useRef<number | null>(null)
  const sourceRef = useRef<SourceEditorHandle>(null)
  const wysiwygRef = useRef<MarkdownEditorHandle>(null)
  const previewRef = useRef<MarkdownEditorHandle>(null) // 分栏预览模式的只读预览编辑器
  // 切换模式时传给新编辑器恢复光标（markdown 偏移）
  const caretRef = useRef<number | null>(null)
  // 未保存文档粘贴的图片：先存内存，首次保存时落到 doc目录/assets/
  const pendingImages = useRef<PendingImage[]>([])
  const lastEditAtRef = useRef(0)
  const lastSnapshotAtRef = useRef(Date.now())
  const snapshotWritingRef = useRef(false)
  const recoveredRef = useRef<Snapshot | null>(null)
  recoveredRef.current = recovered
  // 系统「打开方式」传入的文件：首次启动从 take_launch_files 取，
  // 已运行实例由 inkmark://open-file 事件追加；等启动恢复/崩溃快照确认完再打开
  const launchQueueRef = useRef<string[]>([])
  const launchDrainingRef = useRef(false)
  const snapshotRestoringRef = useRef(false)
  const bootDoneRef = useRef(false)
  const drainLaunchQueueRef = useRef<() => Promise<void>>(async () => {})
  const stateDirtyRef = useRef(false)
  // 侧栏全局搜索的去抖计时器与序号（旧查询的结果不能盖掉新查询）
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const searchSeqRef = useRef(0)
  // 切换标签页时保存（偏好设置 → 通用）：doSave 定义在后面，用 ref 串起来
  const saveIfDirtyRef = useRef<(() => Promise<void>) | null>(null)

  /** 未保存文档的内存图片也要避免重名（否则保存时两张图写同一个名字） */
  const uniquePendingName = useCallback((name: string): string => {
    const used = new Set(pendingImages.current.map((i) => i.name))
    if (!used.has(name)) return name
    const dot = name.lastIndexOf('.')
    const stem = dot > 0 ? name.slice(0, dot) : name
    const ext = dot > 0 ? name.slice(dot) : ''
    for (let n = 2; ; n++) {
      const candidate = `${stem}-${n}${ext}`
      if (!used.has(candidate)) return candidate
    }
  }, [])

  /** 未保存文档里的图片用内存 data URL 显示；保存落盘后由文件路径接管 */
  const resolvePendingImage = useCallback((src: string): string | undefined => {
    const name = pendingImageName(src)
    const item = pendingImages.current.find((i) => i.name === name || src === i.name)
    if (!item) return undefined
    return `data:${item.mime || mimeFromName(item.name)};base64,${item.data}`
  }, [])

  const dirty =
    content !== doc.savedContent ||
    lineEnding !== savedLineEnding ||
    encoding !== savedEncoding
  stateDirtyRef.current = dirty
  const fileName = doc.path ? basename(doc.path) : tr('未命名文档')
  let recoveredLabel = ''
  if (recovered) {
    if (recovered.tabs && recovered.tabs.length > 1) {
      recoveredLabel = tr('（{n} 个标签页）', { n: recovered.tabs.length })
    } else {
      const recoveredPath = recovered.path ?? recovered.tabs?.[0]?.path ?? ''
      if (recoveredPath) recoveredLabel = `（${basename(recoveredPath)}）`
    }
  }

  // 大文档性能：content 每键都变，而字数统计与大纲都是 O(文档长度)。
  // 用 useDeferredValue 把这两项降到低优先级渲染：键盘输入先更新，重算稍后跟上，
  // 代价只是状态栏/大纲晚一拍（约一帧），换来的是不再阻塞按键。
  const deferredContent = useDeferredValue(content)

  // 状态栏统计
  const stats = useMemo(() => {
    const cjk = (deferredContent.match(/[\u4e00-\u9fff\u3040-\u30ff]/g) ?? []).length
    const latin = (deferredContent.match(/[A-Za-z0-9]+(?:['’-][A-Za-z]+)*/g) ?? []).length
    const lines = deferredContent ? deferredContent.split('\n').length : 0
    return { words: cjk + latin, chars: deferredContent.length, lines }
  }, [deferredContent])

  // 选中部分的统计（同一套口径；选区通常很小，不用 defer）
  const selStats = useMemo(() => {
    if (!selText) return null
    const cjk = (selText.match(/[\u4e00-\u9fff\u3040-\u30ff]/g) ?? []).length
    const latin = (selText.match(/[A-Za-z0-9]+(?:['’-][A-Za-z]+)*/g) ?? []).length
    return { words: cjk + latin, chars: selText.length }
  }, [selText])

  // editorKey 变化会重挂编辑器：新实例 onReady 之前不能沿用旧实例的就绪状态
  useLayoutEffect(() => {
    editorReadyRef.current = false
  }, [editorKey])

  const applyPendingHit = useCallback(() => {
    const hit = pendingHitRef.current
    if (!hit || !editorReadyRef.current) return
    if (modeRef.current !== 'wysiwyg') {
      if (!sourceRef.current) return
      pendingHitRef.current = null
      sourceRef.current.jumpToLine(hit.line)
      return
    }
    if (!wysiwygRef.current) return
    pendingHitRef.current = null
    wysiwygRef.current.setSearch(searchOptsRef.current)
    // occurrence === null：该命中只存在于 Markdown 源语法里（链接 URL/HTML 等），WYSIWYG 没有对应文本节点，
    // 不再静默丢弃：按 Markdown 源行定位到对应段落/节点（光标落到该行）
    if (hit.occurrence === null) {
      wysiwygRef.current.jumpToLine(hit.line)
      return
    }
    // occurrence 0 也必须走 findNth(0)：findNext 是相对当前选区找下一个，命中不一定是第一条
    wysiwygRef.current.findNth(hit.occurrence ?? 0)
  }, [])

  const handleSelection = useCallback((text: string) => setSelText(text), [])

  /**
   * 编辑器里已经发生变化、但 content 状态还没同步（序列化去抖窗口内）。
   * 只由编辑器的同步通知置位（不触发重渲染），freshMarkdown 用它避免把「刚打的字」
   * 误判成解析/序列化的规范化差异（那样会把未保存改动吞进已保存基线：快照定时写入或关窗守卫
   * 在去抖窗口内调 freshMarkdown 时会踩到）。
   */
  const pendingEditRef = useRef(false)
  const pendingEditSeqRef = useRef(0)
  const markPendingEdit = useCallback(() => {
    pendingEditRef.current = true
    pendingEditSeqRef.current++
  }, [])

  const handleChange = useCallback((markdown: string) => {
    lastEditAtRef.current = Date.now()
    contentRef.current = markdown
    // 去抖回传已对齐编辑器当前文档（MarkdownEditor 序列化前捕获 doc 校验，SourceEditor 同步取串）
    pendingEditRef.current = false
    setContent(markdown)
  }, [])

  /**
   * 已保存基线换基：解析会规范化文本（Milkdown 把无序列表 - 写成 *、表格对齐重写等），
   * 拿原始文件文本当基线会让「打开即脏」（守卫的 freshMarkdown 比较的是序列化后的文本）。
   * 所以加载/新建后记下原始文本，编辑器挂载完成回传序列化结果时把基线换成它。
   * 安全关键：只在「内容还是加载时的原样」时换基 —— 编辑器可交互前没有用户输入，
   * 而任何输入都要先过 handleChange 改 contentRef，所以 contentRef !== expected 就是被动过的铁证。
   */
  const expectBaselineRef = useRef<string | null>(null)
  const handleEditorReady = useCallback((markdown: string, pristine = true) => {
    const expected = expectBaselineRef.current
    if (expected !== null) {
      expectBaselineRef.current = null
      // 解析/序列化会规范化文本（setext 标题 → ATX、列表符号、表格对齐等）：
      // 内容仍是加载时的原文，或只被挂载期的规范化 onChange 改成了同一份序列化结果时，
      // 都把已保存基线换到序列化后的文本；否则说明已有用户输入，保留脏状态。
      // pristine=false（onReady 晚到、挂载后已有 beforeinput 用户输入）：绝不能把带用户输入的内容当基线。
      if (pristine && (contentRef.current === expected || contentRef.current === markdown)) {
        contentRef.current = markdown
        savedRef.current = markdown
        setDoc((d) => ({ ...d, savedContent: markdown }))
        setContent(markdown)
      }
    }
    editorReadyRef.current = true
    applyPendingHit()
    const wait = readyWaitRef.current
    if (wait) {
      readyWaitRef.current = null
      wait()
    }
  }, [applyPendingHit])

  const showError = useCallback((e: unknown) => {
    setError(localizeError(e instanceof Error ? e.message : String(e)))
  }, [])

  useEffect(() => {
    const onImageConvertFail = (ev: Event) => {
      const detail = (ev as CustomEvent).detail
      showError(new Error(typeof detail === 'string' && detail ? detail : tr('请先选中一张图片')))
    }
    window.addEventListener('inkmark:image-convert-failed', onImageConvertFail)
    return () => window.removeEventListener('inkmark:image-convert-failed', onImageConvertFail)
  }, [showError, tr])

  /** 打开外部链接：安全设置要求时先确认 */
  const openExternal = useCallback(
    async (url: string) => {
      if (getSettings().security.confirmExternalLinks) {
        const ok = await confirmDialog(tr('要打开外部链接吗？\n{url}', { url }), {
          title: tr('打开链接'),
          okLabel: tr('打开'),
          cancelLabel: tr('取消'),
        })
        if (!ok) return
      }
      await openUrl(url)
    },
    [tr],
  )

  /** 内容或行尾序列与已保存版本不同都算脏 */
  const hasUnsavedChanges = useCallback(
    (md: string) =>
      md !== savedRef.current ||
      lineEndingRef.current !== savedLineEndingRef.current ||
      encodingRef.current !== savedEncodingRef.current,
    [],
  )

  /** 切换换行符（LF / CRLF）：只改标记，保存时按它写盘 */
  const setDocLineEnding = useCallback((ending: LineEnding) => {
    if (ending === lineEndingRef.current) return
    lineEndingRef.current = ending
    setLineEndingState(ending)
  }, [])

  /** 切换当前标签的字符集：保存时按所选字符集写盘，切换后与已保存字符集不同算脏 */
  const setDocEncoding = useCallback((next: TextEncoding) => {
    if (next === encodingRef.current) return
    encodingRef.current = next
    setEncodingState(next)
  }, [])

  /** 把内存里暂存的图片写进 doc目录/assets/；只写正文仍引用到的图片，失败时回滚已写出的文件 */
  const flushPendingImages = useCallback(async (dir: string, docPath: string, md: string): Promise<FlushedImages> => {
    // 引用可能做了任意百分号转义（空格 %20、中文 UTF-8 转义等）：整段解码后再匹配 pending 名称
    const decodedMd = md.replace(/(?:%[0-9a-fA-F]{2})+/g, (seq) => {
      try {
        return decodeURIComponent(seq)
      } catch {
        return seq
      }
    })
    const items = pendingImages.current.filter((item) => {
      const ref = `assets/${item.name}`
      return md.includes(ref) || decodedMd.includes(ref)
    })
    const remap = new Map<string, string>()
    const written: string[] = []
    const sub = imageCopySubdir(docPath) ?? 'assets'
    const results = await Promise.allSettled(
      items.map(async (item) => {
        const rel = await saveImage(dir, item.name, item.data, sub)
        written.push(joinPath(dir, rel))
        return { name: item.name, rel }
      }),
    )
    const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected')
    if (failed) {
      await removeImageFiles(written)
      throw failed.reason
    }
    for (const result of results) {
      if (result.status === 'fulfilled') remap.set(result.value.name, result.value.rel)
    }
    return { remap, written }
  }, [])

  /**
   * 保存前按需序列化。
   * 为什么不直接用 contentRef：它以后会变成「去抖后的最后一次序列化」（为了不每键全量序列化），
   * 可能落后最后几百毫秒的打字。保存是数据安全路径，宁可多花一次全量序列化。
   */
  const freshMarkdown = useCallback(async (): Promise<string> => {
    const before = contentRef.current
    const pendingSeq = pendingEditSeqRef.current
    const md =
      mode !== 'wysiwyg'
        ? sourceRef.current?.getMarkdown()
        : await wysiwygRef.current?.getMarkdown()
    // 序列化失败会直接抛错（由调用方展示错误），不再拿滞后的 contentRef 冒充最新内容。
    const out = md ?? contentRef.current
    // 干净文档的「规范化差异」不能算修改：解析/序列化会把 setext 标题→ATX、列表符号等
    // 规范化（handleEditorReady 没来得及换基、或换基条件没命中时），如果状态本来就干净，
    // 就把已保存基线顺手对齐到序列化结果，避免关窗误弹「是否保存修改」。
    // 但「干净」必须同时满足：没有待同步的编辑（pendingEditRef 为假，且序列化期间没有新编辑），
    // 否则刚输入的字（content 状态还没更新）会被误当规范化写进已保存基线（丢脏位）。
    const stateClean =
      !pendingEditRef.current &&
      pendingEditSeqRef.current === pendingSeq &&
      before === savedRef.current &&
      lineEndingRef.current === savedLineEndingRef.current &&
      encodingRef.current === savedEncodingRef.current
    if (stateClean && out !== savedRef.current) {
      savedRef.current = out
      setDoc((d) => ({ ...d, savedContent: out }))
    }
    // flush：序列化是去抖的，content/contentRef 可能落后最后几百毫秒的输入。
    // 凡是等不了去抖的路径（保存/关窗/未保存守卫/切模式/外部变更检查）都先过这里，
    // 顺手把 content 状态也补上，免得后面接着渲染的编辑器拿到旧初值
    contentRef.current = out
    if (pendingEditSeqRef.current === pendingSeq) pendingEditRef.current = false
    setContent(out)
    return out
  }, [mode])

  const insertImageInEditor = useCallback((src: string, alt?: string) => {
    if (modeRef.current === 'wysiwyg') wysiwygRef.current?.insertImage(src, alt ?? '')
    else sourceRef.current?.insertImage(src, alt ?? '')
  }, [])

  const insertLinkInEditor = useCallback((url: string) => {
    if (modeRef.current === 'wysiwyg') wysiwygRef.current?.insertLink(url)
    else sourceRef.current?.insertLink(url)
  }, [])

  /** 按偏好设置选择命令行上传或内置 HTTP 图床上传 */
  const uploadToImageHost = useCallback(
    async (opts: { src?: string; data?: string; name?: string }): Promise<string> => {
      const im = getSettings().image
      if (im.uploadMode === 'http') {
        const endpoint = im.httpEndpoint.trim()
        if (!endpoint) {
          throw new Error(tr('请先在偏好设置 → 图像 → 图床上传地址中填写地址'))
        }
        return await uploadImageHttp({
          endpoint,
          field: im.httpField.trim() || 'file',
          token: im.httpToken.trim(),
          tokenHeader: im.httpTokenHeader.trim() || 'Authorization',
          tokenPrefix: im.httpTokenPrefix,
          extraHeaders: im.httpExtraHeaders,
          responsePath: im.httpResponsePath.trim(),
          ...opts,
        })
      }
      const command = im.uploadCommand.trim()
      if (!command) {
        throw new Error(tr('请先在偏好设置 → 图像 → 上传命令中填写上传命令'))
      }
      return await uploadImage(command, opts)
    },
    [tr],
  )

  /**
   * 导出前临时切到所见即所得渲染内容；返回恢复函数（源码模式用）。
   * 等待编辑器就绪有 10 秒超时（避免导出 Promise 永久挂起）；等待期间文档被切换则中止导出。
   */
  const ensurePreviewForExport = useCallback(async (): Promise<() => void> => {
    if (modeRef.current !== 'source') return () => {}
    await freshMarkdown()
    const docAtStart = pathRef.current
    await new Promise<void>((resolve, reject) => {
      let settled = false
      const cleanup = () => {
        clearTimeout(timer)
        if (readyWaitRef.current === done) readyWaitRef.current = null
      }
      const done = () => {
        if (settled) return
        settled = true
        cleanup()
        resolve()
      }
      const timer = window.setTimeout(() => {
        if (settled) return
        settled = true
        cleanup()
        reject(new Error('切换到渲染视图超时，导出已取消'))
      }, 10_000)
      readyWaitRef.current = done
      setMode('wysiwyg')
      setEditorKey((v) => v + 1)
    }).catch((e) => {
      setMode('source')
      setEditorKey((v) => v + 1)
      throw e
    })
    if (pathRef.current !== docAtStart) {
      setMode('source')
      setEditorKey((v) => v + 1)
      throw new Error('导出期间文档已切换，导出已取消')
    }
    return () => {
      setMode('source')
      setEditorKey((v) => v + 1)
    }
  }, [freshMarkdown])

  /**
   * 大文档懒渲染的图表/公式块在 PDF/图片/打印导出前必须强制渲染并等完成（打印不触发 IntersectionObserver）。
   * 这里刻意用动态 import：syntaxExtensions 静态 import 了 katex/mermaid，作为值导入会把重库拉进 App 入口 chunk，
   * 破坏首屏体积预算（AGENTS.md 坑 21；目前 App 只 type-only 引用了它的 SyntaxSwitches 类型）。
   */
  const flushLazyForExport = useCallback(async () => {
    const { flushLazyRenders } = await import('./editor/syntaxExtensions')
    await flushLazyRenders()
  }, [])


  /** 换文档/保存后重新挂监听（Rust 侧同一时刻只监听一个文件，换文件即替换） */
  const rewatch = useCallback((path: string | null) => {
    // 监听只是增强，失败不打扰用户；null 表示停止当前窗口的监听（删除文件 / 清空文档时）
    void watchFile(path ?? '').catch(() => {})
  }, [])

  /** 写盘成功后才更新路径/基线；先落盘待写入图片，全部成功才算保存完成 */
  const saveToPath = useCallback(
    async (path: string, md: string): Promise<boolean> => {
      try {
        const ending = lineEndingRef.current
        const flushed = await flushPendingImages(dirname(path), path, md)
        const remap = flushed.remap
        const finalMd = remapPendingImagePaths(md, remap)
        // 偏好设置 → 编辑器 → 保存时在文末添加空行
        let fileText = applyLineEnding(finalMd, ending)
        if (getSettings().editor.finalNewline) {
          const eol = ending === 'crlf' ? '\r\n' : '\n'
          if (!/\r?\n$/.test(fileText)) fileText += eol
        }
        // 偏好设置 → 通用 → 保留版本历史：保存成功前，把上一版已保存内容留档（同一文件才留）
        if (
          getSettings().general.keepHistory &&
          pathRef.current &&
          samePath(path, pathRef.current) &&
          savedRef.current !== finalMd
        ) {
          try {
            await saveHistoryVersion(path, savedRef.current, getSettings().general.historyLimit)
          } catch {
            /* 历史留档失败不影响本次保存 */
          }
        }
        const result = await writeFile(path, fileText, encodingRef.current).catch(async (e) => {
          await removeImageFiles(flushed.written)
          throw e
        })
        const actualEncoding = normalizeEncoding(result.encoding)
        pathRef.current = path
        mtimeRef.current = result.mtime
        savedRef.current = finalMd
        savedLineEndingRef.current = ending
        setSavedLineEnding(ending)
        savedEncodingRef.current = actualEncoding
        encodingRef.current = actualEncoding
        setEncodingState(actualEncoding)
        setSavedEncoding(actualEncoding)
        if (finalMd !== contentRef.current) {
          contentRef.current = finalMd
          setContent(finalMd)
          // 图片落盘遇到重名会被改成 *-2 等新路径；已挂载的编辑器不会重读 defaultValue，
          // 不重挂的话下一次序列化仍会带回旧路径。只在路径真的改写时重挂（极少发生）。
          if (remap.size > 0) setEditorKey((v) => v + 1)
        }
        pendingImages.current = pendingImages.current.filter((item) => !remap.has(item.name))
        setDoc({ path, savedContent: finalMd })
        void clearSnapshot().catch(() => {})
        rewatch(path)
        if (getSettings().general.saveRecent) {
          try {
            await pushRecentFile(path)
          } catch (e) {
            showError(e)
          }
        }
        return true
      } catch (e) {
        showError(e)
        return false
      }
    },
    [flushPendingImages, rewatch, showError],
  )

  const doSave = useCallback(async (): Promise<boolean> => {
    if (conflict) return false
    try {
      let path = pathRef.current
      if (!path) {
        path = await saveFileDialog(defaultSaveFilters())
        if (!path) return false
      }
      const md = await freshMarkdown()
      return await saveToPath(path, md)
    } catch (e) {
      showError(e)
      return false
    }
  }, [conflict, freshMarkdown, saveToPath, showError])

  saveIfDirtyRef.current = async () => {
    if (!pathRef.current || conflict) return
    const md = await freshMarkdown()
    if (hasUnsavedChanges(md)) await doSave()
  }

  /** 读一层目录进树；打开文件/文件夹时调用（懒加载，一次一层） */
  const loadTree = useCallback(async (dir: string) => {
    setTreeBusy(true)
    try {
      const nodes = await readDirTree(dir, treeOptions())
      // 只读一层进树，不改「当前文件夹」——懒加载子目录时 folder 必须留在原处，
      // 否则顶层过滤会只剩刚展开的子目录内容
      setTree((prev) => [...prev.filter((n) => !samePath(dirname(n.path), dir)), ...nodes])
      setLoadedDirs((prev) => (prev.some((p) => samePath(p, dir)) ? prev : [...prev, dir]))
    } catch (e) {
      showError(e)
    } finally {
      setTreeBusy(false)
    }
  }, [showError])

  // 偏好设置 → 文件（过滤/隐藏/排序）变了：重读已打开文件夹的树
  useEffect(() => {
    const dir = folderRef.current
    if (!dir) return
    setTree([])
    setExpanded(new Set())
    setLoadedDirs([])
    loadedDirsRef.current = []
    void loadTree(dir)
  }, [settings.files.filter, settings.files.glob, settings.files.showHidden, settings.files.foldersFirst, settings.files.sort, settings.files.sortDir, loadTree])

  // 文档列表视图：文件夹 / 偏好设置 → 文件（过滤、隐藏、排序）/ 手动刷新时重列
  useEffect(() => {
    if (settings.files.view !== 'list' || !folder) {
      setDocFiles([])
      setDocFilesBusy(false)
      return
    }
    let cancelled = false
    setDocFilesBusy(true)
    void listDocuments(folder, treeOptions())
      .then((res) => {
        if (cancelled) return
        setDocFiles(Array.isArray(res) ? res : [])
      })
      .catch(() => {
        if (!cancelled) setDocFiles([])
      })
      .finally(() => {
        if (!cancelled) setDocFilesBusy(false)
      })
    return () => {
      cancelled = true
    }
  }, [
    folder,
    settings.files.view,
    settings.files.filter,
    settings.files.glob,
    settings.files.showHidden,
    settings.files.sort,
    settings.files.sortDir,
    docsReload,
  ])

  const toggleFilesView = useCallback(() => {
    updateSettings({ files: { view: getSettings().files.view === 'list' ? 'tree' : 'list' } })
  }, [])

  /** 在已打开的文件树里展开并加载到指定文件的各级父目录（文件树根目录不变） */
  const revealInTree = useCallback(
    async (filePath: string, rootDir: string) => {
      const needed: string[] = []
      let dir = dirname(filePath)
      while (!samePath(dir, rootDir) && isSameOrInside(dir, rootDir)) {
        needed.unshift(dir)
        const parent = dirname(dir)
        if (samePath(parent, dir)) break
        dir = parent
      }
      if (needed.length > 0) {
        setExpanded((prev) => {
          const next = new Set(prev)
          for (const d of needed) next.add(d)
          return next
        })
      }
      const loaded = new Set(loadedDirsRef.current)
      for (const d of [rootDir, ...needed]) {
        if ([...loaded].some((p) => samePath(p, d))) continue
        await loadTree(d)
        loaded.add(d)
        loadedDirsRef.current = [...loaded]
      }
    },
    [loadTree],
  )

  const loadDoc = useCallback(
    async (path: string, forcedEncoding?: TextEncoding) => {
      try {
        const { content: raw, mtime, encoding: rawEncoding } = forcedEncoding
          ? await readFileWithEncoding(path, forcedEncoding)
          : await readFile(path)
        const ending = detectLineEnding(raw)
        const text = normalizeLineEndings(raw)
        const loadedEncoding = normalizeEncoding(rawEncoding)
        lineEndingRef.current = ending
        savedLineEndingRef.current = ending
        setLineEndingState(ending)
        setSavedLineEnding(ending)
        encodingRef.current = loadedEncoding
        savedEncodingRef.current = loadedEncoding
        setEncodingState(loadedEncoding)
        setSavedEncoding(loadedEncoding)
        pendingImages.current = [] // 换文档，上一份未落盘的图片不跟过来
        caretRef.current = null
        mtimeRef.current = mtime
        contentRef.current = text
        savedRef.current = text
        pathRef.current = path
        const root = folderRef.current
        if (root && isSameOrInside(path, root)) {
          // 已打开文件夹：保留整棵文件树，只展开到当前文件的祖先目录
          void revealInTree(path, root)
        } else {
          // 没打开文件夹，或文件不在当前树内：以文件父目录作为树根，加载同层文件
          const dir = dirname(path)
          folderRef.current = dir
          setFolder(dir)
          setTree([])
          setExpanded(new Set())
          setLoadedDirs([])
          loadedDirsRef.current = []
          void loadTree(dir)
        }
        pendingEditRef.current = false
        setContent(text)
        expectBaselineRef.current = text // 挂载完成后把基线换成规范化后的文本（防「打开即脏」）
        setDoc({ path, savedContent: text })
        setMode('wysiwyg')
        setEditorKey((v) => v + 1)
        rewatch(path)
        if (getSettings().general.saveRecent) await pushRecentFile(path)
      } catch (e) {
        showError(e)
      }
    },
    [showError, rewatch, revealInTree, loadTree],
  )

  const newDoc = useCallback(() => {
    pendingImages.current = []
    caretRef.current = null
    mtimeRef.current = null
    contentRef.current = ''
    savedRef.current = ''
    pathRef.current = null
    const le = getSettings().editor.lineEnding
    lineEndingRef.current = le
    savedLineEndingRef.current = le
    setLineEndingState(le)
    setSavedLineEnding(le)
    encodingRef.current = 'utf8'
    savedEncodingRef.current = 'utf8'
    setEncodingState('utf8')
    setSavedEncoding('utf8')
    pendingEditRef.current = false
    setContent('')
    expectBaselineRef.current = ''
    setDoc({ path: null, savedContent: '' })
    setMode('wysiwyg')
    setEditorKey((v) => v + 1)
  }, [])

  const [quickOpen, setQuickOpen] = useState(false)
  const [quickFiles, setQuickFiles] = useState<string[]>([])
  const [quickTruncated, setQuickTruncated] = useState(false)

  /** 快速打开（Ctrl+P）：打开面板时现拉文件索引（个人目录都小，不缓存） */
  const openQuickly = useCallback(async () => {
    setQuickOpen(true)
    try {
      const root = folder ?? (pathRef.current ? dirname(pathRef.current) : null)
      if (root) {
        const res = await listMarkdownFiles(root)
        setQuickFiles(res.files)
        setQuickTruncated(res.truncated)
      } else {
        // 没打开文件夹也没打开文件：退化为最近文件列表（Typora 的快速打开也含最近文件）
        setQuickFiles(await getRecentFiles())
        setQuickTruncated(false)
      }
    } catch {
      setQuickFiles([])
      setQuickTruncated(false)
    }
  }, [folder])

  /** 展开/折叠文件夹：第一次展开时读那一层 */
  const toggleDir = useCallback(
    (path: string) => {
      setExpanded((prev) => {
        const next = new Set(prev)
        if (next.has(path)) {
          next.delete(path)
        } else {
          next.add(path)
        }
        return next
      })
      if (!expanded.has(path) && !tree.some((n) => samePath(dirname(n.path), path))) void loadTree(path)
    },
    [expanded, tree, loadTree],
  )

  /** File → 打开文件夹（同 Typora） */
  /** 直接打开某个文件夹当文件树根（偏好设置 → 通用 → 启动时「打开指定文件夹」/ 恢复会话用） */
  const rememberFolder = useCallback((dir: string) => {
    setRecentFolders((prev) => {
      const next = [dir, ...prev.filter((x) => x !== dir)].slice(0, 10)
      try {
        localStorage.setItem('inkmark.recentFolders.v1', JSON.stringify(next))
      } catch {
        /* localStorage 不可用时忽略 */
      }
      return next
    })
  }, [])

  const loadFolder = useCallback(
    async (dir: string) => {
      // 先读目录成功再切换状态：打开已删除/改名的最近目录时不能把 folder 切到失效路径、把失效目录置顶
      let entries: Awaited<ReturnType<typeof readDirTree>>
      try {
        entries = await readDirTree(dir, treeOptions())
      } catch (e) {
        showError(e)
        throw e
      }
      rememberFolder(dir)
      setTree(entries)
      setExpanded(new Set())
      setLoadedDirs([dir])
      loadedDirsRef.current = [dir]
      folderRef.current = dir
      setFolder(dir)
    },
    [rememberFolder, showError],
  )

  const openFolderFlow = useCallback(async () => {
    try {
      const dir = await openFolderDialog()
      if (!dir) return
      await loadFolder(dir)
    } catch (e) {
      showError(e)
    }
  }, [loadFolder, showError])

  /** 重命名/移动后同步所有标签页（包括后台 stash）和当前文件监听；文件夹要同步后代 */
  const remapOpenPath = useCallback(
    (oldPath: string, newPath: string) => {
      setTabs((ts) =>
        ts.map((t) => {
          if (!t.path) return t
          const next = replacePathPrefix(t.path, oldPath, newPath)
          return next === t.path ? t : { ...t, path: next }
        }),
      )
      for (const [id, st] of stashRef.current) {
        if (!st.path) continue
        const next = replacePathPrefix(st.path, oldPath, newPath)
        if (next !== st.path) stashRef.current.set(id, { ...st, path: next })
      }
      if (pathRef.current !== null) {
        const next = replacePathPrefix(pathRef.current, oldPath, newPath)
        if (next !== pathRef.current) {
          pathRef.current = next
          setDoc((d) => ({ ...d, path: next }))
          void pushRecentFile(next)
          rewatch(next)
        }
      }
      movePinnedPaths(oldPath, newPath)
    },
    [rewatch, movePinnedPaths],
  )

  /** 侧栏「重命名」：改名 + 刷新父目录；所有打开的标签页和监听跟着换路径 */
  const renameTreePath = useCallback(
    async (oldPath: string, newName: string) => {
      const trimmed = newName.trim()
      if (!trimmed || trimmed === basename(oldPath)) return
      const invalid = entryNameError(trimmed)
      if (invalid) {
        showError(new Error(invalid))
        throw new Error(invalid)
      }
      const newPath = joinPath(dirname(oldPath), trimmed)
      try {
        await renamePath(oldPath, newPath)
        remapOpenPath(oldPath, newPath)
      } catch (e) {
        showError(e)
        throw e // 抛回给 Sidebar：留住编辑态让用户换个名
      }
      await loadTree(dirname(oldPath))
      setDocsReload((v) => v + 1)
    },
    [loadTree, showError, remapOpenPath],
  )

  /** 侧栏「拖拽移动」：跨目录移动（rename 的广义形式）+ 刷新两侧目录 */
  const moveTreePath = useCallback(
    async (path: string, targetDir: string) => {
      const newPath = joinPath(targetDir, basename(path))
      try {
        await renamePath(path, newPath)
        remapOpenPath(path, newPath)
      } catch (e) {
        showError(e)
        throw e
      }
      await loadTree(dirname(path))
      if (!samePath(dirname(path), targetDir)) await loadTree(targetDir)
      setDocsReload((v) => v + 1)
    },
    [loadTree, showError, remapOpenPath],
  )

  const revealFolder = useCallback((path: string) => {
    void revealItemInDir(path).catch(showError)
  }, [showError])

  // 侧栏宽度：CSS 变量给侧栏/正文/状态栏/tab 条共用，拖拽中由 Sidebar 直接改这个变量，松手才 setState 持久化
  useLayoutEffect(() => {
    document.documentElement.style.setProperty('--sidebar-width', `${sidebarWidth}px`)
    localStorage.setItem('inkmark.sidebarWidth', String(sidebarWidth))
  }, [sidebarWidth])

  /** switchTab（定义在下面）要用它补查外部改动；用 ref 打破与 checkExternalChange 的循环依赖 */
  const checkExternalChangeRef = useRef<(() => Promise<void>) | null>(null)

  /** 文件被外部改过时的处理：本地干净就直接跟进，脏就弹冲突。监听事件与窗口聚焦都走它 */
  const checkExternalChange = useCallback(async () => {
    const path = pathRef.current
    if (!path || mtimeRef.current === null) return
    try {
      const current = await statMtime(path)
      // 文件被删/读不到：不在这处理，保存时自然重建
      if (current === null || current === mtimeRef.current) return
      // 先 flush：去抖窗口里的输入必须算「本地有改动」，否则会被外部内容直接盖掉
      const md = await freshMarkdown()
      if (hasUnsavedChanges(md)) {
        setConflict(true)
      } else {
        // 本地没改动，直接跟进外部内容，不用问
        await loadDoc(path)
      }
    } catch (e) {
      showError(e)
    }
  }, [hasUnsavedChanges, loadDoc, showError, freshMarkdown])
  checkExternalChangeRef.current = checkExternalChange

  // 外部改动实时监听（Rust notify 常驻监听当前文件；MarkText 用 chokidar，思路一样）。
  // 窗口聚焦时的 mtime 复查保留做兜底 —— 监听失败或被平台吞掉时仍然能发现外部改动
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const p = getCurrentWindow().listen('inkmark://file-changed', () => {
      // 自己保存也会触发事件，且可能早于 writeFile 返回、mtimeRef 更新。延迟一拍，
      // 等自己的保存落定后再比对磁盘 mtime：这样紧跟着保存后的外部写入也不会被当成自己而漏掉。
      if (timer !== undefined) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = undefined
        void checkExternalChangeRef.current?.()
      }, 200)
    })
    return () => {
      if (timer !== undefined) clearTimeout(timer)
      void p.then((f) => f())
    }
  }, [])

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
    if (current !== null) mtimeRef.current = current
  }, [])

  // ── 多标签页的操作 ──

  /** 当前光标位置（切 tab 时收起来，切回来恢复） */
  const currentCaret = async (): Promise<number | null> =>
    mode !== 'wysiwyg'
      ? sourceRef.current?.caretOffset() ?? null
      : await (wysiwygRef.current?.caretOffset(contentRef.current) ?? Promise.resolve(null))

  // 标签操作共用一条队列：序列化是异步的，快速连点必须串行，否则 activeId/stash 会互相踩
  const tabQueueRef = useRef<Promise<void>>(Promise.resolve())
  const runTabOp = useCallback((fn: () => Promise<void>): Promise<void> => {
    const next = tabQueueRef.current.then(fn, fn)
    tabQueueRef.current = next.then(() => undefined, () => undefined)
    return next
  }, [])

  /** 把当前 tab 收进 stash（在 tabs 数组里同步好它的 path/dirty） */
  const stashCurrent = useCallback(async () => {
    // 所有 live 状态在 await 前取好，避免等待序列化期间被别的操作改动
    const cur = activeIdRef.current
    const path = pathRef.current
    const savedContent = savedRef.current
    const mtime = mtimeRef.current
    const images = pendingImages.current.map((i) => ({ ...i }))
    const lineEnding = lineEndingRef.current
    const savedLineEnding = savedLineEndingRef.current
    const encoding = encodingRef.current
    const savedEncoding = savedEncodingRef.current
    const caret = await currentCaret()
    const md = await freshMarkdown()
    stashRef.current.set(cur, {
      path,
      content: md,
      savedContent,
      mtime,
      caret,
      images,
      lineEnding,
      savedLineEnding,
      encoding,
      savedEncoding,
    })
    setTabs((ts) =>
      ts.map((t) =>
        t.id === cur
          ? {
              ...t,
              path,
              dirty:
                md !== savedContent ||
                lineEnding !== savedLineEnding ||
                encoding !== savedEncoding,
            }
          : t,
      ),
    )
  }, [freshMarkdown, mode])

  /** 切到另一个 tab（内部实现，调用方必须已持有队列锁） */
  const switchTabRaw = useCallback(
    async (targetId: number, opts?: { skipSave?: boolean }) => {
      const cur = activeIdRef.current
      if (targetId === cur) return
      // 偏好设置 → 通用 → 切换标签页时保存：有未保存改动就直接存盘，不再等关标签/关窗才问
      // 关闭/退出流程必须传 skipSave：用户点了「不保存」后不能再被自动保存写盘
      if (getSettings().general.saveOnSwitch && !opts?.skipSave) await saveIfDirtyRef.current?.()
      const stash = stashRef.current.get(targetId)
      if (!stash) return
      await stashCurrent()
      stashRef.current.delete(targetId)
      activeIdRef.current = targetId
      setActiveId(targetId)
      // 恢复目标的 live 状态（和 loadDoc 同构，但内容来自 stash 不是磁盘）
      pendingImages.current = stash.images ?? []
      caretRef.current = stash.caret
      mtimeRef.current = stash.mtime
      contentRef.current = stash.content
      savedRef.current = stash.savedContent
      pathRef.current = stash.path
      lineEndingRef.current = stash.lineEnding
      savedLineEndingRef.current = stash.savedLineEnding
      setLineEndingState(stash.lineEnding)
      setSavedLineEnding(stash.savedLineEnding)
      encodingRef.current = stash.encoding
      savedEncodingRef.current = stash.savedEncoding
      setEncodingState(stash.encoding)
      setSavedEncoding(stash.savedEncoding)
      pendingEditRef.current = false
      setContent(stash.content)
      // 普通 stash 内容已经是序列化文本，切回来不需要换基（否则会把未保存改动误标干净）；
      // 但启动恢复的原始磁盘文本（needsNormalize）还没过解析规范化，首次切入必须换基，
      // 否则 MD 源码写法与序列化结果不同会被当成「有修改」弹保存确认
      expectBaselineRef.current = stash.needsNormalize ? stash.content : null
      setDoc({ path: stash.path, savedContent: stash.savedContent })
      setSelText('')
      setEditorKey((v) => v + 1)
      // 只监听「当前 tab」的文件（MarkText 用 chokidar 常驻监听；我们按 tab 切换重新挂），
      // 切过来再补查一次 mtime，补上在别的 tab 期间发生的改动
      rewatch(stash.path)
      if (stash.path) {
        void checkExternalChangeRef.current?.()
        const root = folderRef.current
        if (root && isSameOrInside(stash.path, root)) void revealInTree(stash.path, root)
      }
    },
    [stashCurrent, rewatch, revealInTree],
  )

  /**
   * 侧栏「删除」/ 文件→删除当前文件：移到回收站 + 刷新父目录。
   * 如果删的是已打开的文档（当前或后台标签）：关闭并移除它，避免保存/自动保存把已删除文件原地重建；
   * 同时清掉当前路径与 watcher 指向。当前标签被删时切到相邻标签或新建空文档。
   */
  const deleteTreePath = useCallback(
    async (path: string) => {
      try {
        await deletePath(path)
      } catch (e) {
        showError(e)
        throw e
      }
      movePinnedPaths(path, null)
      const closingIds = new Set<number>()
      for (const t of tabsRef.current) {
        if (t.path && samePath(t.path, path)) closingIds.add(t.id)
      }
      if (closingIds.size) {
        await runTabOp(async () => {
          const activeClosed = closingIds.has(activeIdRef.current)
          if (!activeClosed) {
            for (const id of closingIds) stashRef.current.delete(id)
            setTabs((ts) => ts.filter((t) => !closingIds.has(t.id)))
            return
          }
          const remaining = tabsRef.current.filter((t) => !closingIds.has(t.id))
          if (remaining.length) {
            // 先切到相邻标签（switchTabRaw 会把刚删的当前标签收进 stash，随后清掉）；
            // 关闭流程不自动保存，避免把已删除文件写回
            const idx = tabsRef.current.findIndex((t) => t.id === activeIdRef.current)
            const neighbor = remaining[Math.min(Math.max(idx, 0), remaining.length - 1)]
            await switchTabRaw(neighbor.id, { skipSave: true })
            for (const id of closingIds) stashRef.current.delete(id)
            setTabs(remaining)
          } else {
            // 没有其它标签了：保留当前标签并重置为空文档（不关窗口）
            for (const id of closingIds) stashRef.current.delete(id)
            setTabs([{ id: activeIdRef.current, path: null, dirty: false }])
            newDoc()
            rewatch(null)
          }
        })
      }
      await loadTree(dirname(path))
      setDocsReload((v) => v + 1)
    },
    [loadTree, showError, runTabOp, switchTabRaw, newDoc, rewatch, movePinnedPaths],
  )

  const switchTab = useCallback(
    (targetId: number, opts?: { skipSave?: boolean }) =>
      runTabOp(() => switchTabRaw(targetId, opts)).catch(showError),
    [runTabOp, switchTabRaw, showError],
  )

  /** 新开一个空白 tab 并切过去（内部实现，调用方必须已持有队列锁） */
  const addTabAndSwitchRaw = useCallback(async () => {
    await stashCurrent()
    const id = nextTabIdRef.current++
    activeIdRef.current = id
    setTabs((ts) => [...ts, { id, path: null, dirty: false }])
    setActiveId(id)
    newDoc() // 它负责重置所有 live 状态
  }, [stashCurrent, newDoc])

  const addTabAndSwitch = useCallback(
    () => runTabOp(addTabAndSwitchRaw).catch(showError),
    [runTabOp, addTabAndSwitchRaw, showError],
  )

  /** 新建（Ctrl+N）：新 tab；当前是没碰过的空白新文档就复用它（Typora 不会在空白文档上再叠一个） */
  const newTab = useCallback(() => {
    if (pathRef.current === null && contentRef.current === '' && savedRef.current === '') return
    void addTabAndSwitch()
  }, [addTabAndSwitch])

  const cycleTab = useCallback(
    (delta = 1) => {
      const list = tabsRef.current
      if (list.length < 2) return
      const idx = list.findIndex((t) => t.id === activeIdRef.current)
      if (idx < 0) return
      const next = list[(idx + delta + list.length) % list.length]
      if (next) void switchTab(next.id)
    },
    [switchTab],
  )

  const showFilesView = useCallback((view: 'tree' | 'list') => {
    setSidebarVisible(true)
    setSidebarTab('files')
    if (getSettings().files.view !== view) updateSettings({ files: { view } })
  }, [])

  /** 在新 tab 打开文件；已打开就切过去 */
  const openInTab = useCallback(
    (path: string) =>
      runTabOp(async () => {
        const existing = tabsRef.current.find((t) => t.path !== null && samePath(t.path, path))
        if (existing) {
          await switchTabRaw(existing.id)
          return
        }
        // 当前 tab 是没碰过的空白新文档 → 直接用它（Typora 行为）
        if (pathRef.current === null && contentRef.current === '' && savedRef.current === '') {
          await loadDoc(path)
          return
        }
        await addTabAndSwitchRaw()
        await loadDoc(path)
      }).catch(showError),
    [runTabOp, switchTabRaw, addTabAndSwitchRaw, loadDoc, showError],
  )

  const openCreateEntry = useCallback((parent: string, isDir: boolean) => {
    setEntryParent(parent)
    setEntryIsDir(isDir)
    setEntryDraft('')
    setDialog('new-entry')
  }, [])

  const createEntry = useCallback(async () => {
    const parent = entryParent
    const raw = entryDraft.trim()
    if (!parent) return
    const invalid = entryNameError(raw)
    if (invalid) {
      showError(new Error(invalid))
      return
    }
    try {
      let name = raw
      if (!entryIsDir && !/\.(md|markdown|txt)$/i.test(name)) {
        name = `${name}.${getSettings().files.defaultExt}`
      }
      const created = await createTreeEntry(parent, name, entryIsDir)
      setDialog(null)
      setExpanded((prev) => {
        const next = new Set(prev)
        next.add(parent)
        return next
      })
      await loadTree(parent)
      if (!loadedDirsRef.current.some((p) => samePath(p, parent))) {
        loadedDirsRef.current = [...loadedDirsRef.current, parent]
      }
      setDocsReload((v) => v + 1)
      if (!entryIsDir) await openInTab(created)
    } catch (e) {
      showError(e)
    }
  }, [entryParent, entryDraft, entryIsDir, loadTree, openInTab, showError])

  const duplicateCurrentFile = useCallback(async () => {
    if (!pathRef.current) {
      const ok = await doSave()
      if (!ok || !pathRef.current) return
    }
    const src = pathRef.current
    if (!src) return
    try {
      const md = await freshMarkdown()
      // 与保存一致：应用当前行尾 + 保存时文末空行设置（副本不能用裸 LF 覆盖）
      let fileText = applyLineEnding(md, lineEndingRef.current)
      if (getSettings().editor.finalNewline) {
        const eol = lineEndingRef.current === 'crlf' ? '\r\n' : '\n'
        if (!/\r?\n$/.test(fileText)) fileText += eol
      }
      // 独占新建：查重与写盘之间若目标被占用，重新取唯一路径再试（writeFile exclusive 不覆盖已有文件）
      let target = await uniqueDuplicatePath(src)
      for (let attempt = 0; ; attempt++) {
        try {
          await writeFile(target, fileText, encodingRef.current, true)
          break
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err)
          if (attempt < 7 && (msg.includes('已存在') || /already exists/i.test(msg))) {
            target = await uniqueDuplicatePath(src)
            continue
          }
          throw err
        }
      }
      await loadTree(dirname(src))
      setDocsReload((v) => v + 1)
      await openInTab(target)
    } catch (e) {
      showError(e)
    }
  }, [doSave, freshMarkdown, loadTree, openInTab, showError])

  const renameCurrentFile = useCallback(() => {
    const p = pathRef.current
    if (!p) return
    setRenameDraft(basename(p))
    setDialog('rename-file')
  }, [])

  const confirmRenameCurrent = useCallback(async () => {
    const p = pathRef.current
    if (!p) return
    const name = renameDraft.trim()
    if (!name) {
      showError(new Error('名称不能为空'))
      return
    }
    if (name === basename(p)) {
      setDialog(null)
      return
    }
    const invalid = entryNameError(name)
    if (invalid) {
      showError(new Error(invalid))
      return
    }
    try {
      await renameTreePath(p, name)
      setDialog(null)
    } catch (e) {
      void e
    }
  }, [renameDraft, renameTreePath, showError])

  const revertCurrentFile = useCallback(async () => {
    const p = pathRef.current
    if (!p) return
    const ok = await confirmDialog(tr('将丢弃未保存的修改，并重新载入磁盘上的文件。确定继续吗？'), {
      title: tr('恢复'),
      kind: 'warning',
      okLabel: tr('恢复'),
      cancelLabel: tr('取消'),
    })
    if (!ok) return
    await loadDoc(p)
  }, [loadDoc, tr])

  /** 关闭 tab：脏的先弹确认（保存/不保存/取消）；关的是最后一个 tab → 关窗口（Typora 行为） */
  const closeTab = useCallback(
    (id: number) => {
      const doCloseRaw = async () => {
        const remaining = tabsRef.current.filter((t) => t.id !== id)
        if (remaining.length === 0) {
          const win = getCurrentWindow()
          await clearSnapshot().catch(() => {})
          await win.destroy().catch(showError)
          return
        }
        // 切到相邻 tab（switchTabRaw 会把刚关的这个收进 stash，丢掉）；关闭流程不自动保存
        const idx = tabsRef.current.findIndex((t) => t.id === id)
        const neighbor = remaining[Math.min(idx, remaining.length - 1)]
        await switchTabRaw(neighbor.id, { skipSave: true })
        stashRef.current.delete(id)
        setTabs(remaining)
      }
      void runTabOp(async () => {
        // 关非当前 tab：先切过去，确认弹窗的文案和保存路径才对得上（关闭流程不触发自动保存）
        if (id !== activeIdRef.current) await switchTabRaw(id, { skipSave: true })
        const md = await freshMarkdown()
        if (hasUnsavedChanges(md)) {
          setPendingAction(() => () => {
            void runTabOp(doCloseRaw).catch(showError)
          })
          return
        }
        await doCloseRaw()
      }).catch(showError)
    },
    [runTabOp, switchTabRaw, freshMarkdown, hasUnsavedChanges, showError],
  )

  const openFlow = useCallback(async () => {
    const path = await openFileDialog()
    if (path) await openInTab(path)
  }, [openInTab])

  /** 同步原生菜单的勾选/可用/最近文件 */
  useEffect(() => {
    void updateMenu(menuSyncState).catch(() => {})
  }, [menuSyncState])

  // ── 启动行为 & 会话（偏好设置 → 通用 → 启动时）──
  const sessionReadyRef = useRef(false)
  // 启动动画/恢复完成前先不 show 窗口（等会话文件读好再显示，避免先闪空白卡片再换内容）
  const [bootDone, setBootDone] = useState(() => getSettings().general.onLaunch === 'new')
  bootDoneRef.current = bootDone
  const drainLaunchQueue = useCallback(async () => {
    if (
      !bootDoneRef.current ||
      recoveredRef.current ||
      snapshotRestoringRef.current ||
      launchDrainingRef.current
    )
      return
    launchDrainingRef.current = true
    try {
      while (launchQueueRef.current.length) {
        if (!bootDoneRef.current || recoveredRef.current || snapshotRestoringRef.current) break
        const path = launchQueueRef.current.shift()!
        await openInTab(path)
      }
    } finally {
      launchDrainingRef.current = false
    }
  }, [openInTab])
  drainLaunchQueueRef.current = drainLaunchQueue

  // 注册事件监听后再取初始 argv 队列，避免两次打开之间的竞态漏文件
  useEffect(() => {
    let disposed = false
    const enqueue = (path: unknown) => {
      if (typeof path !== 'string' || !path) return
      if (!launchQueueRef.current.includes(path)) launchQueueRef.current.push(path)
      void drainLaunchQueueRef.current()
    }
    const p = getCurrentWindow().listen<string>('inkmark://open-file', (e) => enqueue(e.payload))
    void p
      .then(() => takeLaunchFiles())
      .then((paths) => {
        if (disposed) return
        for (const path of paths) enqueue(path)
      })
      .catch(() => {})
    return () => {
      disposed = true
      void p.then((f) => f())
    }
  }, [])
  // 恢复会话/崩溃快照处理完后再打开命令行传入的文件
  useEffect(() => {
    if (bootDone && !recovered) void drainLaunchQueueRef.current()
  }, [bootDone, recovered])
  // 把「打开的文件 + 当前文件 + 文件夹」记进 localStorage；启动时按设置恢复
  useEffect(() => {
    if (!sessionReadyRef.current) return
    try {
      const paths = tabs
        .map((t) => (t.id === activeId ? doc.path : t.path))
        .filter((p): p is string => !!p)
      localStorage.setItem(SESSION_KEY, JSON.stringify({ tabs: paths, active: doc.path, folder }))
    } catch {
      /* 写不进 localStorage 就只是下次不恢复 */
    }
  }, [tabs, doc.path, activeId, folder])

  useEffect(() => {
    const g = getSettings().general
    if (g.onLaunch === 'new') {
      sessionReadyRef.current = true
      setBootDone(true)
      return
    }
    void (async () => {
        try {
          if (recoveredRef.current) return
          if (g.onLaunch === 'folder') {
            if (g.launchFolder) await loadFolder(g.launchFolder)
            return
          }
          // 先等崩溃快照检查结果：有未保存草稿时让恢复弹窗先接管，不和恢复会话撞车
          if (g.recoverDrafts) {
            const snap = await readSnapshot().catch(() => null)
            if (snap && ((snap.tabs?.length ?? 0) > 0 || snap.content)) return
          }
          if (recoveredRef.current) return
          let sess: { tabs?: string[]; active?: string; folder?: string } | null = null
          try {
            sess = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null')
          } catch {
            sess = null
          }
          if (!sess) return
          const paths = [...new Set((sess.tabs ?? []).filter(Boolean))]
          if (!paths.length) return
          if (sess.folder) await loadFolder(sess.folder).catch(() => {})
          // 一次并行读完所有标签文件，直接一次性建好 tabs/stash 并以保存的当前标签为 live 文档：
          // 不能逐个 openInTab（每个都会切一次当前文档并重挂编辑器 → 启动时页面连续闪几张文档）
          const loaded = await Promise.all(
            paths.map(async (p) => {
              try {
                const r = await readFile(p)
                const text = normalizeLineEndings(r.content)
                return {
                  path: p,
                  text,
                  ending: detectLineEnding(r.content),
                  encoding: normalizeEncoding(r.encoding),
                  mtime: r.mtime,
                }
              } catch {
                return null // 文件已被删/移走：跳过，其余照常恢复
              }
            }),
          )
          const files = loaded.filter((f): f is NonNullable<typeof f> => f !== null)
          if (!files.length) return
          const activeIdx = Math.max(
            0,
            sess.active ? files.findIndex((f) => samePath(f.path, sess.active!)) : 0,
          )
          const nextStash = new Map<number, StashEntry>()
          files.forEach((f, i) => {
            if (i === activeIdx) return
            nextStash.set(i, {
              path: f.path,
              content: f.text,
              savedContent: f.text,
              mtime: f.mtime,
              caret: null,
              images: [],
              lineEnding: f.ending,
              savedLineEnding: f.ending,
              encoding: f.encoding,
              savedEncoding: f.encoding,
              needsNormalize: true,
            })
          })
          stashRef.current = nextStash
          nextTabIdRef.current = files.length
          activeIdRef.current = activeIdx
          setActiveId(activeIdx)
          setTabs(files.map((f, i) => ({ id: i, path: f.path, dirty: false })))
          const active = files[activeIdx]
          pendingImages.current = []
          caretRef.current = null
          mtimeRef.current = active.mtime
          contentRef.current = active.text
          savedRef.current = active.text
          pathRef.current = active.path
          lineEndingRef.current = active.ending
          savedLineEndingRef.current = active.ending
          setLineEndingState(active.ending)
          setSavedLineEnding(active.ending)
          encodingRef.current = active.encoding
          savedEncodingRef.current = active.encoding
          setEncodingState(active.encoding)
          setSavedEncoding(active.encoding)
          pendingEditRef.current = false
          setContent(active.text)
          expectBaselineRef.current = active.text
          setDoc({ path: active.path, savedContent: active.text })
          setMode('wysiwyg')
          setEditorKey((v) => v + 1)
          rewatch(active.path)
          const root = folderRef.current
          if (root && isSameOrInside(active.path, root)) {
            for (const f of files) {
              if (isSameOrInside(f.path, root)) await revealInTree(f.path, root)
            }
          } else {
            // 没恢复文件夹（或当前文件不在那个文件夹里）：同 loadDoc，以当前文件父目录建树
            const dir = dirname(active.path)
            folderRef.current = dir
            setFolder(dir)
            setTree([])
            setExpanded(new Set())
            setLoadedDirs([])
            loadedDirsRef.current = []
            void loadTree(dir)
          }
        } finally {
          sessionReadyRef.current = true
          setBootDone(true)
        }
      })().catch(showError)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // ── 查找 / 替换 ──
  /** 让当前编辑器重算匹配；WYSIWYG 不需要替换文本参数，源码模式（CodeMirror）需要 */
  const applySearch = useCallback(() => {
    const n =
      mode !== 'wysiwyg'
        ? (sourceRef.current?.setSearch(searchOpts, replacement) ?? 0)
        : (wysiwygRef.current?.setSearch(searchOpts) ?? 0)
    setMatchCount(n)
    setMatchIndex(0)
    return n
  }, [mode, searchOpts, replacement])

  // 面板开着时，条件/文档变化就重算（边打字边看到计数）
  useEffect(() => {
    if (!searchOpen) return
    applySearch()
  }, [searchOpen, applySearch, content, editorKey])

  const findStep = useCallback(
    (backwards: boolean) => {
      if (!matchCount) return
      setMatchIndex((i) => (backwards ? (i - 1 + matchCount) % matchCount : (i + 1) % matchCount))
      if (mode !== 'wysiwyg') sourceRef.current?.findNext(backwards)
      else wysiwygRef.current?.findNext(backwards)
    },
    [matchCount, mode],
  )

  const replaceCurrent = useCallback(() => {
    if (mode !== 'wysiwyg') sourceRef.current?.replaceCurrent(replacement)
    else wysiwygRef.current?.replaceCurrent(replacement)
  }, [mode, replacement])

  const replaceAllMatches = useCallback(() => {
    if (mode !== 'wysiwyg') sourceRef.current?.replaceAllMatches(replacement)
    else wysiwygRef.current?.replaceAllMatches(replacement)
  }, [mode, replacement])

  /** 菜单「格式 → 图片…」：选文件后与**粘贴图片同一条路** ——
      文档已保存：直接复制到 assets/；文档未保存：先把图片读进内存暂存，首次保存时统一落盘。
      （以前这两种入口行为不一致：粘贴会暂存，插入只报“请先保存”） */
  const insertImageFromDialog = useCallback(async () => {
    try {
      const src = await openImageDialog()
      if (!src) return
      const name = basename(src)
      if (getSettings().image.insertAction === 'upload') {
        const url = await uploadToImageHost({ src })
        insertImageInEditor(url, name)
        return
      }
      const path = pathRef.current
      if (!path) {
        // 未保存文档：偏好设置为「保持原位置不动」时直接引用原文件；其余先暂存内存，首次保存时落盘
        if (getSettings().image.insertAction === 'none') {
          insertImageInEditor(imageFormatSrc(src), name)
          return
        }
        const data = await readFileBase64(src)
        const unique = uniquePendingName(name)
        pendingImages.current.push({ name: unique, data, mime: mimeFromName(name) })
        insertImageInEditor(imageFormatSrc(`assets/${unique}`), name)
        return
      }
      // 优先使用相对路径（Typora 默认开）：图片本来就在文档目录树里就直接引用，不复制。
      // ../ 开头说明在文档目录之外，仍然按「插入图片时」的设置处理
      if (preferRelativeImage) {
        const relPath = relativePath(dirname(path), src)
        if (relPath && !relPath.startsWith('..')) {
          insertImageInEditor(imageFormatSrc(relPath), name)
          return
        }
      }
      const sub = imageCopySubdir(path)
      if (sub === null) {
        // 保持原位置不动：引用原始绝对路径
        insertImageInEditor(imageFormatSrc(src), name)
        return
      }
      const rel = await copyImage(dirname(path), src, sub)
      insertImageInEditor(imageFormatSrc(rel), name)
    } catch (e) {
      showError(e)
    }
  }, [showError, preferRelativeImage, uniquePendingName, uploadToImageHost])

  /** 解析本地图片 src 到绝对路径（用于上传/复制/删除/打开位置）。
      图片根目录（image.rootPath）规则：`/` 开头表示相对图片根（Typora 语义），要先拼根路径再解析——
      `resolveImagePath` 遇到 `/` 开头会当作系统绝对路径直接返回，必须提前去掉前导斜杠；普通相对路径优先文档目录。 */
  const resolveLocalImageAbs = useCallback((src: string): string | null => {
    if (/^(https?:|data:|mailto:)/i.test(src)) return null
    const docDir = pathRef.current ? dirname(pathRef.current) : null
    const root = getSettings().image.rootPath.trim() || null
    if (src.startsWith('/')) {
      if (root) {
        const rel = src.replace(/^\/+/, '')
        const joined = resolveImagePath(rel, root)
        if (joined) return joined
      }
      return resolveImagePath(src, docDir)
    }
    return resolveImagePath(src, docDir ?? root)
  }, [])

  const imageSrcForPath = useCallback((abs: string): string => {
    const docPath = pathRef.current
    if (docPath) {
      const rel = relativePath(dirname(docPath), abs)
      if (rel && !rel.startsWith('..')) return imageFormatSrc(rel)
    }
    return imageFormatSrc(abs)
  }, [])

  const uploadLocalImages = useCallback(async () => {
    const isW = modeRef.current === 'wysiwyg'
    const images = isW ? wysiwygRef.current?.getLocalImages() ?? [] : sourceRef.current?.getLocalImages() ?? []
    if (!images.length) {
      showError(tr('文档中没有本地图片'))
      return
    }
    const map: Record<string, string> = {}
    for (const { src } of images) {
      if (map[src]) continue
      const abs = resolveLocalImageAbs(src)
      if (!abs) continue
      try {
        map[src] = await uploadToImageHost({ src: abs })
      } catch (e) {
        showError(e)
      }
    }
    if (Object.keys(map).length) {
      if (isW) wysiwygRef.current?.replaceImageSrcs(map)
      else sourceRef.current?.replaceImageSrcs(map)
    }
  }, [resolveLocalImageAbs, showError, tr, uploadToImageHost])

  /** 把文档里的本地图片复制/移动到指定目录并更新 Markdown 引用 */
  const transferImages = useCallback(
    async (scope: 'selected' | 'all', move: boolean) => {
      const isW = modeRef.current === 'wysiwyg'
      const getSelectedSrc = () => (isW ? wysiwygRef.current?.getSelectedImageSrc() : sourceRef.current?.getSelectedImageSrc()) ?? null
      const getLocal = () => (isW ? wysiwygRef.current?.getLocalImages() : sourceRef.current?.getLocalImages()) ?? []
      const replaceSrcs = (map: Record<string, string>) => {
        if (isW) wysiwygRef.current?.replaceImageSrcs(map)
        else sourceRef.current?.replaceImageSrcs(map)
      }
      const selectedSrc = scope === 'selected' ? getSelectedSrc() : null
      if (scope === 'selected' && !selectedSrc) {
        showError(new Error(tr('请先选中一张图片')))
        return
      }
      const folder = await openFolderDialog()
      if (!folder) return
      if (move) {
        const msg = scope === 'all'
          ? tr('是否把所有图片移动到「{name}」？', { name: basename(folder) })
          : tr('是否把所选图片移动到「{name}」？', { name: basename(folder) })
        const ok = await ask(msg)
        if (!ok) return
      }
      const images = getLocal().filter(
        (img) => scope === 'all' || img.src === selectedSrc,
      )
      if (!images.length) return
      const map: Record<string, string> = {}
      const uniqueSrcs = [...new Set(images.map((i) => i.src))]
      for (const src of uniqueSrcs) {
        const abs = resolveLocalImageAbs(src)
        if (!abs) continue
        try {
          const rel = await copyImage(folder, abs, folder)
          const targetAbs = rel.startsWith(folder) || /^[A-Za-z]:[\\/]/.test(rel) || rel.startsWith('/')
            ? rel
            : joinPath(folder, basename(rel))
          map[src] = imageSrcForPath(targetAbs)
          if (move && !samePath(abs, targetAbs)) await deletePath(abs)
        } catch (e) {
          showError(e)
        }
      }
      if (Object.keys(map).length) replaceSrcs(map)
    },
    [imageSrcForPath, resolveLocalImageAbs, showError, tr],
  )

  /** 偏好设置 → 导出 → 导出完成后：在文件管理器中显示 / 打开文件 / 什么也不做 */
  const afterExportAction = useCallback(async (path: string) => {
    const act = getSettings().export.afterExport
    if (!path || act === 'none') return
    try {
      if (act === 'reveal') await revealItemInDir(path)
      else if (act === 'open') await openPath(path)
    } catch {
      /* 打开/显示失败不影响导出结果 */
    }
  }, [])

  const rememberExport = useCallback((rec: LastExportRecord) => {
    lastExportRef.current = rec
    setLastExport(rec)
    try {
      localStorage.setItem(LAST_EXPORT_STORAGE_KEY, JSON.stringify(rec))
    } catch {
      /* 写不进 localStorage 只影响跨重启记忆 */
    }
  }, [])

  /** 菜单「格式 → 链接…」确认 */
  const confirmLink = useCallback(() => {
    const url = linkUrl.trim()
    setDialog(null)
    if (url) insertLinkInEditor(url)
  }, [linkUrl, insertLinkInEditor])

  /** 菜单「主题 → 打开主题文件夹」：建目录 + 打开 + 重读里面的 *.css */
  const openThemeFolder = useCallback(async () => {
    try {
      const dir = await themesDir()
      await openPath(dir)
      await refreshUserThemes()
      setThemes(allThemes())
    } catch (e) {
      showError(e)
    }
  }, [showError])

  /** 菜单「文件 → 导出 → PDF…」：调后端原生打印到 PDF（Windows = WebView2 PrintToPdf，
      和 Typora 在 Electron 里的 printToPDF 是同一个 Chromium 引擎）。
      隐藏外壳靠 CSS 的 @media print（侧栏/状态栏/面板），不需要先改 DOM。 */
  const exportPdf = useCallback(async (targetPath?: string) => {
    if (exportBusyRef.current) {
      showError(new Error('正在导出，请稍候'))
      return
    }
    exportBusyRef.current = true
    let restore = () => {}
    try {
      restore = await ensurePreviewForExport()
      await flushLazyForExport()
      if (await pdfExportNativeSupported()) {
        const path = targetPath ?? await savePdfDialog()
        if (!path) return
        const ex = getSettings().export
        // Chromium 页眉模板里的 ${title} 取 document.title；临时改成当前文件名，导出后还原
        const prevTitle = document.title
        document.title = fileName
        try {
          await exportPdfNative(path, {
            pageSize: ex.pdfPageSize,
            landscape: ex.pdfLandscape,
            marginMm: ex.pdfMargin,
            header: ex.pdfHeader.trim(),
            footer: ex.pdfFooter.trim(),
            title: fileName,
          })
        } finally {
          document.title = prevTitle
        }
        rememberExport({ kind: 'pdf', path })
        await afterExportAction(path)
      } else {
        // Linux/macOS：后端回退系统打印对话框，不先让用户选一个最终不会写入的路径
        await exportPdfNative('')
      }
    } catch (e) {
      showError(e)
    } finally {
      restore()
      exportBusyRef.current = false
    }
  }, [showError, afterExportAction, fileName, rememberExport, ensurePreviewForExport, flushLazyForExport])

  /** 版本比较：a > b 返回 true */
  const isNewer = (a: string, b: string): boolean => {
    const pa = a.split('.').map(Number)
    const pb = b.split('.').map(Number)
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
      const d = (pa[i] ?? 0) - (pb[i] ?? 0)
      if (d !== 0) return d > 0
    }
    return false
  }

  /**
   * 检查更新：silent=true 时启动自动检查（拉不到就算了，不打扰）；
   * silent=false 时手动检查（弹「已是最新」或「有新版本」）。
   */
  const doCheckUpdate = useCallback(
    async (silent: boolean) => {
      try {
        // 加时间戳绕过可能的中间缓存，确保每次拿到最新清单
        const url = `${UPDATE_URL}?t=${Date.now()}`
        if (silent) {
          const info = await checkUpdate(url)
          if (isNewer(info.version, version)) {
            if (!updateDownloadingRef.current) {
              setUpdateDownload({ state: 'idle', downloaded: 0, total: null, percent: null })
            }
            setUpdateInfo(info)
          }
        } else {
          setUpdateStatus('checking')
          const info = await checkUpdate(url)
          if (isNewer(info.version, version)) {
            if (!updateDownloadingRef.current) {
              setUpdateDownload({ state: 'idle', downloaded: 0, total: null, percent: null })
            }
            setUpdateInfo(info)
            setUpdateStatus('idle')
          } else {
            setUpdateStatus('latest')
          }
        }
      } catch (e) {
        if (silent) return
        setUpdateStatus('idle')
        showError(e)
      }
    },
    [version, showError],
  )

  // 应用内更新：下载安装包（Rust 按块 emit 进度），完成后校验 MD5 并保留路径
  useEffect(() => {
    const p = listen<UpdateProgress>('inkmark://update-progress', (e) => {
      setUpdateDownload((prev) => {
        if (prev.state !== 'downloading') return prev
        const total = e.payload.total ?? prev.total
        const percent =
          e.payload.percent ??
          (total && total > 0 ? Math.min(100, (e.payload.downloaded / total) * 100) : null)
        return { ...prev, downloaded: e.payload.downloaded, total, percent }
      })
    })
    return () => {
      void p.then((f) => f())
    }
  }, [])

  const startUpdateDownload = useCallback(async () => {
    if (!updateInfo || updateDownloadingRef.current) return
    updateDownloadingRef.current = true
    setUpdateDownload({ state: 'downloading', downloaded: 0, total: null, percent: 0 })
    try {
      const target = await updateTarget()
      const asset = updateInfo.downloads?.[target]
      if (!asset?.url) throw new Error(tr('当前版本没有提供当前平台的更新包下载地址'))
      const canRestart = target.startsWith('windows-') || target === 'linux-appimage'
      const path = await downloadUpdate(asset.url, asset.md5, asset.size, asset.fileName ?? null)
      setUpdateDownload((prev) => ({
        ...prev,
        state: 'done',
        downloaded: prev.total ?? prev.downloaded,
        percent: 100,
        path,
        canRestart,
      }))
    } catch (e) {
      setUpdateDownload((prev) => ({
        ...prev,
        state: 'error',
        error: localizeError(e instanceof Error ? e.message : String(e)),
      }))
    } finally {
      updateDownloadingRef.current = false
    }
  }, [updateInfo, tr])

  const restartForUpdate = useCallback(async () => {
    const path = updateDownload.path
    if (!path) return
    try {
      const md = await freshMarkdown()
      const inactiveDirty = tabsRef.current.some((tab) => tab.id !== activeIdRef.current && tab.dirty)
      if (hasUnsavedChanges(md) || inactiveDirty) {
        showError(tr('请先保存所有文档，再重启更新'))
        return
      }
      await clearSnapshot().catch(() => {})
      await restartUpdate(path)
      setUpdateInfo(null)
    } catch (e) {
      showError(e)
    }
  }, [updateDownload.path, freshMarkdown, hasUnsavedChanges, showError, tr])

  // 「已是最新版本」提示自动消失（3 秒），不需要点一下
  useEffect(() => {
    if (updateStatus !== 'latest') return
    const t = setTimeout(() => setUpdateStatus('idle'), 3000)
    return () => clearTimeout(t)
  }, [updateStatus])

  // 启动后 2 秒静默检查（不延迟启动速度）
  useEffect(() => {
    const t = setTimeout(() => void doCheckUpdate(true), 2000)
    return () => clearTimeout(t)
  }, [doCheckUpdate])

  /**
   * 导入 Word/LaTeX/HTML/EPUB：Pandoc 转成 markdown 后存成 .md 并打开（同 Typora 的「文件 → 导入」）。
   * 默认文件名放源文件旁边、同名（只换扩展名）
   */
  const importViaPandoc = useCallback(
    async (format: PandocImportFormat) => {
      try {
        const src = await openFileWithFilters([...IMPORT_FILTERS[format]])
        if (!src) return
        const md = await importPandoc(format, src, getSettings().export.pandocPath)
        const target = await saveFileDialog(
          undefined,
          joinPath(dirname(src), `${basename(src).replace(/\.[^.]+$/, '')}.md`),
        )
        if (!target) return
        const existing = tabsRef.current.find((t) => t.path !== null && samePath(t.path, target))
        if (existing) {
          const tabDirty =
            existing.id === activeIdRef.current
              ? hasUnsavedChanges(await freshMarkdown())
              : existing.dirty
          if (tabDirty) {
            showError(tr('目标文件已在其他标签页打开且有未保存修改，请先保存或关闭后再导入'))
            return
          }
        }
        await writeFile(target, md)
        if (existing) {
          await switchTab(existing.id)
          await loadDoc(target)
        } else {
          await openInTab(target)
        }
      } catch (e) {
        const msg = String(e)
        showError(
          msg.includes('PANDOC_MISSING')
            ? tr('需要安装 Pandoc 以继续…（导入功能需要 Pandoc ≥ v2.0，装完重启 inkmark）')
            : msg,
        )
      }
    },
    [showError, openInTab, switchTab, loadDoc, hasUnsavedChanges, freshMarkdown],
  )

  /** 导出 Word/EPUB/LaTeX：走系统 Pandoc；没装就弹 Typora 的安装指引 */
  const exportViaPandoc = useCallback(
    async (format: PandocExportFormat, targetPath?: string) => {
      try {
        const path = targetPath ?? await saveFileDialog([...PANDOC_FILTERS[format]])
        if (!path) return
        let md = await freshMarkdown()
        const resourceDir = pathRef.current ? dirname(pathRef.current) : dirname(path)
        const flushed = await flushPendingImages(resourceDir, pathRef.current ?? path, md)
        if (flushed.remap.size > 0) md = remapPendingImagePaths(md, flushed.remap)
        try {
          const ex = getSettings().export
          const extraArgs = parseShellArgs(ex.pandocExtraArgs)
          await exportPandoc(format, path, md, resourceDir, ex.pandocPath, extraArgs, ex.pandocStandalone)
        } catch (e) {
          await removeImageFiles(flushed.written)
          throw e
        }
        rememberExport({ kind: 'pandoc', format, path })
        await afterExportAction(path)
      } catch (e) {
        const msg = String(e)
        // 文案取自 Typora zh-Hans locale（Panel.json）
        showError(
          msg.includes('PANDOC_MISSING')
            ? tr('需要安装 Pandoc 以继续…（导入和部分导出功能需要安装 Pandoc ≥ v2.0，装完重启 inkmark）')
            : msg,
        )
      }
    },
    [showError, freshMarkdown, afterExportAction, flushPendingImages, rememberExport],
  )

  const exportImage = useCallback(async (targetPath?: string) => {
    if (exportBusyRef.current) {
      showError(new Error('正在导出，请稍候'))
      return
    }
    exportBusyRef.current = true
    let restore = () => {}
    try {
      restore = await ensurePreviewForExport()
      await flushLazyForExport()
      const el = document.querySelector('#write .milkdown') as HTMLElement | null
      if (!el) {
        showError(tr('导出图片需要先退出源代码模式（Ctrl+/）'))
        return
      }
      const path = targetPath ?? await saveImageDialog()
      if (!path) return
      const { default: html2canvas } = await import('html2canvas-pro')
      // 偏好设置 → 导出 → 图片分辨率（1× / 2× / 3×）
      const scale = getSettings().export.imageScale
      const canvas = await html2canvas(el, { scale, backgroundColor: null })
      const [, data] = canvas.toDataURL('image/png').split(',')
      await writeBase64File(path, data)
      rememberExport({ kind: 'image', path })
      await afterExportAction(path)
    } catch (e) {
      showError(e)
    } finally {
      restore()
      exportBusyRef.current = false
    }
  }, [showError, afterExportAction, rememberExport, ensurePreviewForExport, flushLazyForExport])

  /** 侧栏「查找」tab 的全局搜索（输入去抖 + 序号丢弃过期结果） */
  const runFolderSearch = useCallback(
    (query: string, opts: FolderSearchOptions = folderSearchOptsRef.current) => {
      setFolderQuery(query)
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current)
      const seq = ++searchSeqRef.current
      if (!query.trim() || !folder) {
        setFolderHits([])
        setSearchTruncated(false)
        return
      }
      searchTimerRef.current = setTimeout(() => {
        searchTimerRef.current = null
        void searchInFolder(folder, query, opts)
          .then((res) => {
            if (seq !== searchSeqRef.current) return
            setFolderHits(res.hits)
            setSearchTruncated(res.truncated)
          })
          .catch((e) => {
            if (seq === searchSeqRef.current) showError(e)
          })
      }, 250)
    },
    [folder, showError],
  )

  /** 侧栏文件夹搜索：切换选项（大小写/全字/正则）后立即用当前查询重搜 */
  const setFolderSearchOption = useCallback(
    (patch: Partial<FolderSearchOptions>) => {
      setFolderSearchOpts((prev) => {
        const next = { ...prev, ...patch }
        folderSearchOptsRef.current = next
        runFolderSearch(folderQueryRef.current, next)
        return next
      })
    },
    [runFolderSearch],
  )

  // 换文件夹时取消还没发出的搜索，丢掉旧结果
  useEffect(() => {
    searchSeqRef.current++
    if (searchTimerRef.current) clearTimeout(searchTimerRef.current)
    searchTimerRef.current = null
    setSearchTruncated(false)
  }, [folder])

  /** 侧栏全局搜索点结果：打开文件 + 打开查找面板定位到那一行。
      源码模式跳到准确行（CodeMirror 有行号）；所见即所得下选中第一个匹配、
      后续按 Enter 在面板里往下走（这一点与 Typora 略图不同，已在 docs 里注明）。 */
  const openFolderHit = useCallback(
    async (hit: SearchHit) => {
      try {
        // 把侧栏搜索的选项同步给查找面板，保证打开后的定位条件与搜索时一致
        const nextOpts = {
          ...searchOptsRef.current,
          query: folderQuery,
          caseSensitive: folderSearchOptsRef.current.caseSensitive,
          wholeWord: folderSearchOptsRef.current.wholeWord,
          regex: folderSearchOptsRef.current.regex,
        }
        searchOptsRef.current = nextOpts
        setSearchOpts(nextOpts)
        setReplaceMode(false)
        setSearchOpen(true)
        pendingHitRef.current = hit
        await openInTab(hit.path)
        applyPendingHit()
      } catch (e) {
        pendingHitRef.current = null
        showError(e)
      }
    },
    [openInTab, folderQuery, showError, applyPendingHit],
  )

  const changeTheme = useCallback((id: ThemeId) => {
    applyTheme(id)
    setThemeId(id)
  }, [])

  /** 菜单里的编辑/格式化命令：源码模式走 CodeMirror，所见即所得走 Milkdown */
  const runEditorCommand = useCallback(
    (id: string) => {
      if (mode !== 'wysiwyg') sourceRef.current?.exec(id)
      else wysiwygRef.current?.exec(id)
    },
    [mode],
  )

  /** 导出 HTML 时把本地/待写入图片内嵌为 data URL，避免保存到别处后图片失效 */
  const inlineExportImages = useCallback(
    async (html: string, docDir: string | null): Promise<string> => {
      const parsed = new DOMParser().parseFromString(html, 'text/html')
      for (const img of parsed.querySelectorAll<HTMLImageElement>('img')) {
        const src = img.getAttribute('src') ?? ''
        if (!src || /^(https?:|data:|blob:)/i.test(src)) continue
        const pending = resolvePendingImage(src)
        if (pending) {
          img.setAttribute('src', pending)
          continue
        }
        const local = resolveImagePath(src, docDir)
        if (!local) continue
        // 本地导出只允许内嵌文档目录内的图片，拒绝任意绝对路径与 ../ 越界
        if (!docDir) continue
        if (local.split(/[\\/]/).includes('..')) continue
        const rel = relativePath(docDir, local)
        if (!rel || rel === '..' || rel.startsWith('../')) continue
        const ext = local.slice(local.lastIndexOf('.') + 1).toLowerCase()
        if (!Object.prototype.hasOwnProperty.call(MIME_BY_EXT, ext)) continue
        try {
          const data = await readFileBase64(local)
          img.setAttribute('src', `data:${mimeFromName(local)};base64,${data}`)
        } catch {
          // 读不到的图片保留原始 src，不让整个导出失败
        }
      }
      return parsed.body.innerHTML
    },
    [resolvePendingImage],
  )

  /**
   * 导出 HTML：正文来自 ProseMirror 序列化（干净的语义 HTML），带样式时内联 content.css + 当前主题（themeCss()）。
   * 源码模式下编辑器没挂载，拿不到文档，所以那时禁用导出。
   */
  const doExport = useCallback(
    async (withStyles: boolean, targetPath?: string) => {
      if (exportBusyRef.current) {
        showError(new Error('正在导出，请稍候'))
        return
      }
      exportBusyRef.current = true
      let restore = () => {}
      try {
        restore = await ensurePreviewForExport()
        const body = (modeRef.current === 'split' ? previewRef.current : wysiwygRef.current)?.toHTML()
        if (body === null || body === undefined) {
          showError(tr('导出需要先退出源代码模式（Ctrl+/）'))
          return
        }
        const path = targetPath ?? await saveFileDialog(HTML_FILTERS)
        if (!path) return
        // 公式与图表要现渲染进去（序列化出来只有空 span / 图表根本不在）—— 思路抄 MarkText 的 exportHtml.js
        // export.ts 也走动态 import（里面静态带 katex + 内联 CSS，不占首屏）
        const { KATEX_CSS, renderExportBody } = await import('./export')
        const ed = getSettings().editor
        const smartRender = ed.smartPunctuationMode === 'render'
        const rendered = await renderExportBody(body, {
          diagrams: syntax.diagram,
          smartQuotes: smartRender && ed.smartQuotes,
          smartDashes: smartRender && ed.smartDashes,
        })
        const ex = getSettings().export
        // 偏好设置 → 导出：内嵌本地图片（关掉就保留相对路径引用）
        const embedded = ex.htmlEmbedImages
          ? await inlineExportImages(rendered, pathRef.current ? dirname(pathRef.current) : null)
          : rendered
        // 导出主题：与编辑器一致 / 指定主题
        const exportThemeId = ex.exportTheme === 'current' ? themeId : ex.exportTheme
        let bodyHtml = `<div id="write">\n${embedded}\n</div>`
        let outlineCss = ''
        if (withStyles && ex.htmlOutline) {
          const outline = addHtmlOutline(embedded, ex.htmlOutlineMode)
          if (outline.css) {
            bodyHtml = outline.html
            outlineCss = `<style>\n${outline.css}\n</style>\n`
          }
        }
        const html = withStyles
          ? `<!doctype html>\n<html>\n<head>\n<meta charset="utf-8">\n<title>${htmlEscape(fileName)}</title>\n<style>\n${KATEX_CSS}\n</style>\n<style>\n${themeCss(exportThemeId)}\n</style>\n${outlineCss}</head>\n<body>\n${bodyHtml}\n</body>\n</html>\n`
          : embedded
        await writeFile(path, html)
        rememberExport({ kind: withStyles ? 'html' : 'html-plain', path })
        await afterExportAction(path)
      } catch (e) {
        showError(e)
      } finally {
        restore()
        exportBusyRef.current = false
      }
    },
    [showError, fileName, themeId, syntax.diagram, inlineExportImages, mode, rememberExport, ensurePreviewForExport],
  )

  const exportWithPrevious = useCallback(
    async (overwrite: boolean) => {
      const rec = lastExportRef.current
      if (!rec) {
        showError(new Error(tr('还没有可复用的导出记录')))
        return
      }
      if (overwrite) {
        if (!rec.path) {
          showError(new Error(tr('上一次导出没有记录文件路径，无法覆盖')))
          return
        }
        // 覆盖已存在的导出文件前必须让用户确认（记录是跨文档全局的，可能覆盖另一份文档的旧导出）
        const ok = await confirmDialog(tr('将覆盖上一次导出的文件：{path}\n确定要继续吗？', { path: rec.path }), {
          title: tr('导出并覆盖上一次导出的文件'),
          kind: 'warning',
          okLabel: tr('覆盖'),
          cancelLabel: tr('取消'),
        })
        if (!ok) return
      }
      const target = overwrite ? rec.path : undefined
      if (rec.kind === 'html') await doExport(true, target)
      else if (rec.kind === 'html-plain') await doExport(false, target)
      else if (rec.kind === 'pdf') await exportPdf(target)
      else if (rec.kind === 'image') await exportImage(target)
      else if (rec.kind === 'pandoc' && rec.format) {
        await exportViaPandoc(rec.format, target)
      }
    },
    [doExport, exportPdf, exportImage, exportViaPandoc, showError, tr],
  )


  const saveAs = useCallback(async () => {
    try {
      const path = await saveFileDialog(defaultSaveFilters())
      if (!path) return
      const md = await freshMarkdown()
      await saveToPath(path, md)
    } catch (e) {
      showError(e)
    }
  }, [showError, freshMarkdown, saveToPath])

  /** 切换编辑/预览模式（wysiwyg / source / split）：先 flush，再换算光标位置并按需重挂编辑器 */
  const switchMode = useCallback(
    (next: Mode) => {
      void (async () => {
        // 先 flush：新编辑器拿 content 当初值，去抖窗口里的输入必须先进 content，否则丢字
        await freshMarkdown()
        const cur = modeRef.current
        if (cur === next) return
        setSelText('') // 选区带不过去，清掉状态栏的「选中部分」
        caretRef.current =
          cur === 'wysiwyg'
            ? await (wysiwygRef.current?.caretOffset(contentRef.current) ?? Promise.resolve(null))
            : sourceRef.current?.caretOffset() ?? null
        setMode(next)
        // 进入 wysiwyg / split 时要挂新的 Milkdown（split 的预览也需要最新内容）
        if (next === 'wysiwyg' || next === 'split') setEditorKey((v) => v + 1)
      })().catch(showError)
    },
    [freshMarkdown, showError],
  )
  /** 视图 → 源代码模式（Ctrl+/）：源码 ↔ 所见即所得 */
  const toggleMode = useCallback(() => {
    switchMode(modeRef.current === 'source' ? 'wysiwyg' : 'source')
  }, [switchMode])
  /** 视图 → 分栏预览模式：左侧源码 + 右侧只读实时预览；再点一次回到所见即所得 */
  const toggleSplit = useCallback(() => {
    switchMode(modeRef.current === 'split' ? 'wysiwyg' : 'split')
  }, [switchMode])

  /** 历史版本恢复：替换当前编辑器内容并重挂（保持未保存状态，由用户决定是否保存覆盖） */
  const restoreHistoryContent = useCallback((markdown: string) => {
    pendingEditRef.current = false
    contentRef.current = markdown
    setContent(markdown)
    caretRef.current = null
    setEditorKey((v) => v + 1)
    setDialog(null)
  }, [])

  /** 关闭窗口：干净则直接关，脏则弹确认。先 flush：去抖窗口里的输入必须算「未保存」 */
  /** 关窗口：有脏 tab 就逐个切过去弹确认（保存/不保存继续下一个，取消中断关窗） */
  const requestClose = useCallback(() => {
    void (async () => {
      const win = getCurrentWindow()
      const md = await freshMarkdown()
      const dirtyIds = tabsRef.current
        .filter((t) => (t.id === activeIdRef.current ? hasUnsavedChanges(md) : t.dirty))
        .map((t) => t.id)
      if (dirtyIds.length === 0) {
        // 干净关闭也清掉快照，免得下次启动还弹「恢复」甚至用旧快照盖掉已保存内容
        await clearSnapshot().catch(() => {})
        void win.destroy().catch(showError)
        return
      }
      const step = (remaining: number[]) => {
        const [next, ...rest] = remaining
        if (next === undefined) {
          // 主动关闭：保存或不保存都是用户的选择，快照该清掉，下次启动不该再报恢复
          void (async () => {
            await clearSnapshot().catch(showError)
            await win.destroy().catch(showError)
          })()
          return
        }
        void (async () => {
          // 逐个确认脏 tab 时只是切过去展示弹窗，绝不能先按 saveOnSwitch 自动保存
          await switchTab(next, { skipSave: true })
          setPendingAction(() => () => step(rest))
        })().catch(showError)
      }
      step(dirtyIds)
    })().catch(showError)
  }, [hasUnsavedChanges, showError, freshMarkdown, switchTab])

  // 把 live 状态同步进 tab 条（路径/脏点）
  useEffect(() => {
    setTabs((ts) =>
      ts.map((t) => (t.id === activeIdRef.current ? { ...t, path: doc.path, dirty } : t)),
    )
  }, [doc.path, dirty])

  // Rust 侧拦下系统关窗（Alt+F4 / 任务栏关闭）后，走同一套确认流程
  useEffect(() => {
    const p = getCurrentWindow().listen('inkmark://close-requested', () => requestClose())
    return () => {
      void p.then((f) => f())
    }
  }, [requestClose])

  /** 粘贴图片：落盘到文档目录 assets/ 并返回相对路径；文档未保存时先暂存内存 */
  const handleImage = useCallback(
    async (file: File): Promise<string | null> => {
      const ext = IMG_EXT[file.type as keyof typeof IMG_EXT]
      if (!ext) {
        showError(tr('不支持的图片类型：{type}', { type: file.type || tr('未知') }))
        return null
      }
      try {
        const data = await toBase64(file)
        const name = file.name || `img-${Date.now()}.${ext}`
        if (getSettings().image.insertAction === 'upload') {
          return await uploadToImageHost({ data, name })
        }
        const uniqueName = `img-${Date.now()}.${ext}`
        const curPath = pathRef.current
        const dir = curPath ? dirname(curPath) : null
        if (!dir || !curPath) {
          const unique = uniquePendingName(uniqueName)
          pendingImages.current.push({ name: unique, data, mime: file.type || mimeFromName(uniqueName) })
          return imageFormatSrc(`assets/${unique}`)
        }
        // 偏好设置 → 图像 → 插入图片时（复制到指定文件夹；粘贴/拖入的图必须落盘，none 也按 assets 处理）
        const sub = imageCopySubdir(curPath) ?? 'assets'
        return imageFormatSrc(await saveImage(dir, uniqueName, data, sub))
      } catch (e) {
        showError(e)
        return null
      }
    },
    [showError, uniquePendingName, uploadToImageHost],
  )

  // 快捷键：Ctrl+O 打开 / Ctrl+S 保存 / Ctrl+Shift+S 另存为 / Ctrl+N 新建 / Ctrl+/ 源码模式
  const copyAsMarkdown = useCallback(async () => {
    if (mode === 'wysiwyg') {
      const md = await wysiwygRef.current?.getSelectionMarkdown()
      if (md != null) await writeClipboardText(md)
      return
    }
    const selected = window.getSelection()?.toString() ?? ''
    await writeClipboardText(selected || (await freshMarkdown()))
  }, [mode, freshMarkdown])

  const pastePlainText = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText()
      if (!text) return
      if (mode === 'wysiwyg') {
        // 多行纯文本不能直接 insertText：换行会变成单个 text 节点里的字面 \n，在 white-space:normal 下视觉连行。
        // 按行拆成多个段落（中间空行保留为空段落）。
        const lines = text.replace(/\r\n?/g, '\n').split('\n')
        if (lines.length === 1) wysiwygRef.current?.insertText(lines[0])
        else wysiwygRef.current?.insertParagraphs(lines)
      } else {
        sourceRef.current?.insertText(text)
      }
    } catch (e) {
      showError(e)
    }
  }, [mode, showError])

  /** 视图 → 开发者工具：在右侧停靠面板打开/收起内嵌 Eruda（不弹独立窗口，不占用左侧边栏） */
  const toggleDevTools = useCallback(() => {
    if (!getSettings().security.allowDevTools) {
      showError(new Error(tr('开发者工具已在 偏好设置 → 安全 中禁用')))
      return
    }
    setDevToolsOpen((v) => !v)
  }, [showError, tr])

  /** 视图 → 切换全屏（菜单与 F11 共用；以窗口实际全屏态取反，Esc/系统按钮退出全屏后 state 可能滞后） */
  const toggleFullscreenWindow = useCallback(() => {
    void getCurrentWindow()
      .isFullscreen()
      .catch(() => fullscreen)
      .then((actual) => {
        const next = !actual
        setFullscreen(next)
        return getCurrentWindow().setFullscreen(next)
      })
      .catch(showError)
  }, [fullscreen, showError])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      // 开发者工具（Eruda 控制台输入框等）里的按键交给它自己，不触发编辑器/全局快捷键
      if (target?.closest('.inkmark-devtools-host')) return
      if (target?.closest('#write, .source-editor')) {
        if (e.key.length === 1 || e.key === 'Backspace' || e.key === 'Enter' || isImeComposing(e)) {
          lastEditAtRef.current = Date.now()
        }
      }
      if (isImeComposing(e)) return
      // Esc：先关弹窗，再关查找面板（原生菜单自己的 Esc 由系统处理）
      if (e.key === 'Escape') {
        if (dialog) setDialog(null)
        else if (quickOpen) setQuickOpen(false)
        else if (searchOpen) setSearchOpen(false)
        return
      }
      if (e.shiftKey && e.key === 'F12') {
        e.preventDefault()
        toggleDevTools()
        return
      }
      if (e.key === 'F3') {
        e.preventDefault()
        if (!searchOpen) {
          setReplaceMode(false)
          setSearchOpen(true)
        } else {
          findStep(e.shiftKey)
        }
        return
      }
      // F8/F9：专注模式/打字机模式（原生菜单的 F8/F9 加速键在 Linux 下不保证派发，这里兜底；
      // 被原生菜单截走的按键到不了页面，不会重复触发）
      if (e.key === 'F8' || e.key === 'F9') {
        e.preventDefault()
        if (e.key === 'F8') setFocusMode((v) => !v)
        else toggleTypewriterMode()
        return
      }
      if (e.key === 'F11') {
        e.preventDefault()
        toggleFullscreenWindow()
        return
      }
      // 应用内窗口切换（Typora Ctrl+Tab）
      if ((e.ctrlKey || e.metaKey) && e.key === 'Tab') {
        e.preventDefault()
        cycleTab(e.shiftKey ? -1 : 1)
        return
      }
      // 编辑器快捷键：和原生菜单的加速键同一张表（src/shortcuts.ts）。
      // 被系统加速键截走的按键不会到这里，不会重复触发；截不到的（如 Linux 下）靠它兜底
      const cmd = EDITOR_KEYS[eventKey(e)]
      if (cmd) {
        e.preventDefault()
        if (cmd === 'find-next' || cmd === 'find-prev') {
          if (!searchOpen) {
            setReplaceMode(false)
            setSearchOpen(true)
          } else {
            findStep(cmd === 'find-prev')
          }
        } else {
          runEditorCommand(cmd)
        }
        return
      }
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return
      const k = e.key.toLowerCase()
      if (k === 'p' && !e.shiftKey) {
        e.preventDefault()
        void openQuickly() // 快速打开（Ctrl+P）；打印没有默认快捷键（Typora 官方表）
      } else if (k === ',') {
        e.preventDefault()
        setDialog('prefs')
      } else if (k === 'w') {
        e.preventDefault()
        closeTab(activeIdRef.current)
      } else if (k === 's' && e.shiftKey) {
        e.preventDefault()
        void saveAs()
      } else if (k === 's') {
        e.preventDefault()
        void doSave()
      } else if (k === 'o' && e.shiftKey) {
        e.preventDefault()
        void openFolderFlow().catch(showError)
      } else if (k === 'o') {
        e.preventDefault()
        void openFlow()
      } else if (k === 'n' && e.shiftKey) {
        e.preventDefault()
        void newWindow().catch(showError)
      } else if (k === 'n') {
        e.preventDefault()
        newTab()
      } else if (k === '/') {
        e.preventDefault()
        toggleMode()
      } else if (!e.shiftKey && k === 'f' && !e.defaultPrevented) {
        // 查找（源码模式 CodeMirror 自带 Mod-f 已 preventDefault，不重复开我们的面板）
        e.preventDefault()
        setDialog(null)
        setReplaceMode(false)
        setSearchOpen(true)
      } else if (!e.shiftKey && k === 'h' && !e.defaultPrevented) {
        e.preventDefault()
        setDialog(null)
        setReplaceMode(true)
        setSearchOpen(true)
      } else if (e.shiftKey && k === 'v') {
        e.preventDefault()
        void pastePlainText()
      } else if (e.shiftKey && e.code === 'Equal') {
        e.preventDefault()
        zoomIn()
      } else if (e.shiftKey && e.code === 'Minus') {
        e.preventDefault()
        zoomOut()
      } else if (e.shiftKey && e.code === 'Digit0') {
        e.preventDefault()
        zoomReset()
      } else if (e.shiftKey && k === 'm') {
        e.preventDefault()
        toggleSplit()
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
        } else if (e.code === 'Digit1') {
          setSidebarVisible(true)
          setSidebarTab('outline')
        } else {
          showFilesView(e.code === 'Digit2' ? 'list' : 'tree')
        }
      } else if (e.shiftKey && k === 'f') {
        e.preventDefault()
        setSidebarVisible(true)
        setSidebarTab('files')
        requestAnimationFrame(() => document.getElementById('file-library-search-input')?.focus())
      } else if (e.shiftKey && k === 'e') {
        e.preventDefault()
        if (modeRef.current !== 'wysiwyg') return
        void exportWithPrevious(false)
      } else if (e.shiftKey && k === 'c') {
        // 菜单标了 Ctrl+Shift+C（复制为 Markdown）：Linux/GTK 下原生加速键不保证派发，这里兜底
        e.preventDefault()
        void copyAsMarkdown()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // dialog/quickOpen/searchOpen 必须在依赖里：闭包拿的是注册时的值，
    // 少了它们 Esc 就关不掉后来才打开的弹窗（探针 ⑤f 抓出来的真 bug）
  }, [doSave, saveAs, openFlow, openFolderFlow, newTab, closeTab, runEditorCommand, openQuickly, toggleMode, toggleSplit, toggleFullscreenWindow, toggleTypewriterMode, pastePlainText, dialog, quickOpen, searchOpen, findStep, cycleTab, showFilesView, exportWithPrevious, copyAsMarkdown, showError, tr, toggleDevTools])

  // 关闭「允许打开开发者工具」时：收起右侧开发者工具面板
  useEffect(() => {
    if (!settings.security.allowDevTools) setDevToolsOpen(false)
  }, [settings.security.allowDevTools])

  // 关闭窗口前未保存确认：由 Rust 侧拦截系统关窗 + 标题栏关闭按钮走 requestClose()
  // （不用 JS 的 onCloseRequested：各平台 preventDefault 行为不一致）

  // 拖拽 .md 文件打开
  useEffect(() => {
    const p = getCurrentWindow().listen<{ paths: string[] }>('tauri://drag-drop', (e) => {
      const path = e.payload.paths?.[0]
      if (path && /\.(md|markdown)$/i.test(path)) {
        void openInTab(path)
      }
    })
    return () => {
      void p.then((f) => f())
    }
  }, [openInTab])

  // 焦点变化时比对 mtime
  useEffect(() => {
    const p = getCurrentWindow().onFocusChanged(({ payload: focused }) => {
      if (focused) void checkExternalChange()
    })
    return () => {
      void p.then((f) => f())
    }
  }, [checkExternalChange])

  // 全屏状态以窗口实际值为准：Esc/系统按钮退出全屏时不会走 onMenu，靠 resize/focus 回读同步勾选态
  useEffect(() => {
    const win = getCurrentWindow()
    const sync = () => {
      void win
        .isFullscreen()
        .then((v) => setFullscreen(Boolean(v)))
        .catch(() => {})
    }
    let un: (() => void) | null = null
    let unFocus: (() => void) | null = null
    void win.onResized(sync).then((f) => { un = f })
    void win.onFocusChanged(({ payload }) => { if (payload) sync() }).then((f) => { unFocus = f })
    sync()
    return () => {
      un?.()
      unFocus?.()
    }
  }, [])

  // 启动时看有没有上次崩溃留下的未保存内容（兼容旧版单页快照）
  useEffect(() => {
    if (!getSettings().general.recoverDrafts) return
    void readSnapshot()
      .then((snap) => {
        if (snap && ((snap.tabs?.length ?? 0) > 0 || snap.content)) setRecovered(snap)
      })
      .catch(showError)
  }, [showError])

  /** 把**所有标签页**的未保存内容 + 待落盘图片写入/清理崩溃快照（先 flush 编辑器最新正文） */
  const writeCrashSnapshot = useCallback(async () => {
    if (recoveredRef.current || snapshotRestoringRef.current || snapshotWritingRef.current) return
    if (!getSettings().general.recoverDrafts) return
    snapshotWritingRef.current = true
    try {
      const md = await freshMarkdown()
      const snapTabs: SnapshotTab[] = []
      for (const tab of tabsRef.current) {
        if (tab.id === activeIdRef.current) {
          snapTabs.push({
            path: pathRef.current,
            content: md,
            savedContent: savedRef.current,
            mtime: mtimeRef.current,
            caret: caretRef.current,
            images: pendingImages.current.map((i) => ({ ...i })),
            lineEnding: lineEndingRef.current,
            savedLineEnding: savedLineEndingRef.current,
            encoding: encodingRef.current,
            savedEncoding: savedEncodingRef.current,
          })
        } else {
          const st = stashRef.current.get(tab.id)
          if (st) {
            snapTabs.push({
              path: st.path,
              content: st.content,
              savedContent: st.savedContent,
              mtime: st.mtime,
              caret: st.caret,
              images: st.images,
              lineEnding: st.lineEnding,
              savedLineEnding: st.savedLineEnding,
              encoding: st.encoding,
              savedEncoding: st.savedEncoding,
            })
          }
        }
      }
      const anyDirty = snapTabs.some(
        (t) =>
          t.content !== t.savedContent ||
          (t.lineEnding ?? 'lf') !== (t.savedLineEnding ?? 'lf') ||
          normalizeEncoding(t.encoding ?? t.savedEncoding) !==
            normalizeEncoding(t.savedEncoding),
      )
      if (anyDirty) {
        const active = Math.max(0, tabsRef.current.findIndex((t) => t.id === activeIdRef.current))
        await writeSnapshot({ tabs: snapTabs, active })
      } else {
        await clearSnapshot()
      }
      lastSnapshotAtRef.current = Date.now()
    } finally {
      snapshotWritingRef.current = false
    }
  }, [freshMarkdown])
  const writeCrashSnapshotRef = useRef(writeCrashSnapshot)
  writeCrashSnapshotRef.current = writeCrashSnapshot

  // 崩溃恢复快照：停手 3 秒后写一次（和原来一样）
  // 关掉「恢复未保存的草稿」时清掉已有快照（再打开也不会弹恢复）
  useEffect(() => {
    if (!settings.general.recoverDrafts) {
      setRecovered(null)
      void clearSnapshot().catch(() => {})
    }
  }, [settings.general.recoverDrafts])

  useEffect(() => {
    if (recovered) return // 等用户决定是否恢复，别把快照清了
    if (!getSettings().general.recoverDrafts) return
    const t = setTimeout(() => {
      void writeCrashSnapshotRef.current().catch(showError)
    }, SNAPSHOT_DEBOUNCE_MS)
    return () => clearTimeout(t)
  }, [content, dirty, tabs, recovered, showError])

  // 持续输入时 content 可能长时间不更新；按最近编辑时间最多隔 8 秒补写一次快照
  useEffect(() => {
    if (recovered) return
    const timer = setInterval(() => {
      const now = Date.now()
      const recentlyEditing = now - lastEditAtRef.current <= SNAPSHOT_MAX_INTERVAL_MS * 2
      const shouldWrite = stateDirtyRef.current || recentlyEditing
      if (!shouldWrite || now - lastEditAtRef.current < 1000) return
      if (now - lastSnapshotAtRef.current < SNAPSHOT_MAX_INTERVAL_MS) return
      void writeCrashSnapshotRef.current().catch(showError)
    }, 1000)
    return () => clearInterval(timer)
  }, [recovered, showError])

  // 自动保存（间隔由 ☰ 菜单设置，默认关闭）；冲突确认/保存确认弹窗期间暂停
  useEffect(() => {
    if (!autosaveMs || !doc.path || !dirty || conflict || pendingAction) return
    const t = setTimeout(() => {
      void doSave()
    }, autosaveMs)
    return () => clearTimeout(t)
  }, [autosaveMs, content, dirty, doc.path, conflict, pendingAction, doSave])


  // 启动：窗口在 tauri.conf.json 里 visible:false（隐藏启动）。React 提交完外壳、浏览器画出第一帧后
  // 才 show 出来 —— 窗口出现时里面已经是完整界面，不再先露出一段 WebView2 初始化的空白窗口
  // （index.html 里有 1.5s 兜底 show，show 幂等）。
  useEffect(() => {
    if (!bootDone) return
    const win = getCurrentWindow()
    void win
      .show()
      .then(() => win.setFocus())
      .catch(() => {})
  }, [bootDone])
  // 兜底：恢复/读盘出意外最多等 1.2s 也把窗口显示出来（index.html 还有 1.5s 兜底）
  useEffect(() => {
    if (bootDone) return
    const t = setTimeout(() => setBootDone(true), 1200)
    return () => clearTimeout(t)
  }, [bootDone])

  // 启动：应用上次的缩放；读一次用户主题目录，再按存的主题重应用一次（用户主题要等读完才有）
  useEffect(() => {
    initZoom()
    void refreshUserThemes().then(() => {
      setThemes(allThemes())
      const tid = currentThemeId()
      applyThemeTransient(tid)
      setThemeId(tid)
    })
  }, [])

  // 用户主题目录热加载：主题文件夹里的 CSS 改动/新增自动生效，无需重启
  useEffect(() => {
    const snapshot = () => allThemes().map((th) => `${th.id}:${th.css.length}:${th.css.slice(0, 64)}`).join('|')
    let last = snapshot()
    const tick = () => {
      void refreshUserThemes().then(() => {
        const next = snapshot()
        if (next === last) return
        last = next
        setThemes(allThemes())
        const tid = currentThemeId()
        applyThemeTransient(tid)
        setThemeId(tid)
      })
    }
    const timer = setInterval(tick, 2000)
    return () => clearInterval(timer)
  }, [])

  // 专注/打字机开关持久化
  useEffect(() => {
    localStorage.setItem('inkmark.focusMode', focusMode ? '1' : '0')
  }, [focusMode])

  // 编辑器创建期配置（行号/缩进/语法开关）改了要重挂编辑器才生效（同 Typora「重启后生效」）；
  // 跳过首次挂载，免得和启动时的快照恢复抢
  const codeCfgFirst = useRef(true)
  useEffect(() => {
    if (codeCfgFirst.current) {
      codeCfgFirst.current = false
      return
    }
    setEditorKey((v) => v + 1)
  }, [
    codeLineNumbers,
    codeIndent,
    syntax,
    // 源码模式的初始化选项 / 解析规则这些改了要重挂编辑器才生效
    settings.editor.autoPairBrackets,
    settings.editor.codeWrap,
    settings.markdown.strict,
    settings.general.language,
  ])
  useEffect(() => {
    localStorage.setItem('inkmark.typewriterMode', typewriterMode ? '1' : '0')
  }, [typewriterMode])

  // 菜单「文件 → 最近使用的文件」用；打开／保存后（doc.path 变）也刷新一次
  useEffect(() => {
    if (!getSettings().general.saveRecent) {
      setRecentFiles([])
      return
    }
    // IPC 返回值当作边界数据校一下：形状不对就当空，别让菜单渲染时炸
    void getRecentFiles()
      .then((list) => setRecentFiles(Array.isArray(list) ? list : []))
      .catch(() => setRecentFiles([]))
  }, [doc.path, settings.general.saveRecent])

  // 原生窗口标题
  useEffect(() => {
    void getCurrentWindow().setTitle(`${fileName}${dirty ? ' *' : ''} — inkmark`)
  }, [fileName, dirty])

  // 界面语言切换：同步 <html lang>、重建原生菜单文案（前端自绘菜单随 useI18n 重渲染）
  useEffect(() => {
    applyDocumentLang()
    void setMenuLanguage(resolveLang())
      .then(() => updateMenu(menuSyncState))
      .catch(() => {})
    // 只在语言变化时重建原生菜单；其他状态由上面的 updateMenu effect 同步
  }, [settings.general.language])


  /** 大纲点击：跳到第 index 个标题（两种模式各自定位） */
  const jumpToHeading = useCallback(
    (index: number) => {
      if (mode !== 'wysiwyg') {
        sourceRef.current?.jumpToHeading(index)
        return
      }
      // 内容根是 #write（Typora 约定，跨外壳重构稳定；别再用 .editor-container——那个容器已经不存在）
      const heads = document.querySelectorAll<HTMLElement>(
        '#write h1, #write h2, #write h3, #write h4, #write h5, #write h6',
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
    action?.()
  }

  /** 恢复崩溃快照：所有标签页 + 待落盘图片；磁盘内容当“已保存版本”，dirty 状态才准 */
  const restoreSnapshot = useCallback(async () => {
    const snap = recovered
    snapshotRestoringRef.current = true
    setRecovered(null)
    if (!snap) {
      snapshotRestoringRef.current = false
      void drainLaunchQueueRef.current()
      return
    }
    try {
      let sourceTabs: SnapshotTab[] = []
      if (snap.tabs && snap.tabs.length > 0) {
        sourceTabs = snap.tabs
      } else if (snap.content !== undefined && snap.content !== null) {
        sourceTabs = [
          {
            path: snap.path ?? null,
            content: snap.content,
            savedContent: '',
            mtime: null,
            caret: null,
            images: [],
            lineEnding: 'lf',
            savedLineEnding: 'lf',
            encoding: 'utf8',
            savedEncoding: 'utf8',
          },
        ]
      }
      if (sourceTabs.length === 0) return
      const restored: (SnapshotTab & { contentClean: boolean })[] = await Promise.all(
        sourceTabs.map(async (t) => {
          // 快照里正文与已保存内容一致 = 当时是干净的：首次挂载可用序列化结果换基；
          // 本来就脏的 tab 不能换基，否则会把未保存改动误标为干净
          const contentClean =
            normalizeLineEndings(t.content ?? '') === normalizeLineEndings(t.savedContent ?? '')
          let saved = t.savedContent ?? ''
          let mtime = t.mtime ?? null
          let ending = t.lineEnding ?? detectLineEnding(saved)
          let savedEnding = t.savedLineEnding ?? ending
          let encoding = normalizeEncoding(t.encoding ?? t.savedEncoding)
          let savedEncoding = normalizeEncoding(t.savedEncoding ?? t.encoding)
          const path = t.path ?? null
          if (path) {
            try {
              const f = await readFile(path)
              saved = normalizeLineEndings(f.content)
              mtime = f.mtime
              savedEnding = detectLineEnding(f.content)
              ending = t.lineEnding ?? savedEnding
              savedEncoding = normalizeEncoding(f.encoding)
              if (t.encoding === undefined || t.encoding === null) encoding = savedEncoding
            } catch {
              saved = '' // 原文件没了，就当全新内容
            }
          } else {
            saved = normalizeLineEndings(saved)
          }
          const images: PendingImage[] = (t.images ?? []).map((i) => ({
            name: i.name,
            data: i.data,
            mime: i.mime || mimeFromName(i.name),
          }))
          return {
            path,
            content: normalizeLineEndings(t.content ?? ''),
            savedContent: saved,
            contentClean,
            mtime,
            caret: t.caret ?? null,
            images,
            lineEnding: ending,
            savedLineEnding: savedEnding,
            encoding,
            savedEncoding,
          }
        }),
      )
      const activeIdx = Math.min(Math.max(snap.active ?? 0, 0), restored.length - 1)
      const activeTab = restored[activeIdx]
      const nextTabs: TabInfo[] = restored.map((t, i) => ({
        id: i,
        path: t.path,
        dirty:
          t.content !== t.savedContent ||
          (t.lineEnding ?? 'lf') !== (t.savedLineEnding ?? 'lf') ||
          normalizeEncoding(t.encoding) !== normalizeEncoding(t.savedEncoding),
      }))
      stashRef.current.clear()
      restored.forEach((t, i) => {
        if (i === activeIdx) return
        stashRef.current.set(i, {
          path: t.path,
          content: t.content,
          savedContent: t.savedContent,
          mtime: t.mtime,
          caret: t.caret,
          images: t.images,
          lineEnding: t.lineEnding ?? 'lf',
          savedLineEnding: t.savedLineEnding ?? t.lineEnding ?? 'lf',
          encoding: normalizeEncoding(t.encoding),
          savedEncoding: normalizeEncoding(t.savedEncoding),
          needsNormalize: t.contentClean,
        })
      })
      activeIdRef.current = activeIdx
      nextTabIdRef.current = restored.length
      setActiveId(activeIdx)
      setTabs(nextTabs)
      caretRef.current = activeTab.caret
      pendingImages.current = activeTab.images
      pathRef.current = activeTab.path
      contentRef.current = activeTab.content
      savedRef.current = activeTab.savedContent
      mtimeRef.current = activeTab.mtime
      lineEndingRef.current = activeTab.lineEnding ?? 'lf'
      savedLineEndingRef.current = activeTab.savedLineEnding ?? activeTab.lineEnding ?? 'lf'
      setLineEndingState(lineEndingRef.current)
      setSavedLineEnding(savedLineEndingRef.current)
      encodingRef.current = normalizeEncoding(activeTab.encoding)
      savedEncodingRef.current = normalizeEncoding(activeTab.savedEncoding)
      setEncodingState(encodingRef.current)
      setSavedEncoding(savedEncodingRef.current)
      pendingEditRef.current = false
      setContent(activeTab.content)
      setDoc({ path: activeTab.path, savedContent: activeTab.savedContent })
      setSelText('')
      expectBaselineRef.current = activeTab.contentClean ? activeTab.content : null
      editorReadyRef.current = false
      setMode('wysiwyg')
      setEditorKey((v) => v + 1)
      const root = activeTab.path ? dirname(activeTab.path) : null
      folderRef.current = root
      setFolder(root)
      if (activeTab.path) {
        rewatch(activeTab.path)
        void loadTree(dirname(activeTab.path))
      }
    } catch (e) {
      showError(e)
    } finally {
      snapshotRestoringRef.current = false
      void drainLaunchQueueRef.current()
    }
  }, [recovered, showError, rewatch, loadTree])

  const discardSnapshot = useCallback(() => {
    setRecovered(null)
    void clearSnapshot().catch(showError)
  }, [showError])

  const reopenWithEncoding = useCallback(
    async (encoding: TextEncoding | null) => {
      const path = pathRef.current
      if (!path) return
      const md = await freshMarkdown()
      if (hasUnsavedChanges(md)) {
        showError(new Error('请先保存当前文档，再选择编码重新打开'))
        return
      }
      await loadDoc(path, encoding ?? undefined)
    },
    [freshMarkdown, hasUnsavedChanges, loadDoc, showError],
  )

  /** 复制选区/全文为纯文本或 HTML；requireSelection=true 时没有选中内容就不复制（剪切用，避免空选区剪掉全文） */
  const copySelectedText = useCallback(async (kind: 'plain' | 'html', opts?: { requireSelection?: boolean }) => {
    const domSel = window.getSelection()
    const selected = domSel?.toString() ?? ''
    if (opts?.requireSelection && !selected) return
    if (kind === 'plain') {
      const text = selected || (await freshMarkdown())
      await writeClipboardText(text)
      return
    }
    let html = ''
    if (mode === 'wysiwyg' && domSel && domSel.rangeCount > 0 && selected) {
      const range = domSel.getRangeAt(0)
      const box = document.createElement('div')
      box.appendChild(range.cloneContents())
      html = box.innerHTML
    }
    if (!html) html = (mode === 'wysiwyg' ? wysiwygRef.current?.toHTML() : null) ?? ''
    if (!html) html = `<pre>${htmlEscape(await freshMarkdown())}</pre>`
    await writeClipboardText(html)
  }, [freshMarkdown, mode])

  /** 复制并简化格式：去掉样式（图片/链接保留文字），写富文本 HTML + 纯文本兜底 */
  const copySimpleHtml = useCallback(async () => {
    const domSel = window.getSelection()
    const selected = domSel?.toString() ?? ''
    let html = ''
    if (mode === 'wysiwyg' && domSel && domSel.rangeCount > 0 && selected) {
      const box = document.createElement('div')
      box.appendChild(domSel.getRangeAt(0).cloneContents())
      box.querySelectorAll('img').forEach((img) => img.remove())
      box.querySelectorAll('*').forEach((el) => {
        el.removeAttribute('style')
        el.removeAttribute('class')
      })
      html = box.innerHTML.replace(/<(\/?)(p|h[1-6]|li|ul|ol|blockquote|table|tr|td|th|div)\b[^>]*>/gi, '') + '<p></p>'
    }
    const plain = selected || (await freshMarkdown())
    if (!html) {
      // 源码/分栏模式：把 Markdown 语法去掉，只留纯文字段落
      html = `<p>${htmlEscape(plain.replace(/[*_`#>~\-\[\]]/g, ''))}</p>`
    }
    if (navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
      try {
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob([html], { type: 'text/html' }),
            'text/plain': new Blob([plain], { type: 'text/plain' }),
          }),
        ])
        return
      } catch {
        /* 回退写纯文本 */
      }
    }
    await writeClipboardText(plain)
  }, [freshMarkdown, mode])

  /** 复制到 MS Word：同时写富文本 HTML 与纯文本（Word/微信等优先取 HTML） */
  const copyToWord = useCallback(async () => {
    const domSel = window.getSelection()
    const selected = domSel?.toString() ?? ''
    let html = ''
    if (mode === 'wysiwyg' && domSel && domSel.rangeCount > 0 && selected) {
      const box = document.createElement('div')
      box.appendChild(domSel.getRangeAt(0).cloneContents())
      html = box.innerHTML
    }
    if (!html) html = (mode === 'wysiwyg' ? wysiwygRef.current?.toHTML() : null) ?? ''
    const plain = selected || (await freshMarkdown())
    if (!html) html = `<pre>${htmlEscape(plain)}</pre>`
    if (navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
      try {
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob([html], { type: 'text/html' }),
            'text/plain': new Blob([plain], { type: 'text/plain' }),
          }),
        ])
        return
      } catch {
        /* 回退写 HTML 文本 */
      }
    }
    await writeClipboardText(html)
  }, [freshMarkdown, mode])

  const saveAllTabs = useCallback(async () => {
    const original = activeIdRef.current
    let failed = false
    try {
      for (const tab of [...tabsRef.current]) {
        if (tab.id !== activeIdRef.current) await switchTab(tab.id)
        const md = await freshMarkdown()
        if (hasUnsavedChanges(md)) {
          const ok = await doSave()
          if (!ok) {
            failed = true
            break
          }
        }
      }
    } catch (e) {
      showError(e)
      failed = true
    } finally {
      if (activeIdRef.current !== original) {
        try {
          await switchTab(original)
        } catch {
          /* 切回失败不掩盖保存结果 */
        }
      }
    }
    return !failed
  }, [switchTab, freshMarkdown, hasUnsavedChanges, doSave, showError])

  // 点弹窗遮罩空白处关闭（监听 document 而不是给遮罩挂 onMouseDown，避开静态元素交互告警）
  useEffect(() => {
    if (!dialog) return
    const onDown = (e: MouseEvent) => {
      const target = e.target
      if (!(target instanceof Element)) return
      if (target.classList.contains('modal-overlay')) setDialog(null)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [dialog])

  const renderEditorFallback = () => {
    // 编辑器 chunk 到达前先占住卡片位置：空白卡片（不做骨架条/闪动，启动空文档看起来就是一张白纸，不闪「加载中」）
    if (mode === 'wysiwyg') return <div id="write" className="write-loading" aria-busy="true" />
    if (mode === 'source') return <div className="source-editor source-loading" aria-busy="true" />
    return (
      <div className="split-view">
        <div className="source-editor source-loading" aria-busy="true" />
        <div id="write" className="write-loading" aria-busy="true" />
      </div>
    )
  }

  // 状态类照 Typora 的 body class 模型：native-window / megamenu-opened / typora-sourceview-on / active-tab-*
  // ── 原生菜单 ──
  // 动作分发：菜单项 id → App 的动作。id 清单见 src-tauri/src/menu.rs 的 mod id（两边要一致）。
  // 未实现的项在 Rust 侧就是 disabled，不会发事件过来。
  const onMenu = useCallback(
    (id: string) => {
      if (id.startsWith('pinned-file:')) {
        void openInTab(id.slice('pinned-file:'.length))
        return
      }
      if (id.startsWith('pinned-dir:')) {
        void loadFolder(id.slice('pinned-dir:'.length)).catch(showError)
        return
      }
      if (id.startsWith('recent:')) {
        const path = id.slice('recent:'.length)
        void openInTab(path)
        return
      }
      // 主题菜单（内置 + 用户主题，id 是 theme:<主题id>，与 theme.ts 的 id 一致）
      if (id.startsWith('theme:')) {
        const tid = id.slice('theme:'.length)
        changeTheme(tid)
        return
      }
      if (id.startsWith('recent-dir:')) {
        const dir = id.slice('recent-dir:'.length)
        void loadFolder(dir).catch((e) => {
          // 目录已不存在/无权访问：从最近目录里移除，避免一直置顶失效项
          setRecentFolders((prev) => {
            const next = prev.filter((x) => !samePath(x, dir))
            try {
              localStorage.setItem('inkmark.recentFolders.v1', JSON.stringify(next))
            } catch (err) {
              console.warn('recent folders persist failed', err)
            }
            return next
          })
          showError(e)
        })
        return
      }
      switch (id) {
        case 'new':
          return newTab()
        case 'new-window':
          return void newWindow().catch(showError)
        case 'duplicate-file':
          return void duplicateCurrentFile()
        case 'rename-current':
          renameCurrentFile()
          return
        case 'revert-saved':
          return void revertCurrentFile()
        case 'history':
          if (!pathRef.current) return
          setDialog('history')
          return
        case 'open':
          return void openFlow()
        case 'open-folder':
          return void openFolderFlow() // 打开文件夹不动文档，不需要未保存守卫
        case 'open-quickly':
          return void openQuickly()
        case 'save':
          return void doSave()
        case 'save-as':
          return void saveAs()
        case 'save-all':
          return void saveAllTabs()
        case 'reopen-auto':
          return void reopenWithEncoding(null)
        case 'reopen-utf8':
          return void reopenWithEncoding('utf8')
        case 'reopen-utf8-bom':
          return void reopenWithEncoding('utf8-bom')
        case 'reopen-gb18030':
          return void reopenWithEncoding('gb18030')
        case 'properties':
          return setDialog('properties')
        case 'clear-recent-folders':
          setRecentFolders([])
          try {
            localStorage.removeItem('inkmark.recentFolders.v1')
          } catch {
            /* 忽略 localStorage 失败 */
          }
          return
        case 'cut':
          void (async () => {
            const sel = window.getSelection()?.toString() ?? ''
            if (!sel) return
            await copySelectedText('plain', { requireSelection: true })
            if (modeRef.current === 'wysiwyg') runEditorCommand('delete-range')
            else sourceRef.current?.exec('delete-range')
          })().catch(showError)
          return
        case 'copy': {
          // 普通复制保持富文本：写 HTML + 纯文本兜底
          void (async () => {
            const sel = window.getSelection()?.toString() ?? ''
            if (!sel) return
            if (modeRef.current === 'wysiwyg') {
              const domSel = window.getSelection()
              let html = ''
              if (domSel && domSel.rangeCount > 0) {
                const box = document.createElement('div')
                box.appendChild(domSel.getRangeAt(0).cloneContents())
                html = box.innerHTML
              }
              if (html && navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
                try {
                  await navigator.clipboard.write([
                    new ClipboardItem({
                      'text/html': new Blob([html], { type: 'text/html' }),
                      'text/plain': new Blob([sel], { type: 'text/plain' }),
                    }),
                  ])
                  return
                } catch (err) {
                  console.warn('clipboard html write failed, falling back', err)
                }
              }
            }
            await writeClipboardText(sel)
          })().catch(showError)
          return
        }
        case 'paste':
          // 普通粘贴交给编辑器原生富文本粘贴（document.execCommand('paste') 不可用；触发粘贴事件需要剪贴板权限，
          // 这里在 WYSIWYG 下聚焦编辑器后尽量走原生内容：有选区插纯文本，否则提示用户 Ctrl+V）
          void pastePlainText()
          return
        case 'copy-to-word':
          return void copyToWord()
        case 'emoji-symbols':
          return setDialog('emoji')
        case 'link-open': {
          const url = (modeRef.current === 'wysiwyg' ? wysiwygRef.current?.getLinkUrl() : sourceRef.current?.getLinkUrl()) ?? null
          if (url) void openExternal(url).catch(showError)
          else showError(new Error('请把光标放在链接上'))
          return
        }
        case 'link-copy': {
          const url = (modeRef.current === 'wysiwyg' ? wysiwygRef.current?.getLinkUrl() : sourceRef.current?.getLinkUrl()) ?? null
          if (url) return void writeClipboardText(url).catch(showError)
          showError(new Error('请把光标放在链接上'))
          return
        }
        case 'copy-image': {
          if (modeRef.current !== 'wysiwyg') {
            // 源码模式：按光标/选区所在图片的 src 找本地文件，复制成 PNG Blob
            const src = sourceRef.current?.getSelectedImageSrc()
            const abs = src ? resolveLocalImageAbs(src) : null
            if (!src || !abs) {
              showError(new Error('请先选中一张图片'))
              return
            }
            void (async () => {
              try {
                const b64 = await readFileBase64(abs)
                const bin = atob(b64)
                const bytes = new Uint8Array(bin.length)
                for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
                let blob: Blob
                if (/\.png$/i.test(abs)) {
                  blob = new Blob([bytes], { type: 'image/png' })
                } else {
                  const url = URL.createObjectURL(new Blob([bytes]))
                  try {
                    const img = new Image()
                    await new Promise<void>((res, rej) => {
                      img.onload = () => res()
                      img.onerror = () => rej(new Error('图片解码失败'))
                      img.src = url
                    })
                    blob = (await drawToPng(img)) ?? new Blob([bytes])
                  } finally {
                    URL.revokeObjectURL(url)
                  }
                }
                if (navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
                  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
                } else {
                  showError(new Error('当前环境不支持复制图片'))
                }
              } catch (e) {
                showError(e)
              }
            })()
            return
          }
          void (async () => {
            const sel = window.getSelection()
            let img: HTMLImageElement | null = null
            if (sel && sel.rangeCount > 0) {
              const frag = sel.getRangeAt(0).cloneContents()
              img = frag.querySelector?.('img') ?? null
            }
            if (!img) img = document.querySelector('#write .ProseMirror-selectednode img') as HTMLImageElement | null
            if (!img) {
              showError(new Error('请先选中一张图片'))
              return
            }
            // 原图 src 是编辑器里的相对路径/asset URL：用 getSelectedImageSrc 或 DOM 的 data-src/attr 找本地源码
            const rawSrc = wysiwygRef.current?.getSelectedImageSrc() ?? img.getAttribute('src') ?? ''
            const localAbs = rawSrc && !/^(https?:|data:|blob:|asset:|http:\/\/asset)/i.test(rawSrc)
              ? resolveLocalImageAbs(rawSrc)
              : null
            const blob = await imageElementToPngBlob(img, localAbs)
            if (!blob) return
            if (navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
              await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
            } else {
              showError(new Error('当前环境不支持复制图片'))
            }
          })().catch(showError)
          return
        }
        case 'delete-current':
          if (!pathRef.current) return
          void (async () => {
            const p = pathRef.current
            if (!p) return
            const md = await freshMarkdown()
            const dirtyHint = hasUnsavedChanges(md) ? tr('\n当前文档有未保存的修改，删除后这些修改会丢失。') : ''
            const ok = await ask(`是否要删除「${basename(p)}」？${dirtyHint}`)
            if (ok) await deleteTreePath(p)
          })().catch(showError)
          return
        case 'pin-file': {
          const p = pathRef.current
          if (!p) return
          const list = pinnedFiles.some((x) => samePath(x, p))
            ? pinnedFiles.filter((x) => !samePath(x, p))
            : [p, ...pinnedFiles]
          setPinnedFiles(list)
          try { localStorage.setItem('inkmark.pinnedFiles.v1', JSON.stringify(list)) } catch (e) { console.warn(e) }
          return
        }
        case 'pin-folder': {
          const d = folderRef.current
          if (!d) return
          const list = pinnedFolders.some((x) => samePath(x, d))
            ? pinnedFolders.filter((x) => !samePath(x, d))
            : [d, ...pinnedFolders]
          setPinnedFolders(list)
          try { localStorage.setItem('inkmark.pinnedFolders.v1', JSON.stringify(list)) } catch (e) { console.warn(e) }
          return
        }
        case 'clear-recent':
          return void clearRecentFiles()
            .then(() => setRecentFiles([]))
            .catch(showError)
        case 'copy-plain':
          return void copySelectedText('plain')
        case 'copy-simple':
          return void copySimpleHtml()
        case 'copy-markdown':
          return void copyAsMarkdown()
        case 'copy-html':
          return void copySelectedText('html')
        case 'paste-plain':
          return void pastePlainText()
        case 'line-ending-lf':
          return setDocLineEnding('lf')
        case 'line-ending-crlf':
          return setDocLineEnding('crlf')
        case 'smart-quotes':
          return updateSettings({ editor: { smartQuotes: !getSettings().editor.smartQuotes } })
        case 'smart-dashes':
          return updateSettings({ editor: { smartDashes: !getSettings().editor.smartDashes } })
        case 'indent-first-line':
          return updateSettings({ editor: { indentFirstLine: !getSettings().editor.indentFirstLine } })
        case 'preserve-single-linebreak':
          return updateSettings({
            markdown: { preserveLineBreaks: !getSettings().markdown.preserveLineBreaks },
          })
        case 'quick-start':
          return setDialog('quick-start')
        case 'markdown-reference':
          return setDialog('markdown-reference')
        case 'pandoc-help':
          return setDialog('pandoc-help')
        case 'themes-help':
          return setDialog('themes-help')
        case 'images-help':
          return setDialog('images-help')
        case 'recovery-help':
          return setDialog('recovery-help')
        case 'website':
          return void openExternal('https://inkmark.lhaox.com').catch(showError)
        case 'changelog':
          return void openExternal('https://inkmark.lhaox.com/changelog.html').catch(showError)
        case 'feedback':
          return void openExternal('https://inkmark.lhaox.com/feedback.html').catch(showError)
        case 'devtools':
          return toggleDevTools()
        case 'move-to':
          if (!pathRef.current) return
          void (async () => {
            const dir = await openFolderDialog()
            if (!dir || !pathRef.current) return
            if (samePath(dirname(pathRef.current), dir)) return
            await moveTreePath(pathRef.current, dir)
          })().catch(showError)
          return
        case 'open-file-location':
          if (pathRef.current) void openPath(dirname(pathRef.current)).catch(showError)
          return
        case 'reveal-in-sidebar':
          if (!pathRef.current) return
          setSidebarVisible(true)
          setSidebarTab('files')
          if (getSettings().files.view !== 'tree') updateSettings({ files: { view: 'tree' } })
          if (folderRef.current) void revealInTree(pathRef.current, folderRef.current)
          return
        case 'export-html':
          return void doExport(true)
        case 'export-html-plain':
          return void doExport(false)
        case 'export-previous':
          return void exportWithPrevious(false)
        case 'export-overwrite-previous':
          return void exportWithPrevious(true)
        case 'export-settings':
          return setDialog('export-settings')
        case 'print':
          void (async () => {
            if (exportBusyRef.current) {
              showError(new Error('正在导出，请稍候'))
              return
            }
            exportBusyRef.current = true
            let restore = () => {}
            try {
              restore = await ensurePreviewForExport()
              await flushLazyForExport()
              window.print()
            } catch (e) {
              showError(e)
            } finally {
              restore()
              exportBusyRef.current = false
            }
          })()
          return
        case 'preferences':
          return setDialog('prefs')
        case 'shortcuts':
          return setDialog('shortcuts')
        case 'about':
          return setDialog('about')
        case 'check-update':
          return void doCheckUpdate(false)
        case 'close':
          return closeTab(activeIdRef.current)
        case 'toggle-sidebar':
          return setSidebarVisible((v) => !v)
        case 'show-outline':
          setSidebarVisible(true)
          return setSidebarTab('outline')
        case 'show-files':
          setSidebarVisible(true)
          return setSidebarTab('files')
        case 'show-doc-list':
          return showFilesView('list')
        case 'show-file-tree':
          return showFilesView('tree')
        case 'focus-folder-search':
          setSidebarVisible(true)
          setSidebarTab('files')
          requestAnimationFrame(() => {
            const input = document.getElementById('file-library-search-input')
            if (input) input.focus()
            else showError(new Error('请先打开文件夹'))
          })
          return
        case 'toggle-statusbar':
          return setStatusBarVisible((v) => !v)
        case 'word-count':
          setStatusBarVisible(true)
          setTimeout(() => document.getElementById('footer-word-count')?.click(), 80)
          return
        case 'toggle-fullscreen':
          toggleFullscreenWindow()
          return
        case 'toggle-always-on-top': {
          const next = !alwaysOnTop
          setAlwaysOnTop(next)
          void Promise.resolve(getCurrentWindow().setAlwaysOnTop(next)).catch((e) => {
            setAlwaysOnTop(!next)
            showError(e)
          })
          return
        }
        case 'next-tab':
          return cycleTab(1)
        case 'toggle-source':
          return toggleMode()
        case 'toggle-split':
          return toggleSplit()
        case 'find':
          setDialog(null)
          setReplaceMode(false)
          setSearchOpen(true)
          return
        case 'close-find':
          setSearchOpen(false)
          return
        case 'find-replace':
          setDialog(null)
          setReplaceMode(true)
          setSearchOpen(true)
          return
        case 'find-next':
          if (!searchOpen) {
            setReplaceMode(false)
            setSearchOpen(true)
          } else {
            findStep(false)
          }
          return
        case 'find-prev':
          if (!searchOpen) {
            setReplaceMode(false)
            setSearchOpen(true)
          } else {
            findStep(true)
          }
          return
        case 'replace-next':
          if (!searchOpen || !replaceMode) {
            setDialog(null)
            setReplaceMode(true)
            setSearchOpen(true)
            return
          }
          replaceCurrent()
          findStep(false)
          return
        case 'spellcheck-toggle':
          return updateSettings({ editor: { spellCheck: !getSettings().editor.spellCheck } })
        case 'show-line-breaks':
          return updateSettings({ markdown: { showLineBreaks: !getSettings().markdown.showLineBreaks } })
        case 'unicode-punctuation':
          return updateSettings({ markdown: { unicodePunctuation: !getSettings().markdown.unicodePunctuation } })
        case 'smart-punctuation-input':
          return updateSettings({ editor: { smartPunctuationMode: 'input' } })
        case 'smart-punctuation-render':
          return updateSettings({ editor: { smartPunctuationMode: 'render' } })
        case 'spellcheck-now':
          return runEditorCommand('spellcheck-now')
        case 'spellcheck-grammar':
          return updateSettings({ editor: { spellCheckGrammar: !getSettings().editor.spellCheckGrammar } })
        case 'spellcheck-autocorrect':
          return updateSettings({ editor: { autoCorrectSpelling: !getSettings().editor.autoCorrectSpelling } })
        case 'spellcheck-lang-auto':
          return updateSettings({ editor: { spellCheckLanguage: 'auto' } })
        case 'spellcheck-lang-en':
          return updateSettings({ editor: { spellCheckLanguage: 'en-US' } })
        case 'spellcheck-lang-zh':
          return updateSettings({ editor: { spellCheckLanguage: 'zh-CN' } })
        case 'math-copy-mathml':
          return runEditorCommand('math-copy-mathml')
        case 'image':
          return void insertImageFromDialog()
        case 'image-upload':
          return void uploadLocalImages()
        case 'image-settings':
          return setDialog('image-settings')
        case 'image-copy-all':
          return void transferImages('all', false)
        case 'image-move-all':
          return void transferImages('all', true)
        case 'image-copy-current':
          return void transferImages('selected', false)
        case 'image-move-current':
          return void transferImages('selected', true)
        case 'image-set-root': {
          void (async () => {
            const dir = await openFolderDialog()
            if (dir) updateSettings({ image: { rootPath: dir } })
          })().catch(showError)
          return
        }
        case 'image-reload':
          window.dispatchEvent(new Event('inkmark:reload-images'))
          return
        case 'image-resize': {
          const info =
            modeRef.current === 'wysiwyg'
              ? wysiwygRef.current?.getSelectedImageInfo()
              : sourceRef.current?.getSelectedImageInfo()
          if (!info) {
            showError(new Error(tr('请先选中一张图片')))
            return
          }
          setImgResizeW(info.width ? String(info.width) : '')
          setImgResizeH(info.height ? String(info.height) : '')
          setDialog('image-resize')
          return
        }
        case 'image-open-location': {
          const src = (modeRef.current === 'wysiwyg' ? wysiwygRef.current?.getSelectedImageSrc() : sourceRef.current?.getSelectedImageSrc()) ?? null
          const abs = src ? resolveLocalImageAbs(src) : null
          if (abs) void revealItemInDir(abs).catch(showError)
          else showError(new Error(tr('请先选中一张本地图片')))
          return
        }
        case 'image-delete': {
          // 点选图片时是 NodeSelection，先按选中图片 src 删除（走 removeImageNodes），兜底再交编辑器命令
          const isW = modeRef.current === 'wysiwyg'
          const src = (isW ? wysiwygRef.current?.getSelectedImageSrc() : sourceRef.current?.getSelectedImageSrc()) ?? null
          if (src) {
            if (isW) wysiwygRef.current?.removeImageNodes(src)
            else sourceRef.current?.removeImageNodes(src)
            return
          }
          return runEditorCommand('image-delete-node')
        }
        case 'image-delete-file': {
          const isW = modeRef.current === 'wysiwyg'
          const src = (isW ? wysiwygRef.current?.getSelectedImageSrc() : sourceRef.current?.getSelectedImageSrc()) ?? null
          const abs = src ? resolveLocalImageAbs(src) : null
          if (!src || !abs) {
            showError(new Error(tr('请先选中一张本地图片')))
            return
          }
          void (async () => {
            const ok = await ask(tr('是否删除图片文件「{name}」？', { name: abs }))
            if (!ok) return
            await deletePath(abs)
            if (isW) wysiwygRef.current?.removeImageNodes(src)
            else sourceRef.current?.removeImageNodes(src)
          })().catch(showError)
          return
        }
        case 'link':
          setLinkUrl('')
          return setDialog('link')
        case 'focus-mode':
          return setFocusMode((v) => !v)
        case 'typewriter-mode':
          return toggleTypewriterMode()
        case 'zoom-in':
          return zoomIn()
        case 'zoom-out':
          return zoomOut()
        case 'zoom-reset':
          return zoomReset()
        case 'open-theme-folder':
          return void openThemeFolder()
        case 'export-pdf':
          return void exportPdf()
        case 'export-image':
          return void exportImage()
        case 'import-docx':
          return void importViaPandoc('docx')
        case 'import-latex':
          return void importViaPandoc('latex')
        case 'import-html':
          return void importViaPandoc('html')
        case 'import-epub':
          return void importViaPandoc('epub')
        case 'import-rst':
          return void importViaPandoc('rst')
        case 'import-org':
          return void importViaPandoc('org')
        case 'import-mediawiki':
          return void importViaPandoc('mediawiki')
        case 'import-textile':
          return void importViaPandoc('textile')
        case 'import-opml':
          return void importViaPandoc('opml')
        case 'export-word':
          return void exportViaPandoc('docx')
        case 'export-epub':
          return void exportViaPandoc('epub')
        case 'export-latex':
          return void exportViaPandoc('latex')
        case 'export-odt':
          return void exportViaPandoc('odt')
        case 'export-rtf':
          return void exportViaPandoc('rtf')
        case 'export-mediawiki':
          return void exportViaPandoc('mediawiki')
        case 'export-rst':
          return void exportViaPandoc('rst')
        case 'export-textile':
          return void exportViaPandoc('textile')
        case 'export-opml':
          return void exportViaPandoc('opml')
        default:
          // 其余都是编辑器命令（撤销/重做/全选/标题/引用/粗体…），id 与命令 id 同名
          return runEditorCommand(id)
      }
    },
    [
      newTab,
      closeTab,
      openInTab,
      openFlow,
      openFolderFlow,
      doSave,
      saveAs,
      saveAllTabs,
      doExport,
      requestClose,
      toggleMode,
      toggleFullscreenWindow,
      toggleSplit,
      toggleTypewriterMode,
      runEditorCommand,
      insertImageFromDialog,
      openThemeFolder,
      exportPdf,
      exportImage,
      doCheckUpdate,
      changeTheme,
      showFilesView,
      alwaysOnTop,
      cycleTab,
      searchOpen,
      replaceMode,
      findStep,
      replaceCurrent,
      revealInTree,
      moveTreePath,
      reopenWithEncoding,
      copySelectedText,
      copyToWord,
      pastePlainText,
      copyAsMarkdown,
      setDocLineEnding,
      deleteTreePath,
      clearRecentFiles,
      exportWithPrevious,
      toggleDevTools,
      showError,
      updateSettings,
      newWindow,
      loadFolder,
      uploadLocalImages,
      transferImages,
      resolveLocalImageAbs,
      deleteTreePath,
      pinnedFiles,
      pinnedFolders,
      duplicateCurrentFile,
      confirmRenameCurrent,
      revertCurrentFile,
      openCreateEntry,
      openExternal,
      ensurePreviewForExport,
      flushLazyForExport,
    ],
  )

  // 原生菜单事件（Rust 侧 on_menu_event 把 id 抛上来）。
  // 用 ref 拿最新的 onMenu、只注册一次：onMenu 的依赖会随文档/主题变化，
  // 写进依赖数组会反复重新 listen，而旧 listener 的注销是异步的 ——
  // 中间那段时间一个菜单事件会触发两次（toggle 类动作互相抵消，实测过）。
  const onMenuRef = useRef(onMenu)
  onMenuRef.current = onMenu
  useEffect(() => {
    const p = getCurrentWindow().listen<string>('inkmark://menu', (e) => onMenuRef.current(e.payload))
    return () => {
      void p.then((f) => f())
    }
  }, [])

  const rootClass = [
    'app',
    'typora-node',
    'no-collapse-outline',
    'pin-outline',
    'show-footer',
    mode === 'source' && 'typora-sourceview-on',
    mode === 'split' && 'mode-split',
    searchOpen && 'on-search-panel-open',
    searchOpen && replaceMode && 'on-replace-panel-open',
    focusMode && 'on-focus-mode',
    typewriterActive && 'ty-on-typewriter-mode',
    `active-tab-${sidebarTab}`,
    sidebarVisible ? 'sidebar-open' : '',
    devToolsOpen && settings.security.allowDevTools && 'devtools-open',
    folder === null && 'ty-no-mount-folder',
    settings.editor.indentFirstLine && 'inkmark-indent-first-line',
    (settings.markdown.strict || !settings.markdown.preserveLineBreaks) && 'inkmark-collapse-soft-break',
    settings.markdown.mathNumbering && 'inkmark-math-numbering',
    settings.export.pdfPageBreakH1 && 'inkmark-pdf-pagebreak-h1',
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <div className={rootClass}>
      <Titlebar
        tabs={tabs}
        activeId={activeId}
        onSwitch={(id) => void switchTab(id)}
        onClose={closeTab}
        onNew={newTab}
        sourceMode={mode === 'source'}
        searchOpen={searchOpen}
        menuState={menuState}
        onMenu={onMenu}
        onRequestClose={requestClose}
        onError={showError}
      />
      {sidebarVisible && (
          <Sidebar
            tab={sidebarTab}
            onTab={setSidebarTab}
            content={deferredContent}
            onJump={jumpToHeading}
            folder={folder}
            tree={tree}
            expanded={expanded}
            onToggleDir={toggleDir}
            onOpenFile={(p) => void openInTab(p)}
            activePath={doc.path}
            onOpenFolder={() => void openFolderFlow()}
            onReveal={revealFolder}
            onRename={renameTreePath}
            onMove={moveTreePath}
            onDelete={deleteTreePath}
            onCreateEntry={openCreateEntry}
            sidebarWidth={sidebarWidth}
            onResizeWidth={setSidebarWidth}
            busy={treeBusy}
            loadedDirs={loadedDirs}
            searchQuery={folderQuery}
            searchOptions={folderSearchOpts}
            onSearch={runFolderSearch}
            onSearchOptions={setFolderSearchOption}
            searchHits={folderHits}
            searchTruncated={searchTruncated}
            onOpenHit={(h) => void openFolderHit(h)}
            viewMode={settings.files.view}
            onToggleView={toggleFilesView}
            documents={docFiles}
            documentsBusy={docFilesBusy}
          />
        )}
      <div className="typora-content">
        {searchOpen && (
          <SearchPanel
            replaceMode={replaceMode}
            opts={searchOpts}
            replacement={replacement}
            count={matchCount}
            index={matchIndex}
            onOpts={(patch) => setSearchOpts((o) => ({ ...o, ...patch }))}
            onReplacement={setReplacement}
            onNext={() => findStep(false)}
            onPrev={() => findStep(true)}
            onReplace={replaceCurrent}
            onReplaceAll={replaceAllMatches}
            onClose={() => setSearchOpen(false)}
          />
        )}
        {error && (
          <button type="button" className="errorbar" onClick={() => setError(null)}>
            {error}{tr('（点击关闭）')}
          </button>
        )}
            <Suspense fallback={renderEditorFallback()}>
              {mode === 'wysiwyg' ? (
                <MarkdownEditor
                  key={editorKey}
                  ref={wysiwygRef}
                  defaultValue={content}
                  initialCaret={caretRef.current}
                  onChange={handleChange}
                  onImage={handleImage}
                  typewriter={typewriterActive}
                  focusMode={focusMode}
                  onSelectionChange={handleSelection}
                  onReady={handleEditorReady}
                  onDocChanged={markPendingEdit}
                  docDir={doc.path ? dirname(doc.path) : null}
                  resolveImage={resolvePendingImage}
                  spellCheck={spellCheck}
                  codeLineNumbers={codeLineNumbers}
                  codeIndent={codeIndent}
                  syntax={syntax}
                />
              ) : mode === 'source' ? (
                <SourceEditor
                  key={editorKey}
                  ref={sourceRef}
                  value={content}
                  initialCaret={caretRef.current}
                  onChange={handleChange}
                  onSelectionChange={handleSelection}
                  onReady={handleEditorReady}
                  onDocChanged={markPendingEdit}
                  spellCheck={spellCheck}
                  typewriter={typewriterActive}
                  focusMode={focusMode}
                  onImage={handleImage}
                />
              ) : (
                <div className="split-view">
                  <SourceEditor
                    key={`split-src-${editorKey}`}
                    ref={sourceRef}
                    value={content}
                    initialCaret={caretRef.current}
                    onChange={handleChange}
                    onSelectionChange={handleSelection}
                    onReady={handleEditorReady}
                    onDocChanged={markPendingEdit}
                    spellCheck={spellCheck}
                    typewriter={typewriterActive}
                    focusMode={focusMode}
                    onImage={handleImage}
                  />
                  <MarkdownEditor
                    key={`split-prev-${editorKey}`}
                    ref={previewRef}
                    defaultValue={content}
                    previewSource={content}
                    readOnly
                    onChange={() => {}}
                    docDir={doc.path ? dirname(doc.path) : null}
                    resolveImage={resolvePendingImage}
                    syntax={syntax}
                  />
                </div>
              )}
            </Suspense>
        {statusBarVisible && (
          <Statusbar
            sidebarVisible={sidebarVisible}
            onToggleSidebar={() => setSidebarVisible((v) => !v)}
            filePath={doc.path}
            onOpenFolder={(dir) => void openPath(dir).catch(showError)}
            sourceMode={mode === 'source'}
            onExitSource={toggleMode}
            stats={stats}
            selection={selStats}
            lineEnding={lineEnding}
            onSetLineEnding={setDocLineEnding}
            encoding={encoding}
            onSetEncoding={setDocEncoding}
            onOpenPreferences={() => setDialog('prefs')}
          />
        )}
      </div>
      {devToolsOpen && settings.security.allowDevTools && (
        <aside id="devtools-dock" className="inkmark-devtools-dock" aria-label={tr('开发者工具')}>
          <div className="devtools-dock-head">
            <span className="devtools-dock-title">{tr('开发者工具')}</span>
            <button
              type="button"
              className="devtools-dock-close"
              title={tr('关闭')}
              aria-label={tr('关闭')}
              onClick={() => setDevToolsOpen(false)}
            >
              ✕
            </button>
          </div>
          <div className="devtools-dock-body">
            <DevToolsPanel />
          </div>
        </aside>
      )}
      {dialog && (
        <div className="modal-overlay" role="presentation">
          <div
            className={`modal panel-modal ${dialog === 'about' ? 'panel-modal-about' : ''} ${dialog === 'markdown-reference' ? 'panel-modal-ref' : ''} ${dialog === 'prefs' || dialog === 'export-settings' || dialog === 'image-settings' || dialog === 'editor-settings' ? 'panel-modal-prefs' : ''}`}
            role="dialog"
            aria-modal="true"
          >
            <button type="button" className="panel-modal-close" title={tr('关闭')} onClick={() => setDialog(null)}>
              ✕
            </button>
            <div className="panel-modal-body">
              {(dialog === 'prefs' || dialog === 'export-settings' || dialog === 'image-settings' || dialog === 'editor-settings') && (
                <PrefsPanel
                  key={dialog}
                  themes={themes}
                  hasPath={Boolean(doc.path)}
                  initialCat={dialog === 'export-settings' ? 'export' : dialog === 'image-settings' ? 'image' : dialog === 'editor-settings' ? 'editor' : undefined}
                  onOpenShortcuts={() => setDialog('shortcuts')}
                  onOpenHistory={() => setDialog('history')}
                />
              )}
              {dialog === 'history' && (
                <HistoryPanel path={doc.path} onRestore={restoreHistoryContent} />
              )}
            {dialog === 'about' && <AboutPanel />}
            {dialog === 'shortcuts' && <ShortcutsPanel />}
            {dialog === 'properties' && (
              <div className="megamenu-menu-panel">
                <h1>{tr('属性')}</h1>
                <div className="pref-row">
                  <div className="pref-row-label">{tr('文件')}</div>
                  <div className="pref-row-value">{doc.path ? basename(doc.path) : tr('未命名文档')}</div>
                </div>
                <div className="pref-row">
                  <div className="pref-row-label">{tr('位置')}</div>
                  <div className="pref-row-value">{doc.path ? dirname(doc.path) : '—'}</div>
                </div>
                <div className="pref-row">
                  <div className="pref-row-label">{tr('字数')}</div>
                  <div className="pref-row-value">{stats.words}</div>
                </div>
                <div className="pref-row">
                  <div className="pref-row-label">{tr('字符数')}</div>
                  <div className="pref-row-value">{stats.chars}</div>
                </div>
                <div className="pref-row">
                  <div className="pref-row-label">{tr('行数')}</div>
                  <div className="pref-row-value">{stats.lines}</div>
                </div>
                <div className="pref-row">
                  <div className="pref-row-label">{tr('换行符')}</div>
                  <div className="pref-row-value">{lineEnding === 'crlf' ? 'CRLF' : 'LF'}</div>
                </div>
                <div className="pref-row">
                  <div className="pref-row-label">{tr('字符集')}</div>
                  <div className="pref-row-value">{encoding}</div>
                </div>
              </div>
            )}
            {dialog === 'quick-start' && (
              <div className="megamenu-menu-panel">
                <h1>{tr('快速上手')}</h1>
                <ul>
                  <li>{tr('Ctrl+N 新建、Ctrl+O 打开、Ctrl+S 保存；Ctrl+P 快速打开当前文件夹里的文件。')}</li>
                  <li>{tr('Ctrl+/ 切换源代码模式；Ctrl+Shift+M 打开分栏预览。')}</li>
                  <li>{tr('输入 # 加空格创建标题，输入 - 或 1. 加空格创建列表；空段落输入 / 打开斜杠菜单。')}</li>
                  <li>{tr('选中文字会出现格式条；输入 $ 包裹公式、==高亮==、^上标^、~下标~。')}</li>
                  <li>{tr('文件 → 导出 可以导出 HTML、PDF、图片或通过 Pandoc 导出其他格式。')}</li>
                </ul>
              </div>
            )}
            {dialog === 'markdown-reference' && <MarkdownReference />}
            {dialog === 'pandoc-help' && (
              <div className="megamenu-menu-panel">
                <h1>{tr('安装与使用 Pandoc')}</h1>
                <p>{tr('导入/导出 Word、EPUB、LaTeX、OpenOffice、RTF、MediaWiki 等格式需要本机安装 Pandoc（≥ v2.0）。')}</p>
                <p>{tr('安装后在偏好设置 → 导出 → Pandoc 路径中填写可执行文件路径（留空使用系统 PATH）。')}</p>
              </div>
            )}
            {dialog === 'themes-help' && (
              <div className="megamenu-menu-panel">
                <h1>{tr('自定义主题')}</h1>
                <p>{tr('通过「主题 → 打开主题文件夹」打开目录，把 .css 主题文件放进去，重启或重新读取后会在主题菜单中出现。')}</p>
              </div>
            )}
            {dialog === 'images-help' && (
              <div className="megamenu-menu-panel">
                <h1>{tr('使用图片')}</h1>
                <p>{tr('支持本地图片与粘贴图片；偏好设置 → 图像可设置复制到 assets、相对路径、上传命令与 PicGo 预设。')}</p>
              </div>
            )}
            {dialog === 'emoji' && (
              <div className="megamenu-menu-panel">
                <h1>{tr('表情与符号')}</h1>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {['😀','😁','😂','😊','😍','😎','😭','😡','👍','👎','👏','🙏','🎉','🔥','❤️','💡','✅','❌','⚡','🌟','📌','📝','🚀','🎯','☕','🌈','🍀','💯','✨','🤔','😅','🥳','😴','🤝','👀','💬','📎','📖','🔗','⚠️','ℹ️','❓','❗','⭐','🎵','🎨','🛠️','🧪'].map((em) => (
                    <button
                      key={em}
                      type="button"
                      style={{ fontSize: 20, padding: '4px 8px', cursor: 'pointer' }}
                      onClick={() => {
                        if (mode === 'wysiwyg') wysiwygRef.current?.insertText(em)
                        else sourceRef.current?.insertText(em)
                        setDialog(null)
                      }}
                    >
                      {em}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {dialog === 'recovery-help' && (
              <div className="megamenu-menu-panel">
                <h1>{tr('数据恢复与版本控制')}</h1>
                <p>{tr('偏好设置 → 通用可开启自动保存、崩溃快照恢复、历史版本（每次保存前留档、按上限清理）与外部改动监听。')}</p>
              </div>
            )}
            {dialog === 'image-resize' && (
              <div className="megamenu-menu-panel">
                <h1>{tr('调整图片大小…')}</h1>
                <div className="pref-row">
                  <div className="pref-row-label">{tr('图片宽度')}</div>
                  <div className="pref-row-value">
                    <input
                      className="form-control"
                      type="number"
                      min={1}
                      value={imgResizeW}
                      placeholder={tr('自动')}
                      onChange={(e) => setImgResizeW(e.target.value)}
                    />
                  </div>
                </div>
                <div className="pref-row">
                  <div className="pref-row-label">{tr('图片高度')}</div>
                  <div className="pref-row-value">
                    <input
                      className="form-control"
                      type="number"
                      min={1}
                      value={imgResizeH}
                      placeholder={tr('自动')}
                      onChange={(e) => setImgResizeH(e.target.value)}
                    />
                  </div>
                </div>
                <p className="preference-item-hint">{tr('宽高留空表示自动；应用后按原始比例显示')}</p>
                <div className="modal-buttons">
                  <button
                    type="button"
                    onClick={() => {
                      const w = Number(imgResizeW)
                      const h = Number(imgResizeH)
                      const nextW = imgResizeW.trim() && Number.isFinite(w) && w > 0 ? Math.max(1, Math.round(w)) : null
                      const nextH = imgResizeH.trim() && Number.isFinite(h) && h > 0 ? Math.max(1, Math.round(h)) : null
                      const ok =
                        modeRef.current === 'wysiwyg'
                          ? wysiwygRef.current?.setSelectedImageSize(nextW, nextH)
                          : sourceRef.current?.setSelectedImageSize(nextW, nextH)
                      if (ok) setDialog(null)
                      else showError(new Error(tr('请先选中一张图片')))
                    }}
                  >
                    {tr('应用')}
                  </button>
                  <button type="button" className="modal-cancel" onClick={() => setDialog(null)}>
                    {tr('取消')}
                  </button>
                </div>
              </div>
            )}
            {dialog === 'new-entry' && (
              <div className="megamenu-menu-panel">
                <h1>{entryIsDir ? tr('新建文件夹') : tr('新建文件')}</h1>
                <div className="pref-row">
                  <div className="pref-row-label">{tr('名称')}</div>
                  <div className="pref-row-value">
                    <input
                      className="form-control"
                      autoFocus
                      value={entryDraft}
                      placeholder={entryIsDir ? tr('文件夹名称') : tr('文件名')}
                      onChange={(e) => setEntryDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (isImeComposing(e)) return
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          void createEntry()
                        }
                      }}
                    />
                  </div>
                </div>
                <div className="modal-buttons">
                  <button type="button" onClick={() => void createEntry()}>{tr('创建')}</button>
                  <button type="button" className="modal-cancel" onClick={() => setDialog(null)}>{tr('取消')}</button>
                </div>
              </div>
            )}
            {dialog === 'rename-file' && (
              <div className="megamenu-menu-panel">
                <h1>{tr('重命名')}</h1>
                <div className="pref-row">
                  <div className="pref-row-label">{tr('名称')}</div>
                  <div className="pref-row-value">
                    <input
                      className="form-control"
                      autoFocus
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (isImeComposing(e)) return
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          void confirmRenameCurrent()
                        }
                      }}
                    />
                  </div>
                </div>
                <div className="modal-buttons">
                  <button type="button" onClick={() => void confirmRenameCurrent()}>{tr('重命名')}</button>
                  <button type="button" className="modal-cancel" onClick={() => setDialog(null)}>{tr('取消')}</button>
                </div>
              </div>
            )}
            {dialog === 'link' && (
              <div className="megamenu-menu-panel">
                <h1>{tr('链接')}</h1>
                <div className="pref-row">
                  <div className="pref-row-label">{tr('地址')}</div>
                  <div className="pref-row-value">
                    <input
                      className="form-control"
                      ref={(el) => {
                        if (el && document.activeElement !== el) el.focus()
                      }}
                      placeholder="https://…"
                      value={linkUrl}
                      onChange={(e) => setLinkUrl(e.target.value)}
                      onKeyDown={(e) => {
                        if (isImeComposing(e)) return
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          confirmLink()
                        }
                      }}
                    />
                  </div>
                </div>
                <p className="preference-item-hint">
                  {tr('选中文字后确认：把选中的文字变成链接；没有选中：插入一个文字就是地址的链接。')}
                </p>
              </div>
            )}
            </div>
          </div>
        </div>
      )}
      {quickOpen && (
        <QuickOpen
          files={quickFiles}
          truncated={quickTruncated}
          root={folder ?? (doc.path ? dirname(doc.path) : null)}
          onOpen={(p) => {
            setQuickOpen(false)
            void openInTab(p)
          }}
          onClose={() => setQuickOpen(false)}
        />
      )}
      {/* ── 检查更新 ── */}
      {updateInfo && (
        <UpdateDialog
          info={updateInfo}
          currentVersion={version}
          download={updateDownload}
          onDownload={() => void startUpdateDownload()}
          onRestart={() => void restartForUpdate()}
          onClose={() => setUpdateInfo(null)}
        />
      )}
      {updateStatus === 'checking' && (
        <div className="update-toast">{tr('正在检查更新…')}</div>
      )}
      {updateStatus === 'latest' && (
        <button type="button" className="update-toast" onClick={() => setUpdateStatus('idle')}>
          {tr('已是最新版本（{version}）', { version })}
        </button>
      )}

      {pendingAction && (
        <div className="modal-overlay">
          <div className="modal">
            <p>{tr('是否保存对「{name}」的修改？', { name: fileName })}</p>
            <div className="modal-buttons">
              <button type="button" onClick={() => void handleModal(true)}>{tr('保存')}</button>
              <button type="button" onClick={() => void handleModal(false)}>{tr('不保存')}</button>
              <button type="button" className="modal-cancel" onClick={() => setPendingAction(null)}>
                {tr('取消')}
              </button>
            </div>
          </div>
        </div>
      )}
      {conflict && (
        <div className="modal-overlay">
          <div className="modal">
            <p>{tr('「{name}」已被其他程序修改，要重新加载吗？', { name: fileName })}</p>
            <div className="modal-buttons">
              <button type="button" onClick={() => void reloadFromDisk()}>{tr('重新加载')}</button>
              <button type="button" className="modal-cancel" onClick={() => void keepLocal()}>
                {tr('保留本地')}
              </button>
            </div>
          </div>
        </div>
      )}
      {recovered && (
        <div className="modal-overlay">
          <div className="modal">
            <p>
              {tr('检测到上次未保存的内容{label}，要恢复吗？', { label: recoveredLabel })}
            </p>
            <div className="modal-buttons">
              <button type="button" onClick={() => void restoreSnapshot()}>{tr('恢复')}</button>
              <button type="button" className="modal-cancel" onClick={discardSnapshot}>
                {tr('丢弃')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
