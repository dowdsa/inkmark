import { useEffect, useRef } from 'react'
import type { SearchOpts } from './search.ts'
import { isImeComposing } from './ime.ts'
import { useI18n } from './i18n'

/**
 * 查找/替换面板（id/class 照抄 Typora 的 #md-searchpanel 与 window.html 的结构）。
 * 样式全是我们自己写的：外壳底子（.form-control）在 src/styles/chrome.css，
 * 面板定位/开关/选项按钮在 App.css 的「查找/替换面板」一段。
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
  const { t } = useI18n()
  const inputRef = useRef<HTMLInputElement>(null)
  // 面板卸载（Esc 关闭）后把焦点还给打开前的元素，否则编辑器不再接收键入
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    return () => {
      if (prev?.isConnected) prev.focus()
    }
  }, [])
  // 每次打开/切换模式都把焦点给输入框，并选中已有内容（同 Typora）
  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [replaceMode])

  const toggle = (k: 'caseSensitive' | 'wholeWord' | 'regex') => () => {
    switch (k) {
      case 'caseSensitive':
        onOpts({ caseSensitive: !opts.caseSensitive })
        return
      case 'wholeWord':
        onOpts({ wholeWord: !opts.wholeWord })
        return
      case 'regex':
        onOpts({ regex: !opts.regex })
        return
    }
  }

  return (
    <div
      id="md-searchpanel"
      className={`form-inline${replaceMode ? ' searchpanel-replace-mode' : ''}`}
    >
      <div id="searchpanel-search-group">
        <div className="search-panel-labels">
          <div className="ty-search-panel-row">
            <span className="input-group-addon search-type-selection btn" id="md-search-type-label">
              <label htmlFor="search-panel-input">
                <span>{t('查找')}</span>
              </label>
            </span>
          </div>
          <div className="ty-search-panel-row ty-replace-panel-row">
            <span className="input-group-addon search-type-selection btn" id="md-replace-type-label">
              <label htmlFor="search-panel-replace-input">
                <span>{t('替换')}</span>
              </label>
            </span>
          </div>
        </div>
        <div className="search-panel-fields">
          <div className="ty-search-panel-row">
            <input
              ref={inputRef}
              id="search-panel-input"
              className="form-control"
              placeholder={t('查找内容')}
              spellCheck={false}
              value={opts.query}
              onChange={(e) => onOpts({ query: e.target.value })}
              onKeyDown={(e) => {
                if (isImeComposing(e)) return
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
            <span id="searchpanel-match-count" className="search-panel-count" aria-live="polite" aria-atomic="true">
              {count ? `${index + 1}/${count}` : '0/0'}
            </span>
            <span className="search-panel-btn-group search-panel-options">
              <button
                type="button"
                id="searchpanel-case-option-btn"
                className={`searchpanel-search-option-btn${opts.caseSensitive ? ' select' : ''}`}
                title={t('区分大小写')}
                aria-pressed={opts.caseSensitive}
                onClick={toggle('caseSensitive')}
              >
                Aa
              </button>
              <button
                type="button"
                id="searchpanel-whole-word-option-btn"
                className={`searchpanel-search-option-btn${opts.wholeWord ? ' select' : ''}`}
                title={t('全字匹配')}
                aria-pressed={opts.wholeWord}
                onClick={toggle('wholeWord')}
              >
                {t('全字')}
              </button>
              <button
                type="button"
                id="searchpanel-regexp-option-btn"
                className={`searchpanel-search-option-btn${opts.regex ? ' select' : ''}`}
                title={t('正则表达式')}
                aria-pressed={opts.regex}
                onClick={toggle('regex')}
              >
                .*
              </button>
            </span>
            <span className="search-panel-btn-group search-panel-nav">
              <button type="button" className="searchpanel-search-option-btn" title={t('上一个（Shift+Enter）')} aria-label={t('上一个（Shift+Enter）')} onClick={onPrev}>
                ↑
              </button>
              <button type="button" className="searchpanel-search-option-btn" title={t('下一个（Enter）')} aria-label={t('下一个（Enter）')} onClick={onNext}>
                ↓
              </button>
              <button
                type="button"
                className="searchpanel-search-option-btn"
                id="md-searchpanel-close-btn"
                title={t('关闭（Esc）')}
                aria-label={t('关闭（Esc）')}
                onClick={onClose}
              >
                ✕
              </button>
            </span>
          </div>
          <div className="ty-search-panel-row ty-replace-panel-row">
            <input
              id="search-panel-replace-input"
              className="form-control"
              placeholder={t('替换为')}
              spellCheck={false}
              value={replacement}
              onChange={(e) => onReplacement(e.target.value)}
              onKeyDown={(e) => {
                if (isImeComposing(e)) return
                if (e.key === 'Enter') {
                  e.preventDefault()
                  onReplace()
                } else if (e.key === 'Escape') {
                  e.preventDefault()
                  onClose()
                }
              }}
            />
            <button type="button" className="searchpanel-search-option-btn" id="search-panel-replace-btn" onClick={onReplace}>
              {t('替换')}
            </button>
            <button
              type="button"
              className="searchpanel-search-option-btn"
              id="search-panel-replaceall-btn"
              onClick={onReplaceAll}
            >
              {t('全部替换')}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
