import { useEffect, useRef } from 'react'
import type { SearchOpts } from './search'

/**
 * 查找/替换面板（Typora 的 #md-searchpanel）。结构和 id/class 尽量照抄 window.html，
 * 这样 window.css 里 `#md-searchpanel`、`.ty-search-panel-row`、`.searchpanel-replace-mode`
 * 以及根上的 `.on-search-panel-open content{top:48px}` 都能直接用。
 * 选项按钮（Aa / 全字 / .*）的样式是我们自己补的（Typora 那几条被它的侧栏变体覆盖了）。
 */
export interface SearchPanelProps {
  replaceMode: boolean
  opts: SearchOpts
  replacement: string
  /** 匹配总数；0 表示没匹配 */
  count: number
  /** 当前是第几个（从 0 起） */
  index: number
  onOpts: (patch: Partial<SearchOpts>) => void
  onReplacement: (v: string) => void
  onNext: () => void
  onPrev: () => void
  onReplace: () => void
  onReplaceAll: () => void
  onClose: () => void
}

export function SearchPanel({
  replaceMode,
  opts,
  replacement,
  count,
  index,
  onOpts,
  onReplacement,
  onNext,
  onPrev,
  onReplace,
  onReplaceAll,
  onClose,
}: SearchPanelProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  // 每次打开/切换模式都把焦点给输入框，并选中已有内容（同 Typora）
  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [replaceMode])

  const toggle = (k: 'caseSensitive' | 'wholeWord' | 'regex') => () =>
    onOpts({ [k]: !opts[k] } as Partial<SearchOpts>)

  return (
    <div
      id="md-searchpanel"
      className={`form-inline${replaceMode ? ' searchpanel-replace-mode' : ''}`}
    >
      <div id="searchpanel-search-group" style={{ display: 'flex', flexWrap: 'nowrap' }}>
        <div style={{ textAlign: 'right' }}>
          <div className="ty-search-panel-row">
            <span className="input-group-addon search-type-selection btn" id="md-search-type-label">
              <label>
                <span>查找</span>&nbsp;
              </label>
            </span>
          </div>
          <div className="ty-search-panel-row ty-replace-panel-row">
            <span className="input-group-addon search-type-selection btn" id="md-replace-type-label">
              <label>
                <span>替换</span>&nbsp;
              </label>
            </span>
          </div>
        </div>
        <div style={{ flex: 1 }}>
          <div className="ty-search-panel-row">
            <input
              ref={inputRef}
              id="search-panel-input"
              className="form-control"
              placeholder="查找内容"
              spellCheck={false}
              value={opts.query}
              onChange={(e) => onOpts({ query: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  if (e.shiftKey) onPrev()
                  else onNext()
                } else if (e.key === 'Escape') {
                  e.preventDefault()
                  onClose()
                }
              }}
            />
            <span id="searchpanel-match-count" className="search-panel-count">
              {count ? `${index + 1}/${count}` : '0/0'}
            </span>
            <span
              id="searchpanel-case-option-btn"
              className={`searchpanel-search-option-btn${opts.caseSensitive ? ' select' : ''}`}
              title="区分大小写"
              onClick={toggle('caseSensitive')}
            >
              Aa
            </span>
            <span
              id="searchpanel-whole-word-option-btn"
              className={`searchpanel-search-option-btn${opts.wholeWord ? ' select' : ''}`}
              title="全字匹配"
              onClick={toggle('wholeWord')}
            >
              全字
            </span>
            <span
              id="searchpanel-regexp-option-btn"
              className={`searchpanel-search-option-btn${opts.regex ? ' select' : ''}`}
              title="正则表达式"
              onClick={toggle('regex')}
            >
              .*
            </span>
            <span className="searchpanel-search-option-btn" title="上一个（Shift+Enter）" onClick={onPrev}>
              ↑
            </span>
            <span className="searchpanel-search-option-btn" title="下一个（Enter）" onClick={onNext}>
              ↓
            </span>
            <span
              className="searchpanel-search-option-btn"
              id="md-searchpanel-close-btn"
              title="关闭（Esc）"
              onClick={onClose}
            >
              ✕
            </span>
          </div>
          <div className="ty-search-panel-row ty-replace-panel-row">
            <input
              id="search-panel-replace-input"
              className="form-control"
              placeholder="替换为"
              spellCheck={false}
              value={replacement}
              onChange={(e) => onReplacement(e.target.value)}
            />
            <span className="searchpanel-search-option-btn" id="search-panel-replace-btn" onClick={onReplace}>
              替换
            </span>
            <span
              className="searchpanel-search-option-btn"
              id="search-panel-replaceall-btn"
              onClick={onReplaceAll}
            >
              全部替换
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
