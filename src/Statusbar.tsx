import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { LineEnding } from './lineEndings'
import { basename, dirname, sep } from './paths'
import { ENCODINGS, encodingLabel, type TextEncoding } from './encoding'
import { useI18n } from './i18n'

/**
 * 状态栏（度量参照 Typora 原版 window.html 的 footer.ty-footer + window.css，那份文件在只读参照目录里）：
 * height 28px、font-size 12px、border-top 1px solid #ddd。
 * 左 = 侧边栏开关（#outline-btn，圆形按钮）+ 当前文件所在目录（点击打开）+ 仅源码模式显示的「退出源代码模式」；
 * 右 = 从左到右「N 词」、换行符（LF/CRLF）、字符集（UTF-8/UTF-8 BOM/GB18030，点击展开菜单）；
 * 「N 词」点击展开统计面板（分钟／行／词／字符）。文案取自 Panel.json。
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
  encoding: TextEncoding
  onSetEncoding: (encoding: TextEncoding) => void
  /** 右下角齿轮按钮打开偏好设置 */
  onOpenPreferences: () => void
}

/** Typora 阅读时间按每分钟约 200 词粗估（精确口径待对 frame.js） */
const WORDS_PER_MINUTE = 200

function readMinutes(words: number): number {
  return Math.max(1, Math.ceil(words / WORDS_PER_MINUTE))
}

/** Enter / Space 激活：下拉开关、按钮与菜单项共用同一套键盘行为 */
const activate = (fn: () => void) => (e: ReactKeyboardEvent) => {
  if (e.key !== 'Enter' && e.key !== ' ') return
  e.preventDefault()
  fn()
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
  encoding,
  onSetEncoding,
  onOpenPreferences,
}: StatusbarProps) {
  const { t } = useI18n()
  const [panelOpen, setPanelOpen] = useState(false)
  const [encodingOpen, setEncodingOpen] = useState(false)
  const toggleWordCount = () => {
    setPanelOpen((v) => !v)
    setEncodingOpen(false)
  }
  const toggleEncodingMenu = () => {
    setEncodingOpen((v) => !v)
    setPanelOpen(false)
  }
  const wordCountRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLUListElement>(null)
  const encodingBtnRef = useRef<HTMLDivElement>(null)
  const encodingMenuRef = useRef<HTMLUListElement>(null)
  const folder = filePath ? dirname(filePath) : null
  const fileName = filePath ? basename(filePath) : ''
  const folderSep = folder && !/[\\/]$/.test(folder) ? sep(folder) : ''

  // 点空白处或按 Esc 收起字数统计面板 / 字符集菜单
  useEffect(() => {
    if (!panelOpen && !encodingOpen) return
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (
        panelOpen &&
        !wordCountRef.current?.contains(target) &&
        !panelRef.current?.contains(target)
      ) {
        setPanelOpen(false)
      }
      if (
        encodingOpen &&
        !encodingBtnRef.current?.contains(target) &&
        !encodingMenuRef.current?.contains(target)
      ) {
        setEncodingOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPanelOpen(false)
        setEncodingOpen(false)
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [panelOpen, encodingOpen])

  return (
    <footer className="ty-footer stopselect" id="ty-footer">
      <div className="footer-item footer-item-left" id="outline-btn-wrapper">
        <button
          type="button"
          id="outline-btn"
          title={t('显示／隐藏侧边栏')}
          aria-label={t('显示／隐藏侧边栏')}
          aria-pressed={sidebarVisible}
          className={sidebarVisible ? 'sidebar-open' : ''}
          style={{ border: 0, background: 'transparent', padding: 0, color: 'inherit', cursor: 'pointer' }}
          onClick={onToggleSidebar}
        >
          <svg className="outline-circle" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3">
            <circle cx="8" cy="8" r="6.2" />
            <circle className="outline-dot" cx="8" cy="8" r="3" fill="currentColor" stroke="none" />
          </svg>
          <svg className="outline-chevron" width="9" height="9" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M10 2L4 8l6 6" />
          </svg>
        </button>
      </div>
      {folder && (
        <div
          className="footer-item footer-item-left"
          id="footer-folder-location"
          role="button"
          tabIndex={0}
          data-tip={t('打开所在目录：{dir}', { dir: folder })}
          aria-label={t('打开所在目录 {dir}（当前文件 {file}）', { dir: folder, file: fileName })}
          onClick={() => onOpenFolder(folder)}
          onKeyDown={activate(() => onOpenFolder(folder))}
        >
          <svg className="footer-folder-icon" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" aria-hidden="true">
            <path d="M1.7 4.2c0-.6.4-1 1-1h3l1.4 1.5h5.2c.6 0 1 .4 1 1v5.6c0 .6-.4 1-1 1H2.7c-.6 0-1-.4-1-1V4.2Z" />
          </svg>
          <span className="footer-folder-path">{folder}</span>
          {folderSep && (
            <span className="footer-folder-sep" aria-hidden="true">
              {folderSep}
            </span>
          )}
          <span className="footer-file-name">{fileName}</span>
        </div>
      )}
      {sourceMode && (
        <div
          className="footer-item footer-item-left footer-btn"
          id="toggle-sourceview-btn"
          role="button"
          tabIndex={0}
          title={t('退出源代码模式')}
          aria-label={t('退出源代码模式')}
          onClick={onExitSource}
          onKeyDown={activate(onExitSource)}
        >
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <path d="M6 4L2 8l4 4M10 4l4 4-4 4" />
          </svg>
          <span>{t('退出源代码模式')}</span>
        </div>
      )}
      <div
        className="footer-item footer-item-right"
        id="footer-settings"
        role="button"
        tabIndex={0}
        title={t('偏好设置')}
        data-tip={t('偏好设置')}
        aria-label={t('打开偏好设置')}
        onClick={onOpenPreferences}
        onKeyDown={activate(onOpenPreferences)}
      >
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="3.1" />
          <path d="M19.1 14.5a1.6 1.6 0 0 0 .32 1.76l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.6 1.6 0 0 0-1.76-.32 1.6 1.6 0 0 0-.97 1.47v.17a2 2 0 1 1-4 0v-.09a1.6 1.6 0 0 0-1.05-1.47 1.6 1.6 0 0 0-1.76.32l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.6 1.6 0 0 0 .32-1.76 1.6 1.6 0 0 0-1.47-.97h-.17a2 2 0 1 1 0-4h.09a1.6 1.6 0 0 0 1.47-1.05 1.6 1.6 0 0 0-.32-1.76l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.6 1.6 0 0 0 1.76.32h.08a1.6 1.6 0 0 0 .97-1.47v-.17a2 2 0 1 1 4 0v.09a1.6 1.6 0 0 0 .97 1.47 1.6 1.6 0 0 0 1.76-.32l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.6 1.6 0 0 0-.32 1.76v.08a1.6 1.6 0 0 0 1.47.97h.17a2 2 0 1 1 0 4h-.09a1.6 1.6 0 0 0-1.47.97z" />
        </svg>
      </div>
      <div
        ref={encodingBtnRef}
        className="footer-item footer-item-right"
        id="footer-encoding"
        role="button"
        tabIndex={0}
        aria-haspopup="menu"
        aria-expanded={encodingOpen}
        data-tip={encodingOpen ? undefined : t('字符集：{name}（保存时生效，点击切换）', { name: encodingLabel(encoding) })}
        aria-label={t('字符集 {name}', { name: encodingLabel(encoding) })}
        onClick={toggleEncodingMenu}
        onKeyDown={activate(toggleEncodingMenu)}
      >
        <span id="footer-encoding-label">{encodingLabel(encoding)}</span>
      </div>
      <div
        className="footer-item footer-item-right"
        id="footer-line-ending"
        role="button"
        tabIndex={0}
        data-tip={t('换行符：{name}（点击切换）', { name: lineEnding === 'crlf' ? t('Windows 换行符 (CRLF)') : t('Unix 换行符 (LF)') })}
        aria-label={t('切换换行符')}
        onClick={() => onSetLineEnding(lineEnding === 'lf' ? 'crlf' : 'lf')}
        onKeyDown={activate(() => onSetLineEnding(lineEnding === 'lf' ? 'crlf' : 'lf'))}
      >
        <span id="footer-line-ending-label">{lineEnding === 'crlf' ? 'CRLF' : 'LF'}</span>
      </div>
      <div
        ref={wordCountRef}
        className="footer-item footer-item-right"
        id="footer-word-count"
        role="button"
        tabIndex={0}
        aria-haspopup="true"
        aria-expanded={panelOpen}
        aria-controls="footer-word-count-info"
        data-tip={t('字数统计')}
        onClick={toggleWordCount}
        onKeyDown={activate(toggleWordCount)}
      >
        <span id="footer-word-count-label">
          {selection ? t('选中 {n} 词', { n: selection.words }) : t('{n} 词', { n: stats.words })}
        </span>
      </div>
      {encodingOpen && (
        <ul
          ref={encodingMenuRef}
          id="footer-encoding-info"
          className="dropdown-menu"
          role="menu"
          aria-label={t('字符集')}
        >
          <li className="menuitem-group-label" role="presentation">
            {t('字符集（保存时生效）')}
          </li>
          {ENCODINGS.map((item) => (
            <li key={item.id} role="none">
              <a
                role="menuitemradio"
                aria-checked={item.id === encoding}
                tabIndex={0}
                className={item.id === encoding ? 'select' : ''}
                onClick={() => {
                  onSetEncoding(item.id)
                  setEncodingOpen(false)
                }}
                onKeyDown={activate(() => {
                  onSetEncoding(item.id)
                  setEncodingOpen(false)
                })}
              >
                <span className="footer-encoding-check" aria-hidden="true" />
                <span>{item.id === 'gb18030' ? t('GB18030（GBK）') : item.menuLabel}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {panelOpen && (
        <ul
          ref={panelRef}
          id="footer-word-count-info"
          className="dropdown-menu"
          role="menu"
          aria-label={t('字数统计')}
        >
          <li>
            <span className="footer-word-count-info-line">{t('字数统计')}</span>
          </li>
          <li className="divider" />
          <li>
            <table>
              <tbody>
                <tr>
                  <td>≤ {readMinutes(stats.words)}</td>
                  <td>{t('分钟')}</td>
                </tr>
                <tr>
                  <td>{stats.lines}</td>
                  <td>{t('行')}</td>
                </tr>
                <tr>
                  <td>{stats.words}</td>
                  <td>{t('词')}</td>
                </tr>
                <tr>
                  <td>{stats.chars}</td>
                  <td>{t('字符')}</td>
                </tr>
              </tbody>
            </table>
          </li>
          {selection && (
            <>
              <li className="divider" />
              <li>
                <span className="footer-word-count-info-line">{t('选中部分')}</span>
              </li>
              <li>
                <table>
                  <tbody>
                    <tr>
                      <td>{selection.words}</td>
                      <td>{t('词')}</td>
                    </tr>
                    <tr>
                      <td>{selection.chars}</td>
                      <td>{t('字符')}</td>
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
