import { useEffect, useRef, useState } from 'react'
import type { LineEnding } from './lineEndings'

/**
 * 状态栏（度量参照 Typora 原版 window.html 的 footer.ty-footer + window.css，那份文件在只读参照目录里）：
 * height 28px、font-size 12px、border-top 1px solid #ddd。
 * 左 = 侧边栏开关（#outline-btn，圆形按钮）+ 仅源码模式显示的「退出源代码模式」；
 * 右 = 「N 词」+ 点击展开的统计面板（分钟／行／词／字符）。文案取自 Panel.json。
 */
interface StatusbarProps {
  sidebarVisible: boolean
  onToggleSidebar: () => void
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
        title="字数统计"
        onClick={() => setPanelOpen((v) => !v)}
      >
        <span id="footer-word-count-label">
          {selection ? `选中 ${selection.words} 词` : `${stats.words} 词`}
        </span>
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
          <li className="divider" />
          <li>
            <span className="footer-word-count-info-line">换行符</span>
          </li>
          <li className="footer-line-ending-item">
            <div className="line-ending-switch" role="group" aria-label="换行符">
              <button
                type="button"
                className={lineEnding === 'lf' ? 'active' : ''}
                aria-pressed={lineEnding === 'lf'}
                onClick={() => onSetLineEnding('lf')}
              >
                Unix 换行符 (LF)
              </button>
              <button
                type="button"
                className={lineEnding === 'crlf' ? 'active' : ''}
                aria-pressed={lineEnding === 'crlf'}
                onClick={() => onSetLineEnding('crlf')}
              >
                Windows 换行符 (CRLF)
              </button>
            </div>
          </li>
        </ul>
      )}
    </footer>
  )
}
