import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { Outline } from './Outline'
import { dirname } from './paths'
import type { FileNode } from './ipc'

/**
 * 侧边栏（参照 resources/window.html 的 #typora-sidebar）：
 * 宽 --sidebar-width（270px 起，可拖拽调宽）、顶部 tab「文件 / 大纲 / 查找」、底部 footer。
 * 文件 tab 是文件树（file-library-node 模板的结构：open-state + icon + title + children），
 * 文件夹懒加载，点击展开/折叠再读一层；空态文案取自 Front.json。
 */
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
  sidebarWidth: number
  onResizeWidth: (px: number) => void
  busy: boolean
}

const TABS: [SidebarTab, string][] = [
  ['files', '文件'],
  ['outline', '大纲'],
  ['search', '查找'],
]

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
  return (
    <div
      className={`file-library-node file-tree-node ${activePath === node.path ? 'active' : ''}`}
      data-path={node.path}
      data-has-sub={node.has_sub}
      tabIndex={-1}
    >
      <div
        className="file-node-content"
        style={{ paddingLeft: depth * 16 + 8 }}
        draggable={false}
        onClick={() => (node.is_dir ? onToggleDir(node.path) : onOpenFile(node.path))}
      >
        <span className="file-node-open-state">
          {node.is_dir && (
            <svg width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" style={{ transform: open ? 'rotate(90deg)' : undefined }}>
              <path d="M6 3l5 5-5 5" />
            </svg>
          )}
        </span>
        <i className="file-node-icon">
          {node.is_dir ? (
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2">
              <path d="M1 3.5h5l1.5 2H15v8H1V3.5z" />
            </svg>
          ) : (
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2">
              <path d="M3 1h6l4 4v10H3V1zm6 0v4h4" />
            </svg>
          )}
        </i>
        <span className="file-node-title">{node.name}</span>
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
  const { childrenOf } = useTree()
  const kids = childrenOf(parentPath)
  return (
    <>
      {kids.length === 0 && <div className="sidebar-empty-hint">加载中…</div>}
      {kids.map((n) => (
        <TreeNode key={n.path} node={n} depth={depth} expanded={expanded} onToggleDir={onToggleDir} onOpenFile={onOpenFile} activePath={activePath} />
      ))}
    </>
  )
}

/** 从 Sidebar 的 React Context 拿树（TreeNode 递归要用） */
const TreeCtx = createContext<{ childrenOf: (parent: string) => FileNode[] }>({ childrenOf: () => [] })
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
  sidebarWidth,
  onResizeWidth,
  busy,
}: SidebarProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const resizing = useRef(false)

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
    tree.filter((n) => n.path !== parent && dirname(n.path) === parent)

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault()
    resizing.current = true
    const startX = e.clientX
    const startW = sidebarWidth
    const onMove = (ev: MouseEvent) => {
      if (!resizing.current) return
      onResizeWidth(Math.max(170, Math.min(480, startW + ev.clientX - startX)))
    }
    const onUp = () => {
      resizing.current = false
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  return (
    <TreeCtx.Provider value={{ childrenOf }}>
      <div className="typora-sidebar stopselect" id="typora-sidebar" style={{ width: sidebarWidth }}>
        <div className="info-panel-tab-wrapper">
          <div style={{ flex: 1 }} />
          {TABS.map(([key, label]) => (
            <div
              key={key}
              className={`info-panel-tab ${tab === key ? 'active' : ''}`}
              id={`info-panel-tab-${key}`}
              onClick={() => onTab(key)}
            >
              <div className="info-panel-tab-title">{label}</div>
              <div className="info-panel-tab-border" />
            </div>
          ))}
        </div>
        <div className="sidebar-content" id="sidebar-content">
          {tab === 'files' && (
            <div id="file-library" className="sidebar-content-content">
              {!folder ? (
                <div className="sidebar-empty-hint">没有打开的文件夹</div>
              ) : busy ? (
                <div className="sidebar-empty-hint">加载中</div>
              ) : (
                <>
                  {tree.filter((n) => dirname(n.path) === folder).length === 0 && (
                    <div className="sidebar-empty-hint">没有文件</div>
                  )}
                  {tree
                    .filter((n) => dirname(n.path) === folder)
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
                <div className="sidebar-empty-hint">大纲内容为空</div>
              )}
            </div>
          )}
          {tab === 'search' && (
            <div className="sidebar-content-content">
              <div className="sidebar-empty-hint">全局搜索未实现</div>
            </div>
          )}
        </div>
        <div className="sidebar-footer" id="ty-sidebar-footer">
          <div className="sidebar-footer-item footer-item-right footer-btn" id="sidebar-new-file-btn" title="新建文件" onClick={onNewFile}>
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
              <path d="M8 3v10M3 8h10" />
            </svg>
          </div>
          <div className="sidebar-footer-main-item" ref={menuRef}>
            <span className="sidebar-footer-item" id="sidebar-menu-btn" onClick={() => setMenuOpen((v) => !v)}>
              <span className="sidebar-footer-main-item-label">打开文件夹…</span>
              <span className="footer-btn">
                <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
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
      </div>
    </TreeCtx.Provider>
  )
}

// 复用 paths.ts 的 dirname（自带根分隔符处理；不要在这里再写一份 split/filter 的）
