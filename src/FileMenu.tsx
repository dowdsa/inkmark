import { useEffect, useRef, useState } from 'react'
import { getRecentFiles } from './ipc'
import { basename } from './paths'

interface FileMenuProps {
  onOpen: () => void
  onNew: () => void
  onOpenPath: (path: string) => void
  outlineVisible: boolean
  onToggleOutline: () => void
  onToggleSource: () => void
}

/** 标题栏 ☰ 菜单：新建/打开/最近文件 + 大纲/源码模式开关 */
export function FileMenu({
  onOpen,
  onNew,
  onOpenPath,
  outlineVisible,
  onToggleOutline,
  onToggleSource,
}: FileMenuProps) {
  const [open, setOpen] = useState(false)
  const [recent, setRecent] = useState<string[]>([])
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    void getRecentFiles().then(setRecent).catch(() => setRecent([]))
    const onDocClick = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [open])

  const run = (fn: () => void) => () => {
    setOpen(false)
    fn()
  }

  return (
    <div className="file-menu" ref={ref}>
      <button
        className="titlebar-icon"
        title="菜单"
        onClick={() => setOpen((v) => !v)}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
          <path d="M2 3.5h12V5H2V3.5zm0 3.5h12v1.5H2V7zm0 3.5h12V12H2v-1.5z" />
        </svg>
      </button>
      {open && (
        <div className="file-menu-dropdown">
          <div className="file-menu-item" onClick={run(onNew)}>
            <span>新建</span>
            <span className="file-menu-key">Ctrl+N</span>
          </div>
          <div className="file-menu-item" onClick={run(onOpen)}>
            <span>打开…</span>
            <span className="file-menu-key">Ctrl+O</span>
          </div>
          <div className="file-menu-sep" />
          <div className="file-menu-item" onClick={run(onToggleOutline)}>
            <span>{outlineVisible ? '隐藏大纲' : '显示大纲'}</span>
            <span className="file-menu-key">Ctrl+Shift+1</span>
          </div>
          <div className="file-menu-item" onClick={run(onToggleSource)}>
            <span>源码模式</span>
            <span className="file-menu-key">Ctrl+/</span>
          </div>
          {recent.length > 0 && (
            <>
              <div className="file-menu-sep" />
              <div className="file-menu-label">最近文件</div>
              {recent.map((path) => (
                <div
                  key={path}
                  className="file-menu-item"
                  title={path}
                  onClick={run(() => onOpenPath(path))}
                >
                  <span className="file-menu-name">{basename(path)}</span>
                </div>
              ))}
            </>
          )}
        </div>
      )}
    </div>
  )
}
