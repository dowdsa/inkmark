import { useEffect, useRef, useState } from 'react'
import type { LineEnding } from './lineEndings'
import { dirname } from './paths'

/**
 * 状态栏（度量参照 Typora 原版 window.html 的 footer.ty-footer + window.css，那份文件在只读参照目录里）：
 * height 28px、font-size 12px、border-top 1px solid #ddd。
 * 左 = 侧边栏开关（#outline-btn，圆形按钮）+ 当前文件所在目录（点击打开）+ 仅源码模式显示的「退出源代码模式」；
 * 右 = 「N 词」+ 点击展开的统计面板（分钟／行／词／字符）。文案取自 Panel.json。
 */
interface StatusbarProps {
  sidebarVisible: boolean
  onToggleSidebar: () => void
  filePath: string | null
  onOpenFolder: (dir: string) => void
  sourceMode: boolean
  onExitSource: () => void
  stats: { words: number; chars: number; lines: number }
  /** 有选区时给选中部分的统计（Typora：选中部分） */
  selection: { words: number; chars: number } | null
  lineEnding: LineEnding
  onSetLineEnding: (ending: LineEnding) => void
}

/** Typora 的阅读时间：1 分钟起步，按每分钟约 200 词粗估（精确口径待对 frame.js） */
function readMinutes(words: number): string {
  return `≤ ${Math.max(1, Math.ceil(words / 200))}`
}

export function Statusbar({
  sidebarVisible,
  onToggleSidebar,
  filePath,
  onOpenFolder,
  sourceMode,
  onExitSource,
  stats,
  selection,
  lineEnding,
  onSetLineEnding,
}: StatusbarProps) {
  const [panelOpen, setPanelOpen] = useState(false)
  const wordCountRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLUListElement>(null)
  const folder = filePath ? dirname(filePath) : null

  // 点空白处或按 Esc 收起字数统计面板
  useEffect(() => {
    if (!panelOpen) return
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (wordCountRef.current?.contains(target) || panelRef.current?.contains(target)) return
      setPanelOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPanelOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [panelOpen])

  return (
    <footer className="ty-footer stopselect" id="ty-footer">
      <div className="footer-item footer-item-left" id="outline-btn-wrapper">
        <span
          id="outline-btn"
          title="显示／隐藏侧边栏"
          className={sidebarVisible ? 'sidebar-open' : ''}
          onClick={onToggleSidebar}
        >
          <svg className="outline-circle" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3">
            <circle cx="8" cy="8" r="6.2" />
            <circle className="outline-dot" cx="8" cy="8" r="3" fill="currentColor" stroke="none" />
          </svg>
          <svg className="outline-chevron" width="9" height="9" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M10 2L4 8l6 6" />
          </svg>
        </span>
      </div>
      {folder && (
        <div
          className="footer-item footer-item-left"
          id="footer-folder-location"
          role="button"
          tabIndex={0}
          data-tip={`打开所在目录：${folder}`}
          aria-label={`打开所在目录 ${folder}`}
          onClick={() => onOpenFolder(folder)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              onOpenFolder(folder)
            }
          }}
        >
          <svg className="footer-folder-icon" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" aria-hidden="true">
            <path d="M1.7 4.2c0-.6.4-1 1-1h3l1.4 1.5h5.2c.6 0 1 .4 1 1v5.6c0 .6-.4 1-1 1H2.7c-.6 0-1-.4-1-1V4.2Z" />
          </svg>
          <span className="footer-folder-path">{folder}</span>
        </div>
      )}
      {sourceMode && (
        <div
          className="footer-item footer-item-left footer-btn"
          id="toggle-sourceview-btn"
          title="退出源代码模式"
          onClick={onExitSource}
        >
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M6 4L2 8l4 4M10 4l4 4-4 4" />
          </svg>
          <span>退出源代码模式</span>
        </div>
      )}
      <div
        ref={wordCountRef}
        className="footer-item footer-item-right"
        id="footer-word-count"
        data-tip="字数统计"
        onClick={() => setPanelOpen((v) => !v)}
      >
        <span id="footer-word-count-label">
          {selection ? `选中 ${selection.words} 词` : `${stats.words} 词`}
        </span>
      </div>
      <div
        className="footer-item footer-item-right"
        id="footer-line-ending"
        role="button"
        tabIndex={0}
        data-tip={`换行符：${lineEnding === 'crlf' ? 'Windows 换行符 (CRLF)' : 'Unix 换行符 (LF)'}（点击切换）`}
        aria-label="切换换行符"
        onClick={() => onSetLineEnding(lineEnding === 'lf' ? 'crlf' : 'lf')}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onSetLineEnding(lineEnding === 'lf' ? 'crlf' : 'lf')
          }
        }}
      >
        <span id="footer-line-ending-label">{lineEnding === 'crlf' ? 'CRLF' : 'LF'}</span>
      </div>
      {panelOpen && (
        <ul ref={panelRef} id="footer-word-count-info" className="dropdown-menu">
          <li>
            <span className="footer-word-count-info-line">字数统计</span>
          </li>
          <li className="divider" />
          <li>
            <table>
              <tbody>
                <tr>
                  <td>{readMinutes(stats.words)}</td>
                  <td>分钟</td>
                </tr>
                <tr>
                  <td>{stats.lines}</td>
                  <td>行</td>
                </tr>
                <tr>
                  <td>{stats.words}</td>
                  <td>词</td>
                </tr>
                <tr>
                  <td>{stats.chars}</td>
                  <td>字符</td>
                </tr>
              </tbody>
            </table>
          </li>
          {selection && (
            <>
              <li className="divider" />
              <li>
                <span className="footer-word-count-info-line">选中部分</span>
              </li>
              <li>
                <table>
                  <tbody>
                    <tr>
                      <td>{selection.words}</td>
                      <td>词</td>
                    </tr>
                    <tr>
                      <td>{selection.chars}</td>
                      <td>字符</td>
                    </tr>
                  </tbody>
                </table>
              </li>
            </>
          )}
        </ul>
      )}
    </footer>
  )
}
