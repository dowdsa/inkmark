import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, SubmitEvent } from 'react'
import { FEEDBACK_API, RELEASE } from './config'

type SelectOption = { value: string; label: string }

const KIND_OPTIONS: SelectOption[] = [
  { value: 'bug', label: 'Bug 反馈' },
  { value: 'suggestion', label: '整改建议' },
  { value: 'other', label: '其他' },
]

const PLATFORM_OPTIONS: SelectOption[] = [
  { value: '', label: '未选择' },
  { value: 'windows', label: 'Windows' },
  { value: 'macos', label: 'macOS' },
  { value: 'linux', label: 'Linux' },
  { value: 'other', label: '其他' },
]

function FeedbackSelect({
  id,
  value,
  options,
  onChange,
}: {
  id: string
  value: string
  options: SelectOption[]
  onChange: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  )
  const selected = options[selectedIndex] ?? options[0]

  useEffect(() => {
    if (!open) return
    const onDocMouseDown = (event: globalThis.MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDocMouseDown)
    return () => document.removeEventListener('mousedown', onDocMouseDown)
  }, [open])

  const openMenu = () => {
    setActiveIndex(selectedIndex)
    setOpen(true)
  }

  const choose = (index: number) => {
    const option = options[index]
    if (option) onChange(option.value)
    setOpen(false)
    triggerRef.current?.focus()
  }

  const onKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) {
        openMenu()
        return
      }
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActiveIndex((index) => (index + step + options.length) % options.length)
      return
    }
    if (event.key === 'Enter' || event.key === ' ') {
      if (open) {
        event.preventDefault()
        choose(activeIndex)
      }
      return
    }
    if (event.key === 'Escape' && open) {
      event.preventDefault()
      setOpen(false)
    }
    if (event.key === 'Tab') setOpen(false)
  }

  return (
    <div className={`feedback-select${open ? ' open' : ''}`} ref={rootRef}>
      <button
        type="button"
        id={id}
        ref={triggerRef}
        className="feedback-select-trigger"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-menu`}
        aria-activedescendant={open ? `${id}-option-${activeIndex}` : undefined}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={onKeyDown}
      >
        <span>{selected?.label}</span>
        <svg className="feedback-select-icon" viewBox="0 0 24 24" aria-hidden="true">
          <path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <ul className="feedback-select-menu" id={`${id}-menu`} role="listbox">
          {options.map((option, index) => (
            <li
              key={option.value}
              id={`${id}-option-${index}`}
              role="option"
              aria-selected={option.value === value}
              className={`feedback-select-option${index === activeIndex ? ' is-active' : ''}`}
              onMouseEnter={() => setActiveIndex(index)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(index)}
            >
              <span>{option.label}</span>
              {option.value === value && (
                <span className="feedback-select-check" aria-hidden="true">
                  ✓
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export default function FeedbackPage() {
  const [kind, setKind] = useState('bug')
  const [title, setTitle] = useState('')
  const [content, setContent] = useState('')
  const [contact, setContact] = useState('')
  const [appVersion, setAppVersion] = useState(RELEASE.version)
  const [platform, setPlatform] = useState('')
  const [website, setWebsite] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [success, setSuccess] = useState(false)
  const [error, setError] = useState('')
  const titleRef = useRef<HTMLInputElement>(null)
  const submittingRef = useRef(false)
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => titleRef.current?.focus())
    return () => {
      window.cancelAnimationFrame(raf)
      abortRef.current?.abort()
    }
  }, [])

  const resetForm = () => {
    setKind('bug')
    setTitle('')
    setContent('')
    setContact('')
    setAppVersion(RELEASE.version)
    setPlatform('')
    setWebsite('')
    setError('')
    window.requestAnimationFrame(() => titleRef.current?.focus())
  }

  const handleSubmit = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submittingRef.current) return
    const trimmedTitle = title.trim()
    const trimmedContent = content.trim()
    if (trimmedTitle.length < 2) {
      setError('标题至少需要 2 个字符')
      return
    }
    if (trimmedContent.length < 5) {
      setError('详细描述至少需要 5 个字符')
      return
    }
    setError('')
    submittingRef.current = true
    setSubmitting(true)
    const controller = new AbortController()
    abortRef.current = controller
    let timedOut = false
    const timeoutId = window.setTimeout(() => {
      timedOut = true
      controller.abort()
    }, 15_000)
    try {
      const response = await fetch(FEEDBACK_API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          kind,
          title: trimmedTitle,
          content: trimmedContent,
          contact: contact.trim(),
          appVersion: appVersion.trim(),
          platform,
          pageUrl: window.location.origin + window.location.pathname,
          website,
        }),
      })
      let data: unknown = null
      try {
        data = await response.json()
      } catch {
        /* 非 JSON 响应按通用错误处理 */
      }
      if (timedOut) {
        setError('提交超时，请检查网络后重试')
        return
      }
      if (!response.ok) {
        const message =
          data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
            ? data.error
            : '提交失败，请稍后再试'
        setError(message)
        return
      }
      setSuccess(true)
    } catch {
      if (timedOut) setError('提交超时，请检查网络后重试')
      else if (!controller.signal.aborted) setError('网络异常，请检查连接后重试')
    } finally {
      window.clearTimeout(timeoutId)
      if (abortRef.current === controller) abortRef.current = null
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  return (
    <section className="feedback-page" id="feedback">
      <div className="wrap">
        <div className="feedback-page-head">
          <h1>问题反馈</h1>
          <p>发现 Bug 或想提整改建议，直接写在这里。我们会认真看。</p>
        </div>
        <div className="feedback-card">
          {success ? (
            <div className="feedback-success" role="status">
              <span className="feedback-success-mark" aria-hidden="true">
                ✓
              </span>
              <h2>已收到反馈</h2>
              <p>感谢你的反馈，我们会尽快查看。</p>
              <div className="feedback-actions">
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    setSuccess(false)
                    resetForm()
                  }}
                >
                  再提一条
                </button>
                <a className="btn btn-primary" href="./">
                  返回首页
                </a>
              </div>
            </div>
          ) : (
            <form className="feedback-form" onSubmit={handleSubmit}>
              <div className="feedback-field">
                <label htmlFor="fb-kind">反馈类型</label>
                <FeedbackSelect id="fb-kind" value={kind} options={KIND_OPTIONS} onChange={setKind} />
              </div>
              <div className="feedback-field">
                <label htmlFor="fb-title">
                  标题 <span>必填</span>
                </label>
                <input
                  id="fb-title"
                  ref={titleRef}
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  required
                  minLength={2}
                  maxLength={120}
                  autoComplete="off"
                  placeholder="一句话概括问题或建议"
                />
              </div>
              <div className="feedback-field">
                <label htmlFor="fb-content">
                  详细描述 <span>必填</span>
                </label>
                <textarea
                  id="fb-content"
                  value={content}
                  onChange={(event) => setContent(event.target.value)}
                  required
                  minLength={5}
                  maxLength={5000}
                  rows={7}
                  placeholder="复现步骤、期望结果，或你想整改的地方…"
                />
              </div>
              <div className="feedback-row">
                <div className="feedback-field">
                  <label htmlFor="fb-version">应用版本</label>
                  <input
                    id="fb-version"
                    value={appVersion}
                    onChange={(event) => setAppVersion(event.target.value)}
                    maxLength={32}
                    autoComplete="off"
                    placeholder={RELEASE.version}
                  />
                </div>
                <div className="feedback-field">
                  <label htmlFor="fb-platform">使用平台</label>
                  <FeedbackSelect id="fb-platform" value={platform} options={PLATFORM_OPTIONS} onChange={setPlatform} />
                </div>
              </div>
              <div className="feedback-field">
                <label htmlFor="fb-contact">
                  联系方式 <span>选填</span>
                </label>
                <input
                  id="fb-contact"
                  value={contact}
                  onChange={(event) => setContact(event.target.value)}
                  maxLength={200}
                  autoComplete="email"
                  placeholder="邮箱 / QQ / 微信，方便回复你"
                />
              </div>
              <div className="feedback-hp" aria-hidden="true">
                <label htmlFor="fb-website">网站</label>
                <input
                  id="fb-website"
                  tabIndex={-1}
                  autoComplete="off"
                  value={website}
                  onChange={(event) => setWebsite(event.target.value)}
                />
              </div>
              {error && (
                <p className="feedback-error" role="alert">
                  {error}
                </p>
              )}
              <p className="feedback-note">仅在你主动提交时发送；内容会保存到反馈数据库，不会自动收集其他信息。</p>
              <div className="feedback-actions">
                <a className="btn btn-ghost" href="./">
                  返回首页
                </a>
                <button type="submit" className="btn btn-primary" disabled={submitting}>
                  {submitting ? '提交中…' : '提交反馈'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </section>
  )
}
