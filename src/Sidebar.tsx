import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Outline } from './Outline'
import { basename, dirname, isSameOrInside, samePath } from './paths'
import { isImeComposing } from './ime.ts'
import type { FileNode, SearchHit } from './ipc'

/**
 * 侧边栏（参照 resources/window.html 的 #typora-sidebar）：
 * 宽 --sidebar-width（270px 起，可拖拽调宽）、顶部 tab「文件 / 大纲 / 查找」、底部 footer。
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
export type SidebarTab = 'files' | 'outline' | 'search'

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
  onNewFile: () => void
  onOpenFolder: () => void
  onReveal: (path: string) => void
  onRefresh: () => void
  /** 重命名（同目录改名）；抛错时 Sidebar 留住编辑态让用户改 */
  onRename: (path: string, newName: string) => Promise<void>
  /** 拖拽移动：把 path 移进 targetDir 目录（同目录原地放 = 无操作） */
  onMove: (path: string, targetDir: string) => Promise<void>
  /** 删除（移到回收站） */
  onDelete: (path: string) => Promise<void>
  sidebarWidth: number
  onResizeWidth: (px: number) => void
  busy: boolean
  loadedDirs: string[]
  /** 侧栏「查找」tab 的全局搜索（文件夹内全文搜索） */
  searchQuery: string
  searchHits: SearchHit[]
  searchTruncated: boolean
  onSearch: (q: string) => void
  onOpenHit: (hit: SearchHit) => void
}

/* 空占位（Typora window.html 的 <div style="flex:1">）：让「文件」靠左、「大纲/查找」靠右，
   两个 tab 组之间留空白。全挤在一起、或者只用一个占位，tab 位置就和 Typora 对不上 */
const FlexSpacer = () => <div style={{ flex: 1 }} />

function Tab({
  id,
  label,
  onTab,
}: {
  id: string
  label: string
  onTab: () => void
}) {
  return (
    <div className="info-panel-tab" id={id} {...btn(onTab, 'tab')}>
      <div className="info-panel-tab-title">{label}</div>
      <div className="info-panel-tab-border" />
    </div>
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
      className={`file-library-node file-tree-node ${activePath != null && samePath(activePath, node.path) ? 'active' : ''} ${dragOver === node.path ? 'drag-over' : ''}`}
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
          {node.is_dir ? (
            open ? (
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
                <path d="M1.8 4.2a1 1 0 0 1 1-1h3.1l1.5 1.8h6.8a1 1 0 0 1 1 1v1.1H3.6a1 1 0 0 0-.96.72L1.8 12.6V4.2z" />
                <path d="M3.6 7.1h10.6a1 1 0 0 1 .96 1.28l-1.2 4.1a1 1 0 0 1-.96.72H2.8a1 1 0 0 1-.96-1.26l1.4-4.1a.9.9 0 0 1 .86-.74z" />
              </svg>
            ) : (
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round">
                <path d="M1.8 4.2a1 1 0 0 1 1-1h3.1l1.5 1.8h6.8a1 1 0 0 1 1 1v6.3a1 1 0 0 1-1 1H2.8a1 1 0 0 1-1-1V4.2z" />
              </svg>
            )
          ) : (
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2">
              <path d="M3 1h6l4 4v10H3V1zm6 0v4h4" />
            </svg>
          )}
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
  const { childrenOf, loadedDirs } = useTree()
  const kids = childrenOf(parentPath)
  const loaded = loadedDirs.some((p) => samePath(p, parentPath))
  return (
    <>
      {kids.length === 0 && (
        <div className="empty-file-placehoder tree-empty" style={{ paddingLeft: depth * 16 + 8 }}>
          {loaded ? '空文件夹' : '加载中…'}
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
const useTree = () => useContext(TreeCtx)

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
  onNewFile,
  onOpenFolder,
  onReveal,
  onRefresh,
  onRename,
  onMove,
  onDelete,
  sidebarWidth,
  onResizeWidth,
  busy,
  loadedDirs,
  searchQuery,
  searchHits,
  searchTruncated,
  onSearch,
  onOpenHit,
}: SidebarProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const resizing = useRef(false)
  // 右键菜单 / 重命名 / 删除确认
  const [ctxMenu, setCtxMenu] = useState<{ path: string; x: number; y: number } | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<string | null>(null)
  // 拖拽移动
  const [dragging, setDragging] = useState<string | null>(null)
  const [dragOver, setDragOver] = useState<string | null>(null)

  const dropInto = (targetDir: string) => {
    const src = dragging
    setDragging(null)
    setDragOver(null)
    if (!src || samePath(dirname(src), targetDir)) return
    if (isSameOrInside(targetDir, src)) return // 目录不能拖进自己/后代
    void onMove(src, targetDir).catch(() => {}) // 错误条由 App 弹
  }

  const renameBusy = useRef(false)
  const commitRename = (path: string, newName: string) => {
    if (renameBusy.current) return
    renameBusy.current = true
    void (async () => {
      try {
        await onRename(path, newName)
        setRenaming(null)
      } catch {
        // App 已弹错误条；留着输入框让用户改个名字
      } finally {
        renameBusy.current = false
      }
    })()
  }

  const confirmDelete = () => {
    const path = deleting
    setDeleting(null)
    if (path) void onDelete(path).catch(() => {}) // 错误条由 App 弹
  }

  // 点外面收起侧栏菜单
  useEffect(() => {
    if (!menuOpen) return
    const onDoc = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [menuOpen])

  const childrenOf = (parent: string): FileNode[] =>
    tree.filter((n) => !samePath(n.path, parent) && samePath(dirname(n.path), parent))

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault()
    resizing.current = true
    const root = document.documentElement
    root.classList.add('sidebar-resizing') // 拖拽时禁掉宽度过渡，避免跟在鼠标后面追
    const startX = e.clientX
    const startW = sidebarWidth
    let latest = startW
    let frame = 0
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
    const onUp = () => {
      resizing.current = false
      if (frame) cancelAnimationFrame(frame)
      root.style.setProperty('--sidebar-width', `${latest}px`)
      root.classList.remove('sidebar-resizing')
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      if (latest !== startW) onResizeWidth(latest)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  return (
    <TreeCtx.Provider
      value={{
        childrenOf,
        loadedDirs,
        renaming,
        startRename: setRenaming,
        commitRename,
        cancelRename: () => setRenaming(null),
        dragging,
        dragOver,
        setDragging,
        setDragOver,
        dropInto,
      }}
    >
      {/* use-file-tree-style：Typora 加在 #typora-sidebar 上。没有它
          .active-tab-files.use-file-tree-style .sidebar-content{bottom:30px} 不生效，
          底部 footer（新建文件／打开文件夹）也一直是 display:none */}
      <div className="typora-sidebar use-file-tree-style stopselect" id="typora-sidebar">
        {/* tab 结构照 Typora 原版 window.html：占位 + 左「文件」/ 右「大纲」「查找」+ 尾占位。
            id 必须是 info-panel-tab-file（单数）——chrome.css 的
            .active-tab-files #info-panel-tab-file{font-weight:700} 与那条 4px 下划线只认它 */}
        <div className="info-panel-tab-wrapper ty-tab-wrapper">
          <FlexSpacer />
          <Tab id="info-panel-tab-file" label="文件" onTab={() => onTab('files')} />
          <FlexSpacer />
          <Tab id="info-panel-tab-outline" label="大纲" onTab={() => onTab('outline')} />
          <Tab id="info-panel-tab-search" label="查找" onTab={() => onTab('search')} />
          <FlexSpacer />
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
                setCtxMenu({
                  path: el.dataset.path,
                  x: Math.min(e.clientX, window.innerWidth - 160),
                  y: Math.min(e.clientY, window.innerHeight - 120),
                })
              }}
            >
              {!folder ? (
                <div className="empty-file-placehoder">没有打开的文件夹</div>
              ) : busy ? (
                <div className="empty-file-placehoder">加载中</div>
              ) : (
                <>
                  {tree.filter((n) => samePath(dirname(n.path), folder)).length === 0 && (
                    <div className="empty-file-placehoder">没有文件</div>
                  )}
                  {tree
                    .filter((n) => samePath(dirname(n.path), folder))
                    .map((n) => (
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
              )}
            </div>
          )}
          {tab === 'outline' && (
            <div id="outline-content" className="outline-content sidebar-content-content">
              {content.trim() ? (
                <Outline content={content} onJump={onJump} />
              ) : (
                <div className="empty-file-placehoder">大纲内容为空</div>
              )}
            </div>
          )}
          {tab === 'search' && (
            <div id="file-library-search" className="sidebar-content-content ty-sidebar-search-panel">
              <input
                id="file-library-search-input"
                className="form-control"
                placeholder="在文件夹内搜索"
                spellCheck={false}
                disabled={!folder}
                value={searchQuery}
                onChange={(e) => onSearch(e.target.value)}
              />
              <div id="file-library-search-result">
                {!folder ? (
                  <div className="empty-file-placehoder">先打开一个文件夹</div>
                ) : !searchQuery.trim() ? (
                  <div className="empty-file-placehoder">输入关键字搜索当前文件夹</div>
                ) : searchHits.length === 0 ? (
                  <div className="empty-file-placehoder">没有匹配的文件</div>
                ) : (
                  <>
                    {searchHits.map((h, i) => (
                      <div
                        key={`${h.path}:${h.line}:${i}`}
                        className="ty-search-item"
                        onClick={() => onOpenHit(h)}
                      >
                        <div className="ty-search-item-summary">
                          <span className="file-list-item-file-name">{basename(h.path)}</span>
                          <span className="file-list-item-parent-loc">{dirname(h.path)}</span>
                        </div>
                        <div className="ty-search-item-line">{h.text}</div>
                      </div>
                    ))}
                    {searchTruncated && (
                      <div className="empty-file-placehoder">结果不全：最多扫描 500 个文件、返回 200 条命中</div>
                    )}
                  </>
                )}
              </div>
            </div>
          )}
        </div>
        <div className="sidebar-footer" id="ty-sidebar-footer">
          <div className="sidebar-footer-item footer-item-right footer-btn" id="sidebar-new-file-btn" title="新建文件" {...btn(onNewFile)}>
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
              <path d="M8 3v10M3 8h10" />
            </svg>
          </div>
          <div className="sidebar-footer-main-item" ref={menuRef}>
            <span className="sidebar-footer-item" id="sidebar-menu-btn" {...btn(() => setMenuOpen((v) => !v))}>
              <span className="sidebar-footer-main-item-label">打开文件夹…</span>
              <span className="footer-btn">
                <svg aria-hidden="true" width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
                  <circle cx="8" cy="3" r="1.3" />
                  <circle cx="8" cy="8" r="1.3" />
                  <circle cx="8" cy="13" r="1.3" />
                </svg>
              </span>
            </span>
            {menuOpen && (
              <ul className="dropdown-menu" id="sidebar-files-menu" role="menu">
                <li role="presentation" className="menuitem-group-label">
                  <span>操作</span>
                </li>
                <li role="presentation">
                  <a role="menuitem" onClick={() => { setMenuOpen(false); onNewFile() }}>
                    新建文件
                  </a>
                </li>
                <li role="presentation">
                  <a role="menuitem" onClick={() => { setMenuOpen(false); onOpenFolder() }}>
                    打开文件夹…
                  </a>
                </li>
                <li role="presentation">
                  <a
                    role="menuitem"
                    aria-disabled={!folder}
                    onClick={() => {
                      if (!folder) return
                      setMenuOpen(false)
                      onReveal(folder)
                    }}
                  >
                    在文件管理器中显示
                  </a>
                </li>
                <li role="presentation">
                  <a role="menuitem" aria-disabled={!folder} onClick={() => { if (!folder) return; setMenuOpen(false); onRefresh() }}>
                    刷新
                  </a>
                </li>
                <li role="presentation" className="menuitem-group-label">
                  <span>排序</span>
                </li>
                <li role="presentation">
                  <a role="menuitem" aria-disabled>
                    自然排序（升序）
                  </a>
                </li>
              </ul>
            )}
          </div>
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
                style={{ left: ctxMenu.x, top: ctxMenu.y }}
                onMouseDown={(e) => e.stopPropagation()}
              >
                <li>
                  <a role="menuitem" onClick={() => { setRenaming(ctxMenu.path); setCtxMenu(null) }}>
                    重命名
                  </a>
                </li>
                <li>
                  <a role="menuitem" onClick={() => { setDeleting(ctxMenu.path); setCtxMenu(null) }}>
                    删除
                  </a>
                </li>
                <li>
                  <a role="menuitem" onClick={() => { onReveal(ctxMenu.path); setCtxMenu(null) }}>
                    在文件管理器中显示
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
                <p>是否要删除 {basename(deleting)}？</p>
                <p className="preference-item-hint">您可以从回收站恢复文件。</p>
                <div className="modal-buttons">
                  <button onClick={confirmDelete}>删除</button>
                  <button className="modal-cancel" onClick={() => setDeleting(null)}>
                    取消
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
