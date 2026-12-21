import { useEffect, useState } from 'react'
import type { SubmitEvent } from 'react'

const TOKEN_KEY = 'inkmark-admin-token'
const USER_KEY = 'inkmark-admin-user'
const THEME_KEY = 'inkmark-site-theme'
const PAGE_SIZE = 20

type Theme = 'light' | 'dark'
type Status = 'new' | 'triaged' | 'resolved' | 'closed'
type Kind = 'bug' | 'suggestion' | 'other'

interface FeedbackItem {
  id: number
  kind: Kind | string
  title: string
  content: string
  contact: string
  appVersion: string
  platform: string
  pageUrl: string
  status: Status | string
  createdAt: string
  updatedAt: string
}

interface FeedbackList {
  items: FeedbackItem[]
  total: number
  limit: number
  offset: number
}

interface LoginResponse {
  ok: boolean
  token: string
  username: string
  expiresAt: string
}

const STATUS_LABELS: Record<Status, string> = {
  new: '待处理',
  triaged: '处理中',
  resolved: '已解决',
  closed: '已关闭',
}

const STATUS_ORDER: Status[] = ['new', 'triaged', 'resolved', 'closed']

const KIND_LABELS: Record<Kind, string> = {
  bug: 'Bug 反馈',
  suggestion: '整改建议',
  other: '其他',
}

const FILTERS: { value: '' | Status; label: string }[] = [
  { value: '', label: '全部' },
  { value: 'new', label: '待处理' },
  { value: 'triaged', label: '处理中' },
  { value: 'resolved', label: '已解决' },
  { value: 'closed', label: '已关闭' },
]

class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function apiRequest<T>(token: string, path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers ?? {}),
    },
  })
  let data: unknown = null
  try {
    data = await response.json()
  } catch {
    /* 非 JSON 响应按状态码报错 */
  }
  if (!response.ok) {
    const message =
      data && typeof data === 'object' && 'error' in data && typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : response.status === 401
          ? '未授权，Token 不正确'
          : `请求失败（${response.status}）`
    throw new ApiError(response.status, message)
  }
  return data as T
}

function readSession(key: string): string {
  try {
    return sessionStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}

function readTheme(): Theme {
  try {
    return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

function formatTime(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('zh-CN', { hour12: false })
}

function ThemeIcon() {
  return (
    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <circle cx="12" cy="12" r="8" />
      <path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" stroke="none" />
    </svg>
  )
}

export default function App() {
  const [theme, setTheme] = useState<Theme>(readTheme)
  const [token, setToken] = useState(() => readSession(TOKEN_KEY))
  const [username, setUsername] = useState(() => readSession(USER_KEY))
  const [usernameInput, setUsernameInput] = useState('')
  const [passwordInput, setPasswordInput] = useState('')
  const [loggingIn, setLoggingIn] = useState(false)
  const [loginError, setLoginError] = useState('')
  const [notice, setNotice] = useState('')

  const [items, setItems] = useState<FeedbackItem[]>([])
  const [total, setTotal] = useState(0)
  const [status, setStatus] = useState<'' | Status>('')
  const [offset, setOffset] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [updatingId, setUpdatingId] = useState<number | null>(null)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  useEffect(() => {
    if (!token) return
    let cancelled = false
    setLoading(true)
    setError('')
    const query = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) })
    if (status) query.set('status', status)
    apiRequest<FeedbackList>(token, `/api/admin/feedbacks?${query.toString()}`)
      .then((data) => {
        if (cancelled) return
        setItems(data.items)
        setTotal(data.total)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        if (err instanceof ApiError && err.status === 401) {
          clearSession('登录已过期，请重新登录')
          return
        }
        setError(err instanceof Error ? err.message : '加载失败，请稍后重试')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
    // clearSession 只操作本地状态，不需要作为依赖
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, status, offset, reloadKey])

  const toggleTheme = () => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark'
    try {
      localStorage.setItem(THEME_KEY, next)
    } catch {
      /* 隐私模式只切当前页面 */
    }
    setTheme(next)
  }

  const clearSession = (message = '') => {
    try {
      sessionStorage.removeItem(TOKEN_KEY)
      sessionStorage.removeItem(USER_KEY)
    } catch {
      /* ignore */
    }
    setToken('')
    setUsername('')
    setUsernameInput('')
    setPasswordInput('')
    setItems([])
    setTotal(0)
    setStatus('')
    setOffset(0)
    setError('')
    setNotice(message)
  }

  const handleLogout = async () => {
    if (token) {
      try {
        await apiRequest(token, '/api/admin/logout', { method: 'POST' })
      } catch {
        /* 本地会话清理优先 */
      }
    }
    clearSession()
  }

  const handleLogin = async (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault()
    const account = usernameInput.trim()
    if (!account || !passwordInput) {
      setLoginError('请输入用户名和密码')
      return
    }
    setLoggingIn(true)
    setLoginError('')
    setNotice('')
    try {
      const data = await apiRequest<LoginResponse>('', '/api/admin/login', {
        method: 'POST',
        body: JSON.stringify({ username: account, password: passwordInput }),
      })
      try {
        sessionStorage.setItem(TOKEN_KEY, data.token)
        sessionStorage.setItem(USER_KEY, data.username)
      } catch {
        /* 隐私模式无法持久化，本次会话仍可用 */
      }
      setToken(data.token)
      setUsername(data.username)
      setUsernameInput('')
      setPasswordInput('')
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 401) {
        setLoginError('用户名或密码不正确')
      } else {
        setLoginError(err instanceof Error ? err.message : '登录失败，请稍后重试')
      }
    } finally {
      setLoggingIn(false)
    }
  }

  const updateStatus = async (id: number, next: Status) => {
    if (!token || updatingId !== null) return
    setUpdatingId(id)
    setError('')
    try {
      await apiRequest(token, `/api/admin/feedbacks/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: next }),
      })
      setReloadKey((value) => value + 1)
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 401) {
        clearSession('登录已过期，请重新登录')
        return
      }
      setError(err instanceof Error ? err.message : '更新失败，请稍后重试')
    } finally {
      setUpdatingId(null)
    }
  }

  const page = Math.floor(offset / PAGE_SIZE) + 1
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  return (
    <>
      <header className="bar">
        <div className="wrap bar-inner">
          <a className="brand" href="/admin/">
            inkmark
            <span className="version-chip">管理后台</span>
          </a>
          <nav>
            {token && (
              <>
                {username && <span className="admin-user">{username}</span>}
                <button type="button" className="admin-top-btn" onClick={() => void handleLogout()}>
                  退出登录
                </button>
              </>
            )}
            <button className="icon-btn" id="theme-btn" title="切换黑白主题" aria-label="切换黑白主题" onClick={toggleTheme}>
              <ThemeIcon />
            </button>
          </nav>
        </div>
      </header>

      <main className="page-body admin-shell">
        {!token ? (
          <div className="wrap admin-login-wrap">
            <div className="admin-login-card">
              <span className="admin-eyebrow">ADMIN CONSOLE</span>
              <h1>管理后台</h1>
              <p className="admin-login-sub">使用管理后台账号密码登录，查看并处理官网反馈。</p>
              <form className="admin-login-form" onSubmit={handleLogin}>
                <div className="admin-field">
                  <label htmlFor="admin-username">用户名</label>
                  <input
                    id="admin-username"
                    type="text"
                    value={usernameInput}
                    onChange={(event) => setUsernameInput(event.target.value)}
                    autoComplete="username"
                    autoFocus
                    placeholder="用户名"
                  />
                </div>
                <div className="admin-field">
                  <label htmlFor="admin-password">密码</label>
                  <input
                    id="admin-password"
                    type="password"
                    value={passwordInput}
                    onChange={(event) => setPasswordInput(event.target.value)}
                    autoComplete="current-password"
                    placeholder="密码"
                  />
                </div>
                {(loginError || notice) && (
                  <p className="admin-error" role="alert">
                    {loginError || notice}
                  </p>
                )}
                <button type="submit" className="btn btn-primary admin-submit" disabled={loggingIn}>
                  {loggingIn ? '登录中…' : '登录'}
                </button>
              </form>
              <p className="admin-login-note">
                账号由后端 ADMIN_USERNAME / ADMIN_PASSWORD 初始化；登录会话仅保存在当前浏览器标签页（sessionStorage），关闭标签页后需重新登录。
              </p>
            </div>
          </div>
        ) : (
          <div className="wrap">
            <div className="admin-head">
              <div>
                <h1>问题反馈</h1>
                <p>
                  {loading && items.length === 0 ? '加载中…' : `共 ${total} 条${status ? ` · ${STATUS_LABELS[status]}` : ''}`}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-ghost admin-refresh"
                onClick={() => setReloadKey((value) => value + 1)}
                disabled={loading}
              >
                {loading ? '刷新中…' : '刷新'}
              </button>
            </div>

            <div className="admin-tabs" role="tablist" aria-label="按状态筛选">
              {FILTERS.map((filter) => (
                <button
                  key={filter.value || 'all'}
                  type="button"
                  role="tab"
                  aria-selected={status === filter.value}
                  className={`admin-tab${status === filter.value ? ' active' : ''}`}
                  onClick={() => {
                    setStatus(filter.value)
                    setOffset(0)
                  }}
                >
                  {filter.label}
                </button>
              ))}
            </div>

            {error && (
              <p className="admin-error" role="alert">
                {error}
              </p>
            )}

            {loading && items.length === 0 ? (
              <div className="admin-empty">加载中…</div>
            ) : items.length === 0 ? (
              <div className="admin-empty">暂无反馈</div>
            ) : (
              <div className="admin-list">
                {items.map((item) => (
                  <article className="admin-card" key={item.id}>
                    <div className="admin-card-head">
                      <div className="admin-card-tags">
                        <span className="admin-badge">{KIND_LABELS[item.kind as Kind] ?? item.kind}</span>
                        <span className={`admin-badge status-${item.status}`}>
                          {STATUS_LABELS[item.status as Status] ?? item.status}
                        </span>
                        <span className="admin-id">#{item.id}</span>
                      </div>
                      <time className="admin-time" dateTime={item.createdAt}>
                        {formatTime(item.createdAt)}
                      </time>
                    </div>
                    <h2>{item.title}</h2>
                    <p className="admin-content">{item.content}</p>
                    <dl className="admin-meta">
                      {item.appVersion && (
                        <div>
                          <dt>应用版本</dt>
                          <dd>{item.appVersion}</dd>
                        </div>
                      )}
                      {item.platform && (
                        <div>
                          <dt>使用平台</dt>
                          <dd>{item.platform}</dd>
                        </div>
                      )}
                      {item.contact && (
                        <div>
                          <dt>联系方式</dt>
                          <dd>{item.contact}</dd>
                        </div>
                      )}
                      {item.pageUrl && (
                        <div>
                          <dt>来源页面</dt>
                          <dd>{item.pageUrl}</dd>
                        </div>
                      )}
                    </dl>
                    <div className="admin-card-foot">
                      <div className="admin-status-actions" aria-label="修改处理状态">
                        {STATUS_ORDER.map((next) => (
                          <button
                            key={next}
                            type="button"
                            className={`admin-status-btn${item.status === next ? ' active' : ''}`}
                            disabled={item.status === next || updatingId === item.id}
                            aria-pressed={item.status === next}
                            onClick={() => void updateStatus(item.id, next)}
                          >
                            {STATUS_LABELS[next]}
                          </button>
                        ))}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}

            {total > PAGE_SIZE && (
              <div className="admin-pager">
                <button
                  type="button"
                  className="admin-page-btn"
                  disabled={offset === 0 || loading}
                  onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
                >
                  上一页
                </button>
                <span>
                  第 {page} / {totalPages} 页
                </span>
                <button
                  type="button"
                  className="admin-page-btn"
                  disabled={offset + PAGE_SIZE >= total || loading}
                  onClick={() => setOffset(offset + PAGE_SIZE)}
                >
                  下一页
                </button>
              </div>
            )}
          </div>
        )}
      </main>
    </>
  )
}
