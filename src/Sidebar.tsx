import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Outline } from './Outline'
import { basename, dirname, isSameOrInside, relativePath, samePath } from './paths'
import { isImeComposing } from './ime.ts'
import type { DocEntry, FileNode, FolderSearchOptions, SearchHit } from './ipc'
import { useI18n } from './i18n'

/**
 * 侧边栏（参照 resources/window.html 的 #typora-sidebar）：
 * 宽 --sidebar-width（248px 起，可拖拽调宽）、顶部 tab「文件 / 大纲」。
 * 文件 tab 是文件树（file-library-node 模板的结构：open-state + icon + title + children），
 * 文件夹懒加载，点击展开/折叠再读一层；空态文案取自 Front.json。
 */

/**
 * 「用 div 当按钮」的元素需要补键盘可达性（Typora 的 DOM 也是 div，这里只补 aria 与键盘，不动结构）。
 * Tab 会让元素可聚焦，而 Typora 有一条 `.file-library-node:focus>.file-node-content{outline: dashed}`，
 * 鼠标点击也会触发 —— 所以 App.css 里把那条改成只在 :focus-visible（键盘）时生效，鼠标手感不变。
 */
const btn = (run: () => void, role = 'button') => ({
  role,
  tabIndex: 0,
  onClick: run,
  onKeyDown: (e: { key: string; preventDefault: () => void }) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      run()
    }
  },
})
export type SidebarTab = 'files' | 'outline'

interface SidebarProps {
  tab: SidebarTab
  onTab: (t: SidebarTab) => void
  content: string
  onJump: (index: number) => void
  /** 当前文件夹；null = 没打开过 */
  folder: string | null
  tree: FileNode[]
  expanded: Set<string>
  onToggleDir: (path: string) => void
  onOpenFile: (path: string) => void
  activePath: string | null
  onOpenFolder: () => void
  onReveal: (path: string) => void
  /** 重命名（同目录改名）；抛错时 Sidebar 留住编辑态让用户改 */
  onRename: (path: string, newName: string) => Promise<void>
  /** 拖拽移动：把 path 移进 targetDir 目录（同目录原地放 = 无操作） */
  onMove: (path: string, targetDir: string) => Promise<void>
  /** 删除（移到回收站） */
  onDelete: (path: string) => Promise<void>
  /** 新建文件/文件夹（parent 是目标目录） */
  onCreateEntry: (parent: string, isDir: boolean) => void
  sidebarWidth: number
  onResizeWidth: (px: number) => void
  busy: boolean
  loadedDirs: string[]
  /** 侧栏「查找」tab 的全局搜索（文件夹内全文搜索） */
  searchQuery: string
  searchOptions: FolderSearchOptions
  searchHits: SearchHit[]
  searchTruncated: boolean
  onSearch: (q: string) => void
  onSearchOptions: (patch: Partial<FolderSearchOptions>) => void
  onOpenHit: (hit: SearchHit) => void
  /** 文件 tab 视图：文件树 / 文档列表（扁平列出当前文件夹下所有 Markdown） */
  viewMode: 'tree' | 'list'
  onToggleView: () => void
  documents: DocEntry[]
  documentsBusy: boolean
}

function Tab({
  id,
  label,
  active,
  onTab,
  title,
}: {
  id: string
  label: string
  active: boolean
  onTab: () => void
  title?: string
}) {
  return (
    <div className="info-panel-tab" id={id} aria-selected={active} title={title} {...btn(onTab, 'tab')}>
      <div className="info-panel-tab-title">{label}</div>
      <div className="info-panel-tab-border" />
    </div>
  )
}

/** 文件/文件夹图标：目录展开与折叠各一套，文件一套 */
function TreeNodeIcon({ node, open }: { node: FileNode; open: boolean }) {
  if (!node.is_dir) {
    return (
      <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2">
        <path d="M3 1h6l4 4v10H3V1zm6 0v4h4" />
      </svg>
    )
  }
  if (open) {
    return (
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
        <path d="M1.8 4.2a1 1 0 0 1 1-1h3.1l1.5 1.8h6.8a1 1 0 0 1 1 1v1.1H3.6a1 1 0 0 0-.96.72L1.8 12.6V4.2z" />
        <path d="M3.6 7.1h10.6a1 1 0 0 1 .96 1.28l-1.2 4.1a1 1 0 0 1-.96.72H2.8a1 1 0 0 1-.96-1.26l1.4-4.1a.9.9 0 0 1 .86-.74z" />
      </svg>
    )
  }
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
      <path d="M1.8 4.2a1 1 0 0 1 1-1h3.1l1.5 1.8h6.8a1 1 0 0 1 1 1v6.3a1 1 0 0 1-1 1H2.8a1 1 0 0 1-1-1V4.2z" />
    </svg>
  )
}

/** Typora 的文件树节点（file-library-node 模板） */
function TreeNode({
  node,
  depth,
  expanded,
  onToggleDir,
  onOpenFile,
  activePath,
}: {
  node: FileNode
  depth: number
  expanded: Set<string>
  onToggleDir: (p: string) => void
  onOpenFile: (p: string) => void
  activePath: string | null
}) {
  const open = expanded.has(node.path)
  const { renaming, commitRename, cancelRename, dragging, dragOver, setDragging, setDragOver, dropInto } = useTree()
  return (
    <div
      className={`file-library-node file-tree-node ${activePath !== null && samePath(activePath, node.path) ? 'active' : ''} ${dragOver === node.path ? 'drag-over' : ''}`}
      data-path={node.path}
      data-has-sub={node.has_sub}
      tabIndex={-1}
    >
      <div
        className="file-node-content"
        style={{ paddingLeft: depth * 16 + 8 }}
        draggable={renaming !== node.path}
        onDragStart={(e) => {
          e.dataTransfer.setData('text/inkmark-tree-path', node.path)
          e.dataTransfer.effectAllowed = 'move'
          setDragging(node.path)
        }}
        onDragEnd={() => {
          setDragging(null)
          setDragOver(null)
        }}
        onDragOver={(e) => {
          // 目录：拖进去；文件：落到它旁边（所在目录）。目录不能拖进自己/后代
          if (!dragging || samePath(dragging, node.path)) return
          if (node.is_dir && isSameOrInside(node.path, dragging)) return
          e.preventDefault()
          e.stopPropagation()
          e.dataTransfer.dropEffect = 'move'
          setDragOver(node.is_dir ? node.path : dirname(node.path))
        }}
        onDragLeave={() => setDragOver(null)}
        onDrop={(e) => {
          e.preventDefault()
          e.stopPropagation()
          dropInto(node.is_dir ? node.path : dirname(node.path))
        }}
        {...btn(() => (node.is_dir ? onToggleDir(node.path) : onOpenFile(node.path)), 'treeitem')}
      >
        <i className={`file-node-icon${node.is_dir && open ? ' open-folder' : ''}`}>
          <TreeNodeIcon node={node} open={open} />
        </i>
        {renaming === node.path ? (
          <input
            className="file-node-rename-input"
            defaultValue={node.name}
            autoFocus
            onFocus={(e) => {
              // 选中主文件名部分（不含扩展名），同 Typora 的资源管理器重命名
              const dot = node.name.lastIndexOf('.')
              e.target.setSelectionRange(0, dot > 0 ? dot : node.name.length)
            }}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (isImeComposing(e)) return
              if (e.key === 'Enter') commitRename(node.path, e.currentTarget.value)
              else if (e.key === 'Escape') cancelRename()
            }}
            onBlur={(e) => commitRename(node.path, e.currentTarget.value)}
          />
        ) : (
          <span className="file-node-title" title={node.name}>{node.name}</span>
        )}
      </div>
      {node.is_dir && open && (
        <div className="file-node-children">
          <TreeChildren parentPath={node.path} depth={depth + 1} expanded={expanded} onToggleDir={onToggleDir} onOpenFile={onOpenFile} activePath={activePath} />
        </div>
      )}
    </div>
  )
}

/** 子节点由 App 按需提供（懒加载的层在 tree 的展开集合里查不到时显示加载中） */
function TreeChildren({
  parentPath,
  depth,
  expanded,
  onToggleDir,
  onOpenFile,
  activePath,
}: {
  parentPath: string
  depth: number
  expanded: Set<string>
  onToggleDir: (p: string) => void
  onOpenFile: (p: string) => void
  activePath: string | null
}) {
  const { t } = useI18n()
  const { childrenOf, loadedDirs } = useTree()
  const kids = childrenOf(parentPath)
  const loaded = loadedDirs.some((p) => samePath(p, parentPath))
  return (
    <>
      {kids.length === 0 && !loaded && (
        <div className="empty-file-placehoder tree-empty" style={{ paddingLeft: depth * 16 + 8 }}>
          {t('加载中')}
        </div>
      )}
      {kids.map((n) => (
        <TreeNode key={n.path} node={n} depth={depth} expanded={expanded} onToggleDir={onToggleDir} onOpenFile={onOpenFile} activePath={activePath} />
      ))}
    </>
  )
}

/** 从 Sidebar 的 React Context 拿树（TreeNode 递归要用）+ 重命名状态（省掉层层传 props） */
interface TreeCtxValue {
  childrenOf: (parent: string) => FileNode[]
  loadedDirs: string[]
  renaming: string | null
  startRename: (path: string) => void
  commitRename: (path: string, newName: string) => void
  cancelRename: () => void
  /** 拖拽移动：正在拖的路径 + 当前悬停的目标目录（高亮用） */
  dragging: string | null
  dragOver: string | null
  setDragging: (path: string | null) => void
  setDragOver: (path: string | null) => void
  dropInto: (targetDir: string) => void
}
const TreeCtx = createContext<TreeCtxValue>({
  childrenOf: () => [],
  loadedDirs: [],
  renaming: null,
  startRename: () => {},
  commitRename: () => {},
  cancelRename: () => {},
  dragging: null,
  dragOver: null,
  setDragging: () => {},
  setDragOver: () => {},
  dropInto: () => {},
})
/** 文档列表里的日期（参考图样式：中文「12月25日」，跨年带年份；英文 M/D/YYYY） */
function formatDocDate(mtime: number | null | undefined, lang: 'zh' | 'en'): string {
  if (!mtime) return ''
  const d = new Date(mtime * 1000)
  if (Number.isNaN(d.getTime())) return ''
  const sameYear = d.getFullYear() === new Date().getFullYear()
  if (lang === 'zh') {
    const md = `${d.getMonth() + 1}月${d.getDate()}日`
    return sameYear ? md : `${d.getFullYear()}年${md}`
  }
  try {
    return d.toLocaleDateString('en-US', sameYear ? { month: 'short', day: 'numeric' } : { year: 'numeric', month: 'short', day: 'numeric' })
  } catch {
    return d.toLocaleDateString()
  }
}

const useTree = () => useContext(TreeCtx)

/** 与 samePath 同口径的 Map 键：统一分隔符、压缩重复/结尾斜杠，Windows 风格不区分大小写 */
function treePathKey(path: string): string {
  const normalized = path.replace(/\\/g, '/').replace(/\/{2,}/g, '/').replace(/\/+$/, '')
  const rooted = normalized === '' && (path.startsWith('/') || path.startsWith('\\')) ? '/' : normalized
  const isWindows = /^[A-Za-z]:/.test(path) || path.includes('\\') || path.startsWith('//')
  return isWindows ? rooted.toLowerCase() : rooted
}

export function Sidebar({
  tab,
  onTab,
  content,
  onJump,
  folder,
  tree,
  expanded,
  onToggleDir,
  onOpenFile,
  activePath,
  onOpenFolder,
  onReveal,
  onRename,
  onMove,
  onDelete,
  onCreateEntry,
  sidebarWidth,
  onResizeWidth,
  busy,
  loadedDirs,
  searchQuery,
  searchOptions,
  searchHits,
  searchTruncated,
  onSearch,
  onSearchOptions,
  onOpenHit,
  viewMode,
  onToggleView,
  documents,
  documentsBusy,
}: SidebarProps) {
  const { t, lang } = useI18n()
  const resizing = useRef(false)
  const resizeCleanupRef = useRef<(() => void) | null>(null)
  // 侧栏卸载时清理可能还挂着的拖拽监听与 sidebar-resizing 类
  useEffect(
    () => () => {
      resizeCleanupRef.current?.()
    },
    [],
  )
  // 右键菜单 / 重命名 / 删除确认
  const [ctxMenu, setCtxMenu] = useState<{ path: string; x: number; y: number } | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  // 拖拽移动
  const [dragging, setDragging] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState<string | null>(null)

  // 右键菜单开着时 Esc 关闭（拦住全局 Esc，避免顺手关掉别的面板）
  useEffect(() => {
    if (!ctxMenu) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      setCtxMenu(null)
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [ctxMenu])

  const dropInto = useCallback(
    (targetDir: string) => {
      const src = dragging
      setDragging(null)
      setDragOver(null)
      if (!src || samePath(dirname(src), targetDir)) return
      if (isSameOrInside(targetDir, src)) return // 目录不能拖进自己/后代
      void onMove(src, targetDir).catch(() => {}) // 错误条由 App 弹
    },
    [dragging, onMove],
  )

  // 重命名状态：Escape 取消后输入框卸载可能触发 blur，不能让它把已取消的改名提交出去；
  // 提交成功后同样吞掉迟到的 blur，失败时恢复可再次提交
  const renameCancelledRef = useRef(false)
  const renameSubmittedRef = useRef(false)
  const renameBusy = useRef(false)
  const startRename = useCallback((path: string) => {
    renameCancelledRef.current = false
    renameSubmittedRef.current = false
    renameBusy.current = false
    setRenaming(path)
  }, [])
  const cancelRename = useCallback(() => {
    renameCancelledRef.current = true
    setRenaming(null)
  }, [])
  const commitRename = useCallback((path: string, newName: string) => {
    if (renameCancelledRef.current || renameSubmittedRef.current || renameBusy.current) return
    const trimmed = newName.trim()
    if (!trimmed || trimmed === basename(path)) {
      renameCancelledRef.current = true
      setRenaming(null)
      return
    }
    renameSubmittedRef.current = true
    renameBusy.current = true
    void (async () => {
      try {
        await onRename(path, trimmed)
        setRenaming(null)
      } catch {
        // App 已弹错误条；留着输入框让用户改个名字，允许再次提交/失焦重试
        renameSubmittedRef.current = false
        renameBusy.current = false
      }
    })()
  }, [onRename])

  const confirmDelete = () => {
    const path = deleting
    setDeleting(null)
    if (path) void onDelete(path).catch(() => {}) // 错误条由 App 弹
  }

  const childrenByParent = useMemo(() => {
    const map = new Map<string, FileNode[]>()
    for (const node of tree) {
      const key = treePathKey(dirname(node.path))
      const list = map.get(key)
      if (list) list.push(node)
      else map.set(key, [node])
    }
    return map
  }, [tree])
  const childrenOf = useCallback(
    (parent: string): FileNode[] => childrenByParent.get(treePathKey(parent)) ?? [],
    [childrenByParent],
  )

  // 文档列表：只列文件（不显示文件夹/目录分组）；顺序来自后端（按偏好设置 → 文件的排序/升降序）；
  // 标题用去扩展名的文件名
  const docRows = useMemo(() => {
    if (!folder) return []
    return documents.map((d) => ({
      ...d,
      title: basename(d.path).replace(/\.(md|markdown|mkd|txt)$/i, ''),
      rel: relativePath(folder, d.path) ?? d.path,
      dateLabel: formatDocDate(d.mtime, lang),
    }))
  }, [documents, folder, lang])

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault()
    resizeCleanupRef.current?.()
    resizing.current = true
    const root = document.documentElement
    root.classList.add('sidebar-resizing') // 拖拽时禁掉宽度过渡，避免跟在鼠标后面追
    const startX = e.clientX
    const startW = sidebarWidth
    let latest = startW
    let frame = 0
    let finished = false
    const paint = () => {
      frame = 0
      root.style.setProperty('--sidebar-width', `${latest}px`)
    }
    const onMove = (ev: MouseEvent) => {
      if (!resizing.current) return
      const next = Math.max(170, Math.min(480, startW + ev.clientX - startX))
      if (next === latest) return
      latest = next
      // 每帧只写一次 CSS 变量：不走 React 渲染，正文/侧栏/状态栏一起跟手
      if (!frame) frame = requestAnimationFrame(paint)
    }
    const finish = (commit: boolean) => {
      if (finished) return
      finished = true
      resizing.current = false
      if (frame) cancelAnimationFrame(frame)
      root.classList.remove('sidebar-resizing')
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      window.removeEventListener('blur', onBlur)
      resizeCleanupRef.current = null
      if (commit) {
        root.style.setProperty('--sidebar-width', `${latest}px`)
        if (latest !== startW) onResizeWidth(latest)
      }
    }
    const onUp = () => finish(true)
    const onBlur = () => finish(true)
    resizeCleanupRef.current = () => finish(false)
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    window.addEventListener('blur', onBlur)
  }

  const renderSearchResults = () => (
    <div id="file-library-search-result">
      {searchHits.map((h, i) => (
        <div
          key={`${h.path}:${h.line}:${i}`}
          className="ty-search-item"
          {...btn(() => onOpenHit(h))}
        >
          <div className="ty-search-item-summary">
            <span className="file-list-item-file-name">{basename(h.path)}</span>
            <span className="file-list-item-parent-loc">{dirname(h.path)}</span>
          </div>
          <div className="ty-search-item-line">{h.text}</div>
        </div>
      ))}
      {searchHits.length > 0 && searchTruncated && (
        <div className="empty-file-placehoder">{t('结果不全：最多扫描 500 个文件、返回 200 条命中；无法解码的文件已跳过')}</div>
      )}
    </div>
  )

  const renderDocList = () => {
    if (documentsBusy && docRows.length === 0) {
      return <div className="empty-file-placehoder">{t('加载中')}</div>
    }
    return (
      <div id="file-library-list" className="file-library-list" role="listbox" aria-label={t('文档列表')}>
        {docRows.map((row) => (
          <button
            type="button"
            key={row.path}
            className={`file-list-doc${activePath !== null && samePath(activePath, row.path) ? ' active' : ''}`}
            title={row.path}
            role="option"
            aria-selected={activePath !== null && samePath(activePath, row.path)}
            onClick={() => onOpenFile(row.path)}
          >
            <span className="file-list-doc-title">{row.title}</span>
            {row.excerpt && <span className="file-list-doc-excerpt">{row.excerpt}</span>}
            {row.dateLabel && <span className="file-list-doc-date">{row.dateLabel}</span>}
          </button>
        ))}
      </div>
    )
  }

  const renderTree = (rootDir: string) => {
    if (busy) return <div className="empty-file-placehoder">{t('加载中')}</div>
    const roots = childrenOf(rootDir)
    return (
      <>
        {roots.map((n) => (
          <TreeNode
            key={n.path}
            node={n}
            depth={0}
            expanded={expanded}
            onToggleDir={onToggleDir}
            onOpenFile={onOpenFile}
            activePath={activePath}
          />
        ))}
      </>
    )
  }

  const renderLibraryBody = (rootDir: string) => {
    if (searchQuery.trim()) return renderSearchResults()
    if (viewMode === 'list') return renderDocList()
    return renderTree(rootDir)
  }

  const treeCtxValue = useMemo<TreeCtxValue>(
    () => ({
      childrenOf,
      loadedDirs,
      renaming,
      startRename,
      commitRename,
      cancelRename,
      dragging,
      dragOver,
      setDragging,
      setDragOver,
      dropInto,
    }),
    [childrenOf, loadedDirs, renaming, startRename, commitRename, cancelRename, dragging, dragOver, dropInto],
  )

  return (
    <TreeCtx.Provider value={treeCtxValue}>
      {/* use-file-tree-style：Typora 加在 #typora-sidebar 上；底部 footer 与新建 + 按钮已去掉，
          文件树/搜索区直接铺满侧栏高度 */}
      <div className="typora-sidebar use-file-tree-style stopselect" id="typora-sidebar">
        {/* tab 只有「文件 / 大纲」（开发者工具在右侧独立停靠面板，不再占左侧栏 tab）；
            id 必须是 info-panel-tab-file（单数）——chrome.css 的
            .active-tab-files #info-panel-tab-file{font-weight:700} 与 4px 下划线只认它。
            文件夹搜索框内嵌在「文件」栏文件列上方，打开文件夹时才显示 */}
        <div className="info-panel-tab-wrapper ty-tab-wrapper" role="tablist">
          <Tab
            id="info-panel-tab-file"
            label={t('文件', undefined, 'Files')}
            active={tab === 'files'}
            onTab={() => onTab('files')}
          />
          <Tab
            id="info-panel-tab-outline"
            label={t('大纲')}
            active={tab === 'outline'}
            onTab={() => onTab('outline')}
          />
        </div>
        <div className="sidebar-content" id="sidebar-content">
          {tab === 'files' && (
            <div
              id="file-library"
              className="sidebar-content-content"
              onContextMenu={(e) => {
                // 事件代理：右键到哪个节点就开哪个节点的菜单（data-path 在 TreeNode 根上）
                const el = (e.target as HTMLElement).closest('[data-path]') as HTMLElement | null
                if (!el?.dataset.path) return
                e.preventDefault()
                // 键盘/脚本派发的 contextmenu 可能没有坐标（undefined），直接 Math.min 会得到 NaN 写进 style
                const clientX = Number.isFinite(e.clientX) ? e.clientX : 0
                const clientY = Number.isFinite(e.clientY) ? e.clientY : 0
                setCtxMenu({
                  path: el.dataset.path,
                  x: Math.max(0, Math.min(clientX, window.innerWidth - 160)),
                  y: Math.max(0, Math.min(clientY, window.innerHeight - 120)),
                })
              }}
            >
              {!folder ? (
                <button type="button" className="sidebar-open-folder" onClick={onOpenFolder}>
                  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M1.8 4.2a1 1 0 0 1 1-1h3.1l1.5 1.8h6.8a1 1 0 0 1 1 1v6.3a1 1 0 0 1-1 1H2.8a1 1 0 0 1-1-1V4.2z" />
                  </svg>
                  <span>{t('打开文件夹…')}</span>
                </button>
              ) : (
                <>
                  <div className="file-library-topbar">
                    <input
                      id="file-library-search-input"
                      className="form-control sidebar-file-search"
                      placeholder={t('搜索当前文件夹')}
                      spellCheck={false}
                      value={searchQuery}
                      onChange={(e) => onSearch(e.target.value)}
                    />
                    <button
                      type="button"
                      id="file-new-file"
                      className="file-view-toggle"
                      title={t('新建文件')}
                      aria-label={t('新建文件')}
                      onClick={() => {
                        const parent = activePath && isSameOrInside(activePath, folder) && !samePath(activePath, folder)
                          ? dirname(activePath)
                          : folder
                        onCreateEntry(parent, false)
                      }}
                    >
                      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true">
                        <path d="M8 3v10M3 8h10" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      id="file-new-folder"
                      className="file-view-toggle"
                      title={t('新建文件夹')}
                      aria-label={t('新建文件夹')}
                      onClick={() => {
                        const parent = activePath && isSameOrInside(activePath, folder) && !samePath(activePath, folder)
                          ? dirname(activePath)
                          : folder
                        onCreateEntry(parent, true)
                      }}
                    >
                      <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M1.8 4.2a1 1 0 0 1 1-1h3.1l1.5 1.8h6.8a1 1 0 0 1 1 1v6.3a1 1 0 0 1-1 1H2.8a1 1 0 0 1-1-1V4.2z" />
                        <path d="M8 7.2v3.6M6.2 9h3.6" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      id="file-view-toggle"
                      className="file-view-toggle"
                      title={viewMode === 'tree' ? t('切换为文档列表') : t('切换为文件树')}
                      aria-label={viewMode === 'tree' ? t('切换为文档列表') : t('切换为文件树')}
                      aria-pressed={viewMode === 'list'}
                      onClick={onToggleView}
                    >
                      {viewMode === 'tree' ? (
                        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" aria-hidden="true">
                          <path d="M5.2 3.4h8.6M5.2 8h8.6M5.2 12.6h8.6" />
                          <circle cx="2.3" cy="3.4" r=".9" fill="currentColor" stroke="none" />
                          <circle cx="2.3" cy="8" r=".9" fill="currentColor" stroke="none" />
                          <circle cx="2.3" cy="12.6" r=".9" fill="currentColor" stroke="none" />
                        </svg>
                      ) : (
                        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="M2 3.2h4.2l1.3 1.5h6.5v8H2V3.2z" />
                          <path d="M2 6.4h12" />
                        </svg>
                      )}
                    </button>
                  </div>
                  {searchQuery.trim() !== '' && (
                    <div className="folder-search-options" role="group" aria-label={t('搜索选项')}>
                      <button
                        type="button"
                        id="folder-search-case-btn"
                        className={`file-view-toggle${searchOptions.caseSensitive ? ' on' : ''}`}
                        title={t('区分大小写')}
                        aria-label={t('区分大小写')}
                        aria-pressed={searchOptions.caseSensitive}
                        onClick={() => onSearchOptions({ caseSensitive: !searchOptions.caseSensitive })}
                      >
                        Aa
                      </button>
                      <button
                        type="button"
                        id="folder-search-whole-word-btn"
                        className={`file-view-toggle${searchOptions.wholeWord ? ' on' : ''}`}
                        title={t('全字匹配')}
                        aria-label={t('全字匹配')}
                        aria-pressed={searchOptions.wholeWord}
                        onClick={() => onSearchOptions({ wholeWord: !searchOptions.wholeWord })}
                      >
                        {t('全字')}
                      </button>
                      <button
                        type="button"
                        id="folder-search-regex-btn"
                        className={`file-view-toggle${searchOptions.regex ? ' on' : ''}`}
                        title={t('正则表达式')}
                        aria-label={t('正则表达式')}
                        aria-pressed={searchOptions.regex}
                        onClick={() => onSearchOptions({ regex: !searchOptions.regex })}
                      >
                        .*
                      </button>
                    </div>
                  )}
                  {renderLibraryBody(folder)}
                </>
              )}
            </div>
          )}
          {tab === 'outline' && (
            <div id="outline-content" className="outline-content sidebar-content-content">
              <Outline content={content} onJump={onJump} />
            </div>
          )}
        </div>
        {/* 拖宽（Typora 的 #typora-sidebar-resizer） */}
        <div
          className="typora-sidebar-resizer"
          id="typora-sidebar-resizer"
          onMouseDown={startResize}
        >
          <div className="typora-sidebar-resizer-bar" />
        </div>
        {/* 右键菜单：重命名 / 删除 / 在文件管理器中显示。
            必须 portal 到 body：侧栏自身是层叠上下文，弹层画在里面会被 App 根的 modal-overlay 盖住 */}
        {ctxMenu &&
          createPortal(
            <div
              className="context-menu-overlay"
              onMouseDown={() => setCtxMenu(null)}
              onContextMenu={(e) => e.preventDefault()}
            >
              <ul
                className="dropdown-menu context-menu"
                role="menu"
                style={{ left: ctxMenu.x, top: ctxMenu.y }}
                onMouseDown={(e) => e.stopPropagation()}
              >
                <li>
                  <a
                    autoFocus
                    {...btn(() => {
                      const p = ctxMenu.path
                      const dir = tree.find((n) => samePath(n.path, p))?.is_dir ? p : dirname(p)
                      setCtxMenu(null)
                      onCreateEntry(dir, false)
                    }, 'menuitem')}
                  >
                    {t('新建文件')}
                  </a>
                </li>
                <li>
                  <a
                    {...btn(() => {
                      const p = ctxMenu.path
                      const dir = tree.find((n) => samePath(n.path, p))?.is_dir ? p : dirname(p)
                      setCtxMenu(null)
                      onCreateEntry(dir, true)
                    }, 'menuitem')}
                  >
                    {t('新建文件夹')}
                  </a>
                </li>
                <li>
                  <a
                    {...btn(() => {
                      startRename(ctxMenu.path)
                      setCtxMenu(null)
                    }, 'menuitem')}
                  >
                    {t('重命名')}
                  </a>
                </li>
                <li>
                  <a
                    {...btn(() => {
                      setDeleting(ctxMenu.path)
                      setCtxMenu(null)
                    }, 'menuitem')}
                  >
                    {t('删除')}
                  </a>
                </li>
                <li>
                  <a
                    {...btn(() => {
                      onReveal(ctxMenu.path)
                      setCtxMenu(null)
                    }, 'menuitem')}
                  >
                    {t('在文件管理器中显示')}
                  </a>
                </li>
              </ul>
            </div>,
            document.body,
          )}
        {/* 删除确认（Typora：是否要删除 X？您可以从回收站恢复文件。） */}
        {deleting &&
          createPortal(
            <div className="modal-overlay" onMouseDown={() => setDeleting(null)}>
              <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
                <p>{t('是否要删除 {name}？', { name: basename(deleting) })}</p>
                <p className="preference-item-hint">{t('您可以从回收站恢复文件。')}</p>
                <div className="modal-buttons">
                  <button onClick={confirmDelete}>{t('删除')}</button>
                  <button className="modal-cancel" onClick={() => setDeleting(null)}>
                    {t('取消')}
                  </button>
                </div>
              </div>
            </div>,
            document.body,
          )}
      </div>
    </TreeCtx.Provider>
  )
}

// 复用 paths.ts 的 dirname（自带根分隔符处理；不要在这里再写一份 split/filter 的）
