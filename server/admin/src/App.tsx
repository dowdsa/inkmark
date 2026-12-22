import { useEffect, useRef, useState } from 'react'
import type { ReactNode, SubmitEvent } from 'react'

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

interface DayStat {
  date: string
  count: number
}

interface PlatformStat {
  platform: string
  count: number
}

interface PlatformSeries {
  platform: string
  days: DayStat[]
}

interface AnalyticsStats {
  pageviews: { total: number; today: number; days: DayStat[] }
  downloads: { total: number; today: number; days: DayStat[]; platforms: PlatformStat[]; series?: PlatformSeries[] }
}

const PLATFORM_LABELS: Record<string, string> = {
  windows: 'Windows',
  macos: 'macOS',
  linux: 'Linux',
}

function platformColorClass(platform: string): string {
  if (platform === 'windows' || platform === 'macos' || platform === 'linux') {
    return `platform-${platform}`
  }
  return 'platform-other'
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

/** 数字滚动：首次从 0 起，之后从旧值过渡到新值；减少动态时直接给终值 */
function useCountUp(target: number, duration = 900): number {
  const [value, setValue] = useState(0)
  const shown = useRef(0)
  useEffect(() => {
    const from = shown.current
    if (from === target) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      shown.current = target
      setValue(target)
      return
    }
    let frame = 0
    const start = performance.now()
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration)
      const next = Math.round(from + (target - from) * (1 - (1 - progress) ** 3))
      shown.current = next
      setValue(next)
      if (progress < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [target, duration])
  return value
}

type AdminIconName = 'home' | 'feedback' | 'logout' | 'refresh' | 'download' | 'eye' | 'inbox'

const ADMIN_ICONS: Record<AdminIconName, ReactNode> = {
  home: (
    <>
      <path d="m3 11 9-8 9 8" />
      <path d="M5 10v10h14V10M9 20v-6h6v6" />
    </>
  ),
  feedback: (
    <>
      <path d="M20 15a3 3 0 0 1-3 3H8l-5 3V6a3 3 0 0 1 3-3h11a3 3 0 0 1 3 3z" />
      <path d="M8 8h8M8 12h5" />
    </>
  ),
  logout: (
    <>
      <path d="M10 5H5v14h5M14 8l4 4-4 4M8 12h10" />
    </>
  ),
  refresh: (
    <>
      <path d="M20 6v5h-5" />
      <path d="M18.5 15a7 7 0 1 1-.8-7.8L20 10" />
    </>
  ),
  download: (
    <>
      <path d="M12 4v11M7.5 10.5 12 15l4.5-4.5" />
      <path d="M5 19h14" />
    </>
  ),
  eye: (
    <>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="2.6" />
    </>
  ),
  inbox: (
    <>
      <path d="M3 13.5 5.5 5h13L21 13.5V19H3z" />
      <path d="M3 13.5h5l1 2.5h6l1-2.5h5" />
    </>
  ),
}

function AdminIcon({ name }: { name: AdminIconName }) {
  return (
    <svg
      className="admin-icon"
      viewBox="0 0 24 24"
      width="17"
      height="17"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ADMIN_ICONS[name]}
    </svg>
  )
}

function ThemeIcon() {
  return (
    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <circle cx="12" cy="12" r="8" />
      <path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" stroke="none" />
    </svg>
  )
}

interface ChartLine {
  key: string
  label: string
  colorClass: string
  days: DayStat[]
}

function LineChart({ days, series, label }: { days: DayStat[]; series: ChartLine[]; label: string }) {
  const [compact, setCompact] = useState(() => window.matchMedia('(max-width: 680px)').matches)
  useEffect(() => {
    const media = window.matchMedia('(max-width: 680px)')
    const update = () => setCompact(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  const width = compact ? 360 : 700
  const height = compact ? 210 : 200
  const left = compact ? 34 : 46
  const right = compact ? 14 : 18
  const top = 16
  const bottom = compact ? 38 : 42
  const plotW = width - left - right
  const plotH = height - top - bottom
  const max = Math.max(1, ...series.flatMap((item) => item.days.map((day) => day.count)))
  const step = days.length > 1 ? plotW / (days.length - 1) : 0
  const dateIndex = new Map(days.map((day, index) => [day.date, index]))
  const xFor = (index: number) => left + index * step
  const lines = series.map((item) => {
    const points = item.days.map((day) => {
      const index = dateIndex.get(day.date) ?? 0
      return {
        ...day,
        x: xFor(index),
        y: top + plotH - (day.count / max) * plotH,
      }
    })
    const path = points.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ')
    const area = `${path} L${(left + plotW).toFixed(1)},${(top + plotH).toFixed(1)} L${left},${(top + plotH).toFixed(1)} Z`
    return { ...item, points, path, area }
  })
  const ticks = [0, 0.5, 1].map((ratio) => ({
    ratio,
    y: top + plotH - ratio * plotH,
    label: Math.round(max * ratio),
  }))
  return (
    <div className="admin-line-chart-wrap" role="img" aria-label={label}>
      <svg className="admin-line-chart" viewBox={`0 0 ${width} ${height}`}>
        {ticks.map((tick) => (
          <g key={tick.ratio}>
            <line
              className="admin-line-grid"
              x1={left}
              x2={width - right}
              y1={tick.y}
              y2={tick.y}
              strokeDasharray={tick.ratio === 0 ? undefined : '4 4'}
            />
            <text className="admin-line-axis" x={left - 10} y={tick.y + 4} textAnchor="end">
              {tick.label}
            </text>
          </g>
        ))}
        {lines.length === 1 && <path className={`admin-line-area ${lines[0].colorClass}`} d={lines[0].area} />}
        {lines.map((line) => (
          <g key={line.key}>
            <path className={`admin-line-path ${line.colorClass}`} d={line.path} pathLength={1} />
            {line.points.map((point, index) => (
              <circle
                key={point.date}
                className={`admin-line-dot ${line.colorClass}${index === line.points.length - 1 ? ' latest' : ''}`}
                cx={point.x}
                cy={point.y}
                r={index === line.points.length - 1 ? 4.5 : 3}
              >
                <title>{`${line.label} ${point.date}：${point.count}`}</title>
              </circle>
            ))}
          </g>
        ))}
        {days.map((day, index) => (
          <text key={day.date} className="admin-line-label" x={xFor(index)} y={height - 14} textAnchor="middle">
            {day.date.slice(5)}
          </text>
        ))}
      </svg>
    </div>
  )
}

/** 主视觉里的近 7 天走势：无坐标轴的迷你折线，高度由真实数据换算 */
function Sparkline({ days, label }: { days: DayStat[]; label: string }) {
  if (days.length < 2) return null
  const width = 320
  const height = 68
  const max = Math.max(1, ...days.map((day) => day.count))
  const step = width / (days.length - 1)
  const points = days.map((day, index) => ({
    x: index * step,
    y: height - 4 - (day.count / max) * (height - 10),
  }))
  const line = points.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ')
  return (
    <svg className="admin-spark" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label={label}>
      <path className="admin-spark-area" d={`${line} L${width},${height} L0,${height} Z`} />
      <path className="admin-spark-line" d={line} />
    </svg>
  )
}

function LoadingSkeleton({ variant }: { variant: 'stats' | 'feedback' }) {
  const stats = variant === 'stats'
  return (
    <div className={`admin-loading-${variant}`} role="status" aria-label={stats ? '正在加载统计' : '正在加载反馈'}>
      {stats && <div className="admin-skeleton admin-skeleton-hero" />}
      {Array.from({ length: stats ? 3 : 3 }, (_, index) => (
        <div className={`admin-skeleton ${stats ? 'admin-skeleton-stat' : 'admin-skeleton-feedback'}`} key={index}>
          <span className="admin-skeleton-line short" />
          <span className="admin-skeleton-line strong" />
          <span className="admin-skeleton-line" />
        </div>
      ))}
      {stats && (
        <>
          <div className="admin-skeleton admin-skeleton-chart" />
          <div className="admin-skeleton admin-skeleton-chart" />
        </>
      )}
    </div>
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

  const [section, setSection] = useState<'home' | 'feedback'>('home')
  const [stats, setStats] = useState<AnalyticsStats | null>(null)
  const [statsLoading, setStatsLoading] = useState(false)
  const [statsError, setStatsError] = useState('')
  const [statsReloadKey, setStatsReloadKey] = useState(0)
  const [pendingTotal, setPendingTotal] = useState<number | null>(null)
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

  useEffect(() => {
    if (!token || section !== 'home') return
    let cancelled = false
    setStatsLoading(true)
    setStatsError('')
    apiRequest<AnalyticsStats>(token, '/api/admin/stats')
      .then((data) => {
        if (!cancelled) setStats(data)
      })
      .catch((err: unknown) => {
        if (cancelled) return
        if (err instanceof ApiError && err.status === 401) {
          clearSession('登录已过期，请重新登录')
          return
        }
        setStatsError(err instanceof Error ? err.message : '加载统计失败，请稍后重试')
      })
      .finally(() => {
        if (!cancelled) setStatsLoading(false)
      })
    // 待处理反馈是后台要动手的活，单独取一个总数放在概览页
    apiRequest<FeedbackList>(token, '/api/admin/feedbacks?status=new&limit=1')
      .then((data) => {
        if (!cancelled) setPendingTotal(data.total)
      })
      .catch(() => {
        if (!cancelled) setPendingTotal(null)
      })
    return () => {
      cancelled = true
    }
    // clearSession 只操作本地状态，不需要作为依赖
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, section, statsReloadKey])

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
    setSection('home')
    setStats(null)
    setStatsError('')
    setPendingTotal(null)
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
      setSection('home')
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

  const heroDownloads = useCountUp(stats?.downloads.total ?? 0)
  const todayDownloads = useCountUp(stats?.downloads.today ?? 0)
  const todayViews = useCountUp(stats?.pageviews.today ?? 0)
  const weekDownloads = (stats?.downloads.days ?? []).reduce((sum, day) => sum + day.count, 0)
  const platformRows = stats?.downloads.platforms ?? []
  const platformSum = platformRows.reduce((sum, item) => sum + item.count, 0)

  return (
    <div className={`admin-frame${token ? ' logged-in' : ''}`}>
      <header className="bar">
        <div className="wrap bar-inner">
          <a className="brand" href="/admin/">
            inkmark
            <span className="version-chip">管理后台</span>
          </a>
          <nav aria-label="后台导航">
            {token && (
              <>
                <button
                  type="button"
                  className={`admin-top-btn${section === 'home' ? ' active' : ''}`}
                  aria-current={section === 'home' ? 'page' : undefined}
                  onClick={() => setSection('home')}
                >
                  <AdminIcon name="home" />
                  首页
                </button>
                <button
                  type="button"
                  className={`admin-top-btn${section === 'feedback' ? ' active' : ''}`}
                  aria-current={section === 'feedback' ? 'page' : undefined}
                  onClick={() => setSection('feedback')}
                >
                  <AdminIcon name="feedback" />
                  问题反馈
                </button>
                {username && (
                  <div className="admin-user">
                    <span>当前账号</span>
                    <strong title={username}>{username}</strong>
                  </div>
                )}
                <button type="button" className="admin-top-btn admin-logout" aria-label="退出登录" onClick={() => void handleLogout()}>
                  <AdminIcon name="logout" />
                  <span className="admin-logout-label">退出登录</span>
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
              <h1>管理后台</h1>
              <p className="admin-login-sub">使用管理后台账号密码登录，查看并处理官网反馈。</p>
              <form className="admin-login-form" aria-busy={loggingIn} onSubmit={handleLogin}>
                <div className="admin-field">
                  <label htmlFor="admin-username">用户名</label>
                  <input
                    id="admin-username"
                    type="text"
                    value={usernameInput}
                    onChange={(event) => setUsernameInput(event.target.value)}
                    autoComplete="username"
                    autoFocus
                    disabled={loggingIn}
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
                    disabled={loggingIn}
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
        ) : section === 'home' ? (
          <div className="wrap">
            <div className="admin-head">
              <div>
                <h1>概览</h1>
                <p>官网浏览量与安装包下载统计</p>
              </div>
              <button
                type="button"
                className="btn btn-ghost admin-refresh"
                onClick={() => setStatsReloadKey((value) => value + 1)}
                disabled={statsLoading}
              >
                {statsLoading ? '刷新中…' : '刷新'}
                <AdminIcon name="refresh" />
              </button>
            </div>
            {statsError && (
              <p className="admin-error" role="alert">
                {statsError}
              </p>
            )}
            {statsLoading && !stats ? (
              <LoadingSkeleton variant="stats" />
            ) : stats ? (
              <div className="admin-dash">
                <section className="admin-hero admin-reveal">
                  <div className="admin-hero-top">
                    <span className="admin-hero-label">应用总下载量</span>
                    <span className="admin-hero-chip">近 7 天 {weekDownloads.toLocaleString('zh-CN')}</span>
                  </div>
                  <strong className="admin-hero-value">{heroDownloads.toLocaleString('zh-CN')}</strong>
                  <p className="admin-hero-sub">官网下载栏目累计点击次数</p>
                  <Sparkline days={stats.downloads.days} label="近 7 天应用下载量走势" />
                  <ul className="admin-hero-split">
                    {platformRows.length > 0 ? (
                      platformRows.map((item) => (
                        <li key={item.platform}>
                          <span className="name">
                            <span className={`admin-legend-dot ${platformColorClass(item.platform)}`} />
                            {PLATFORM_LABELS[item.platform] ?? item.platform}
                          </span>
                          <span className="track">
                            <i style={{ width: `${platformSum > 0 ? (item.count / platformSum) * 100 : 0}%` }} />
                          </span>
                          <b>{item.count.toLocaleString('zh-CN')}</b>
                        </li>
                      ))
                    ) : (
                      <li className="empty">暂无下载记录</li>
                    )}
                  </ul>
                </section>

                <div className="admin-side">
                  <div className="admin-tile admin-reveal" data-delay="1">
                    <div className="admin-tile-top">
                      <span className="admin-tile-icon">
                        <AdminIcon name="download" />
                      </span>
                    </div>
                    <span className="admin-tile-label">今日下载量</span>
                    <strong>{todayDownloads.toLocaleString('zh-CN')}</strong>
                    <small>按安装包下载点击统计</small>
                  </div>
                  <div className="admin-tile admin-reveal" data-delay="2">
                    <div className="admin-tile-top">
                      <span className="admin-tile-icon">
                        <AdminIcon name="eye" />
                      </span>
                    </div>
                    <span className="admin-tile-label">今日浏览量</span>
                    <strong>{todayViews.toLocaleString('zh-CN')}</strong>
                    <small>累计 {stats.pageviews.total.toLocaleString('zh-CN')} 次</small>
                  </div>
                  <button
                    type="button"
                    className="admin-tile admin-tile-action admin-reveal"
                    data-delay="3"
                    onClick={() => {
                      setStatus('new')
                      setOffset(0)
                      setSection('feedback')
                    }}
                  >
                    <div className="admin-tile-top">
                      <span className="admin-tile-icon">
                        <AdminIcon name="inbox" />
                      </span>
                    </div>
                    <span className="admin-tile-label">待处理反馈</span>
                    <strong>{pendingTotal === null ? '—' : pendingTotal.toLocaleString('zh-CN')}</strong>
                    <small>点击查看并处理</small>
                  </button>
                </div>

                <section className="admin-chart-card admin-reveal" data-delay="1">
                  <div className="admin-chart-head">
                    <h2>应用下载量</h2>
                    <ul className="admin-chart-legend">
                      {(stats.downloads.series ?? []).map((item) => (
                        <li key={item.platform}>
                          <span className={`admin-legend-dot ${platformColorClass(item.platform)}`} />
                          {PLATFORM_LABELS[item.platform] ?? item.platform}
                        </li>
                      ))}
                    </ul>
                  </div>
                  <LineChart
                    days={stats.downloads.days}
                    label="近 7 天分系统应用下载量折线图"
                    series={(stats.downloads.series ?? []).map((item) => ({
                      key: item.platform,
                      label: PLATFORM_LABELS[item.platform] ?? item.platform,
                      colorClass: platformColorClass(item.platform),
                      days: item.days,
                    }))}
                  />
                </section>
                <section className="admin-chart-card admin-reveal" data-delay="2">
                  <div className="admin-chart-head">
                    <h2>官网浏览量</h2>
                    <span>近 7 天</span>
                  </div>
                  <LineChart
                    days={stats.pageviews.days}
                    label="近 7 天官网浏览量折线图"
                    series={[{ key: 'views', label: '官网浏览量', colorClass: 'views', days: stats.pageviews.days }]}
                  />
                </section>
              </div>
            ) : null}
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
                <AdminIcon name="refresh" />
              </button>
            </div>

            <div className="admin-tabs" role="group" aria-label="按状态筛选">
              {FILTERS.map((filter) => (
                <button
                  key={filter.value || 'all'}
                  type="button"
                  aria-pressed={status === filter.value}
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
              <LoadingSkeleton variant="feedback" />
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
                      <span className="admin-status-label">{updatingId === item.id ? '正在保存状态…' : '处理状态'}</span>
                      <div className="admin-status-actions" aria-label="修改处理状态" aria-busy={updatingId === item.id}>
                        {STATUS_ORDER.map((next) => (
                          <button
                            key={next}
                            type="button"
                            className={`admin-status-btn${item.status === next ? ' active' : ''}`}
                            disabled={item.status === next || updatingId !== null}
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
    </div>
  )
}
