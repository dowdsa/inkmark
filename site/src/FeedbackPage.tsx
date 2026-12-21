import { useEffect, useRef, useState } from 'react'
import type { SubmitEvent } from 'react'
import { FEEDBACK_API, RELEASE } from './config'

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

  useEffect(() => {
    const raf = window.requestAnimationFrame(() => titleRef.current?.focus())
    return () => window.cancelAnimationFrame(raf)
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
    if (submitting) return
    setError('')
    setSubmitting(true)
    try {
      const response = await fetch(FEEDBACK_API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind,
          title: title.trim(),
          content: content.trim(),
          contact: contact.trim(),
          appVersion: appVersion.trim(),
          platform,
          pageUrl: window.location.href,
          website,
        }),
      })
      let data: unknown = null
      try {
        data = await response.json()
      } catch {
        /* 非 JSON 响应按通用错误处理 */
      }
      if (!response.ok) {
        const message =
          data && typeof data === 'object' && 'error' in data && typeof (data as { error?: unknown }).error === 'string'
            ? (data as { error: string }).error
            : '提交失败，请稍后再试'
        setError(message)
        return
      }
      setSuccess(true)
    } catch {
      setError('网络异常，请检查连接后重试')
    } finally {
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
                <div className="feedback-select">
                  <select id="fb-kind" value={kind} onChange={(event) => setKind(event.target.value)}>
                    <option value="bug">Bug 反馈</option>
                    <option value="suggestion">整改建议</option>
                    <option value="other">其他</option>
                  </select>
                  <svg className="feedback-select-icon" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </div>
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
                  <div className="feedback-select">
                    <select id="fb-platform" value={platform} onChange={(event) => setPlatform(event.target.value)}>
                      <option value="">未选择</option>
                      <option value="windows">Windows</option>
                      <option value="macos">macOS</option>
                      <option value="linux">Linux</option>
                      <option value="other">其他</option>
                    </select>
                    <svg className="feedback-select-icon" viewBox="0 0 24 24" aria-hidden="true">
                      <path d="m6 9 6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </div>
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
