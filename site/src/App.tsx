import { useEffect, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import { flushSync } from 'react-dom'
import { ALL_FEATURES, FEATURES } from './data'
import { FAQ_ITEMS } from './faq'
import { PLATFORMS, RELEASE } from './config'
import type { PlatformId } from './config'
import { DATA as PERF_DATA } from './perfData'
import { CHANGELOG } from './changelog'
import FeedbackPage from './FeedbackPage'
import { trackDownload, trackPageview } from './analytics'

const THEME_KEY = 'inkmark-site-theme'
type SiteTheme = 'dark' | 'light'


function useInitialTheme(): SiteTheme {
  if (typeof window === 'undefined') return 'light'
  try {
    return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

function ThemeIcon() {
  return (
    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <circle cx="12" cy="12" r="8" />
      <path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" stroke="none" />
    </svg>
  )
}

function PlatformIcon({ id }: { id: PlatformId }) {
  if (id === 'windows') {
    return (
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
        <rect x="4" y="4" width="7" height="7" rx="1" />
        <rect x="13" y="4" width="7" height="7" rx="1" />
        <rect x="4" y="13" width="7" height="7" rx="1" />
        <rect x="13" y="13" width="7" height="7" rx="1" />
      </svg>
    )
  }
  if (id === 'macos') {
    return (
      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="4" y="4" width="16" height="12" rx="2" />
        <path d="M8 20h8" />
        <path d="M12 16v4" />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="m7 10 3 2-3 2" />
      <path d="M13 14h4" />
    </svg>
  )
}

function InkField({ theme }: { theme: SiteTheme }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const spacing = 36
    let width = 0
    let height = 0
    let raf = 0
    let visible = true
    const dots: { x: number; y: number; phase: number }[] = []
    const pointer = { x: -999, y: -999, active: false }
    const ink = theme === 'dark' ? '244,244,244' : '12,12,12'

    const render = (time: number) => {
      ctx.clearRect(0, 0, width, height)
      for (const dot of dots) {
        const wave = reduced ? 0 : Math.sin(time * 0.00035 + dot.phase) * 3 + Math.cos(time * 0.00024 + dot.y * 0.012) * 1.5
        const x = dot.x
        const y = dot.y + wave
        const dx = x - pointer.x
        const dy = y - pointer.y
        const dist = Math.hypot(dx, dy)
        const near = pointer.active && !reduced ? Math.max(0, 1 - dist / 210) : 0
        ctx.beginPath()
        ctx.arc(x, y, 0.8 + near * 1.8, 0, Math.PI * 2)
        ctx.fillStyle = `rgba(${ink},${0.09 + near * 0.42})`
        ctx.fill()
        if (near > 0.18) {
          ctx.beginPath()
          ctx.moveTo(x, y)
          ctx.lineTo(pointer.x, pointer.y)
          ctx.strokeStyle = `rgba(${ink},${near * 0.09})`
          ctx.lineWidth = 1
          ctx.stroke()
        }
      }
    }

    const tick = (time: number) => {
      render(time)
      raf = requestAnimationFrame(tick)
    }

    const start = () => {
      cancelAnimationFrame(raf)
      if (reduced) render(0)
      else if (visible) raf = requestAnimationFrame(tick)
    }

    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      width = rect.width
      height = rect.height
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      dots.length = 0
      for (let y = spacing / 2; y < height + spacing; y += spacing) {
        for (let x = spacing / 2; x < width + spacing; x += spacing) {
          dots.push({ x, y, phase: x * 0.006 + y * 0.008 })
        }
      }
      if (reduced || !visible) render(0)
      start()
    }

    const onPointerMove = (event: PointerEvent) => {
      if (reduced) return
      const rect = canvas.getBoundingClientRect()
      const x = event.clientX - rect.left
      const y = event.clientY - rect.top
      pointer.active = x >= 0 && y >= 0 && x <= rect.width && y <= rect.height
      if (pointer.active) {
        pointer.x = x
        pointer.y = y
      }
    }

    const io = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting
        if (visible) start()
        else cancelAnimationFrame(raf)
      },
      { threshold: 0 },
    )

    resize()
    io.observe(canvas)
    window.addEventListener('resize', resize)
    window.addEventListener('pointermove', onPointerMove, { passive: true })
    return () => {
      io.disconnect()
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
      window.removeEventListener('pointermove', onPointerMove)
    }
  }, [theme])

  return <canvas ref={ref} className="hero-canvas" role="presentation" />
}

function FeatureCard({ icon, title, text, delay }: { icon: React.ReactNode; title: string; text: string; delay: number }) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onMouseMove = (e: PointerEvent) => {
      const rect = el.getBoundingClientRect()
      el.style.setProperty('--mx', `${e.clientX - rect.left}px`)
      el.style.setProperty('--my', `${e.clientY - rect.top}px`)
    }
    el.addEventListener('pointermove', onMouseMove)
    return () => el.removeEventListener('pointermove', onMouseMove)
  }, [])

  return (
    <div ref={ref} className="feat rv" data-delay={delay}>
      <div className="ico-wrap">
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          {icon}
        </svg>
      </div>
      <h3>{title}</h3>
      <p>{text}</p>
    </div>
  )
}

function Counter({ target, suffix }: { target: number; suffix: string }) {
  const [value, setValue] = useState(0)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setValue(target)
      return
    }
    let raf = 0
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return
        io.disconnect()
        const t0 = performance.now()
        const tick = (now: number) => {
          const p = Math.min((now - t0) / 1100, 1)
          setValue(Math.round(target * (1 - Math.pow(1 - p, 3))))
          if (p < 1) raf = requestAnimationFrame(tick)
        }
        raf = requestAnimationFrame(tick)
      },
      { threshold: 0.5 },
    )
    io.observe(el)
    return () => {
      io.disconnect()
      cancelAnimationFrame(raf)
    }
  }, [target])

  return (
    <div className="perf-num" ref={ref}>
      <span className="count">{value}</span>
      <small>{suffix}</small>
    </div>
  )
}

function PerfCurve() {
  const max = PERF_DATA[0].ms
  const points = PERF_DATA.map((d, i) => ({
    ms: d.ms,
    x: 52 + i * 122,
    y: 220 - (d.ms / max) * 172,
  }))
  const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y.toFixed(1)}`).join(' ')
  const area = `${line} L ${points[points.length - 1].x} 220 L ${points[0].x} 220 Z`

  return (
    <svg viewBox="0 0 470 260" className="perf-curve" role="img" aria-label="每键输入延迟从 3922ms 降到 220ms 的实测曲线">
      <defs>
        <linearGradient id="perf-area" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.16" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      {[48, 105, 162, 220].map((y) => (
        <line key={y} x1="28" y1={y} x2="448" y2={y} className="curve-grid" />
      ))}
      <path d={area} className="curve-area" />
      <path d={line} pathLength={1} className="curve-line" />
      {points.map((p, i) => (
        <g key={p.ms} className="curve-point" style={{ animationDelay: `${0.75 + i * 0.18}s` }}>
          <circle cx={p.x} cy={p.y} r="4.5" className="curve-dot" />
          <circle cx={p.x} cy={p.y} r="10" className="curve-ring" />
          <text x={p.x} y={p.y - 16} textAnchor="middle" className="curve-label">
            {p.ms}
            <tspan className="curve-unit"> ms</tspan>
          </text>
        </g>
      ))}
      <text x="28" y="248" className="curve-caption">每键输入延迟 · 实测 3922 → 220 ms</text>
    </svg>
  )
}

function useScrollEffects() {
  useEffect(() => {
    const reveals = document.querySelectorAll<HTMLElement>('.rv')
    if (!('IntersectionObserver' in window)) {
      for (const el of reveals) el.classList.add('on')
      return
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('on')
            io.unobserve(entry.target)
          }
        }
      },
      { threshold: 0.14 },
    )
    for (const el of reveals) io.observe(el)
    return () => io.disconnect()
  }, [])
}

function ChangelogSection() {
  return (
    <section id="changelog" className="changelog-page">
      <div className="wrap">
        <div className="section-head rv">
          <h2 className="sec-title">更新日志</h2>
          <p className="sec-sub">记录每个版本的新增、改进与修复。</p>
        </div>
        <div className="changelog-list rv">
          {CHANGELOG.map((release) => (
            <article className="changelog-item" key={release.version}>
              <div className="changelog-meta">
                <div className="changelog-version-row">
                  <span className="changelog-version">v{release.version}</span>
                  {release.current ? <span className="changelog-tag">当前版本</span> : null}
                </div>
                <time className="changelog-date">{release.date}</time>
              </div>
              <div className="changelog-body">
                {release.groups.map((group) => (
                  <div className="changelog-group" key={group.label}>
                    <h3>{group.label}</h3>
                    <ul>
                      {group.items.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}

export default function App({ page = 'home' }: { page?: 'home' | 'changelog' | 'feedback' }) {
  const [theme, setTheme] = useState<SiteTheme>(useInitialTheme)
  const [copyText, setCopyText] = useState('复制')
  const copyTimer = useRef<number | undefined>(undefined)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  useEffect(() => {
    trackPageview(window.location.pathname)
    const onClick = (event: globalThis.MouseEvent) => {
      const anchor = event.target instanceof Element ? event.target.closest('a[download]') : null
      if (!anchor) return
      const platform = anchor.getAttribute('data-download-platform')
      const variant = anchor.getAttribute('data-download-variant')
      if (platform && variant) trackDownload(platform, variant)
    }
    document.addEventListener('click', onClick, true)
    return () => document.removeEventListener('click', onClick, true)
  }, [])

  useScrollEffects()

  // 独立页面之间切换时先淡出再跳转，新页面由 CSS 淡入；前进/后退与 bfcache 恢复时清理状态
  useEffect(() => {
    const root = document.documentElement
    root.classList.remove('page-leaving')
    let leaving = false
    const onShow = () => {
      leaving = false
      root.classList.remove('page-leaving')
    }
    const onClick = (event: globalThis.MouseEvent) => {
      if (leaving || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const anchor = event.target instanceof Element ? event.target.closest('a') : null
      if (!anchor || anchor.hasAttribute('download')) return
      const href = anchor.getAttribute('href')
      if (!href || href.startsWith('#')) return
      const url = new URL(anchor.href, window.location.href)
      if (url.origin !== window.location.origin) return
      if (url.pathname === window.location.pathname && url.search === window.location.search) return
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
      event.preventDefault()
      leaving = true
      root.classList.add('page-leaving')
      window.setTimeout(() => {
        // 交给原生链接导航（上面的同源校验已通过），不再手写 location 跳转
        anchor.click()
      }, 260)
    }
    window.addEventListener('pageshow', onShow)
    document.addEventListener('click', onClick)
    return () => {
      window.removeEventListener('pageshow', onShow)
      document.removeEventListener('click', onClick)
    }
  }, [])

  useEffect(() => () => window.clearTimeout(copyTimer.current), [])

  const toggleTheme = (event: MouseEvent<HTMLButtonElement>) => {
    const next: SiteTheme = theme === 'dark' ? 'light' : 'dark'
    const apply = () => {
      try {
        localStorage.setItem(THEME_KEY, next)
      } catch {
        /* 隐私模式下只切当前页面，不写持久化 */
      }
      document.documentElement.dataset.theme = next
      setTheme(next)
    }
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const doc = document as Document & { startViewTransition?: (cb: () => void) => { finished: Promise<void> } }
    if (!reduced && typeof doc.startViewTransition === 'function') {
      const root = document.documentElement
      const rect = event.currentTarget.getBoundingClientRect()
      const x = rect.left + rect.width / 2
      const y = rect.top + rect.height / 2
      const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y)) + 2
      root.style.setProperty('--theme-x', `${x}px`)
      root.style.setProperty('--theme-y', `${y}px`)
      root.style.setProperty('--theme-r', `${radius}px`)
      // 防止 body/控件的颜色过渡被截进新主题快照，导致圆形里颜色发灰
      root.classList.add('theme-transitioning')
      doc.startViewTransition(() => flushSync(apply)).finished.finally(() => root.classList.remove('theme-transitioning'))
    } else {
      apply()
    }
  }

  const copyMd5 = async () => {
    try {
      await navigator.clipboard.writeText(RELEASE.md5)
      setCopyText('已复制')
    } catch {
      setCopyText('复制失败')
    }
    window.clearTimeout(copyTimer.current)
    copyTimer.current = window.setTimeout(() => setCopyText('复制'), 1200)
  }

  const anchor = page === 'home' ? '' : './'

  return (
    <>
      <header className="bar">
        <div className="wrap bar-inner">
          <a className="brand" href={page === 'home' ? '#top' : './'}>
            inkmark
            <span className="version-chip">v{RELEASE.version}</span>
          </a>
          <nav>
            <a href={`${anchor}#features`}>功能</a>
            <a href={`${anchor}#perf`}>性能</a>
            <a href={`${anchor}#download`}>下载</a>
            <a href={`${anchor}#install`}>安装</a>
            <a href="./changelog.html" aria-current={page === 'changelog' ? 'page' : undefined}>
              更新日志
            </a>
            <a href={`${anchor}#faq`}>问答</a>
            <a href="./feedback.html" aria-current={page === 'feedback' ? 'page' : undefined}>
              反馈
            </a>
            <button type="button" className="icon-btn" id="theme-btn" title="切换黑白主题" aria-label="切换黑白主题" onClick={toggleTheme}>
              <ThemeIcon />
            </button>
          </nav>
        </div>
      </header>

      <main className="page-body">
        {page === 'changelog' && <ChangelogSection />}
        {page === 'feedback' && <FeedbackPage />}
        {page === 'home' && (
          <>
      <section className="hero" id="top">
        <div className="hero-glow hero-glow-a" />
        <div className="hero-glow hero-glow-b" />
        <InkField theme={theme} />
        <div className="wrap hero-inner">
          <h1 className="hero-title">
            <span className="line hi" style={{ animationDelay: '0.08s' }}>
              快得离谱的
            </span>
            <span className="line line-soft hi" style={{ animationDelay: '0.2s' }}>
              Markdown 编辑器
            </span>
          </h1>
          <p className="lede hi" style={{ animationDelay: '0.32s' }}>
            对标 Typora。为中文输入、大文档与本地写作优化：746KB 文档打字不卡，安装包约 5MB。
          </p>
          <div className="cta-row hi" style={{ animationDelay: '0.42s' }}>
            <a className="btn btn-primary" id="download-windows" href="#download">
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" x2="12" y1="15" y2="3" />
              </svg>
              下载安装包
            </a>
            <a className="btn btn-ghost" href="#features">
              看看功能
            </a>
          </div>
          <p className="meta hi" style={{ animationDelay: '0.48s' }}>
            <span id="dl-size">{RELEASE.size}</span> · MD5 <code id="dl-md5">{RELEASE.md5}</code>
            <button type="button" id="copy-md5" onClick={() => void copyMd5()}>
              {copyText}
            </button>
          </p>
          <div className="hero-rule hi" style={{ animationDelay: '0.54s' }}>
            <span>WYSIWYG</span>
            <span>Windows x64 / ARM64 / x86</span>
            <span>本地优先 · 无云端</span>
          </div>
        </div>
        <a className="scroll-hint" href="#features" aria-label="跳到功能一节">
          <span />
        </a>
      </section>

      <section id="features">
        <div className="wrap">
          <div className="section-head rv">
            <h2 className="sec-title">为写作做的取舍</h2>
            <p className="sec-sub">不是功能堆砌，是每个功能都为「中文 + 大文档 + 顺手」服务。</p>
          </div>
          <div className="feat-grid">
            {FEATURES.map((feature, index) => (
              <FeatureCard key={feature.title} {...feature} delay={index + 1} />
            ))}
          </div>
        </div>
      </section>

      <section id="perf">
        <div className="wrap">
          <div className="perf-panel rv">
            <div className="perf-copy">
              <h2 className="sec-title">快不是口号，是量出来的</h2>
              <p className="sec-sub">746KB Markdown 文档（75 万字符）· 同机同探针 · 连打 30 个字符取平均</p>
              <div className="perf-grid">
                <div>
                  <Counter target={220} suffix=" ms" />
                  <p className="perf-label">每键输入延迟</p>
                </div>
                <div>
                  <Counter target={17} suffix=" × 快" />
                  <p className="perf-label">比优化前快</p>
                </div>
                <div>
                  <Counter target={5} suffix=" MB" />
                  <p className="perf-label">安装包大小（约）</p>
                </div>
              </div>
              <p className="perf-note">
                剩余开销 81% 在浏览器排版引擎 —— 三个 O(n) 元凶（每键全量序列化、全量装饰、全量重建勾选框）都拆了。
              </p>
            </div>
            <div className="perf-visual">
              <PerfCurve />
            </div>
          </div>
        </div>
      </section>

      <section id="download">
        <div className="wrap">
          <div className="section-head rv">
            <h2 className="sec-title">下载 inkmark</h2>
            <p className="sec-sub">支持 Windows、macOS、Linux。选择你的系统获取对应安装包。</p>
          </div>
          <div className="platform-grid">
            {PLATFORMS.map((platform, index) => (
              <article
                key={platform.id}
                className={`platform-card rv ${platform.available ? 'available' : 'pending'}`}
                data-delay={index + 1}
              >
                <div className="platform-top">
                  <span className="platform-icon">
                    <PlatformIcon id={platform.id} />
                  </span>
                  <span className={`platform-status ${platform.available ? 'ready' : ''}`}>
                    {platform.available ? '可用' : '准备中'}
                  </span>
                </div>
                <h3>{platform.name}</h3>
                <p className="platform-req">{platform.requirement}</p>
                <p className="platform-format">{platform.format}</p>
                {platform.variants && platform.variants.length > 0 && (
                  <div className="variant-list">
                    {platform.variants.map((variant) => (
                      <div className="variant-row" key={variant.id}>
                        <div className="variant-info">
                          <span className="variant-label">{variant.label}</span>
                          <span className="variant-meta">
                            {variant.requirement}
                            {variant.size ? ` · ${variant.size}` : ''}
                          </span>
                        </div>
                        {variant.available && variant.url && variant.fileName ? (
                          <a
                            className="variant-btn"
                            href={variant.url}
                            download={variant.fileName}
                            data-download-platform={platform.id}
                            data-download-variant={variant.id}
                            title={variant.md5 ? `MD5 ${variant.md5}` : undefined}
                          >
                            下载
                          </a>
                        ) : (
                          <button type="button" className="variant-btn" disabled>
                            准备中
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                {(!platform.variants || platform.variants.length === 0) && platform.available && platform.url && platform.fileName && (
                  <>
                    <a
                      className="btn btn-primary platform-btn"
                      href={platform.url}
                      download={platform.fileName}
                      data-download-platform={platform.id}
                      data-download-variant="default"
                    >
                      下载 {platform.name} 安装包
                    </a>
                    <p className="platform-meta">
                      {platform.version} · {platform.size} · MD5 <code>{platform.md5}</code>
                    </p>
                  </>
                )}
                {(!platform.variants || platform.variants.length === 0) && !(platform.available && platform.url && platform.fileName) && (
                  <button type="button" className="btn platform-btn" disabled>
                    暂未提供安装包
                  </button>
                )}
                <p className="platform-note">{platform.note}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section id="all">
        <div className="wrap">
          <div className="section-head rv">
            <h2 className="sec-title">全部功能</h2>
          </div>
          <div className="all-panel rv">
            <ul className="all-feats">
              {ALL_FEATURES.map((feature) => (
                <li key={feature}>{feature}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section id="faq">
        <div className="wrap">
          <div className="section-head rv">
            <h2 className="sec-title">常见问题</h2>
          </div>
          <div className="faq-list rv">
            {FAQ_ITEMS.map((item) => (
              <details className="faq-item" key={item.question}>
                <summary>{item.question}</summary>
                <p>{item.answer}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section id="install">
        <div className="wrap">
          <div className="section-head rv">
            <h2 className="sec-title">三步装好</h2>
          </div>
          <div className="steps">
            <div className="step rv" data-delay="1">
              <span className="n">1</span>
              <h3>下载</h3>
              <p>
                在上方「下载」栏目选择对应系统的安装包，Windows 版约 <span id="dl-size2">{RELEASE.size}</span>。
              </p>
            </div>
            <div className="step rv" data-delay="2">
              <span className="n">2</span>
              <h3>安装</h3>
              <p>
                双击安装。未签名，Windows 会拦一下：点「<b>更多信息 → 仍要运行</b>」。
              </p>
            </div>
            <div className="step rv" data-delay="3">
              <span className="n">3</span>
              <h3>打开文件</h3>
              <p>
                <code>Ctrl+O</code> 打开 Markdown 文件，或 <code>Ctrl+P</code> 在文件夹里搜。
              </p>
            </div>
          </div>
          <p className="install-note rv" data-delay="4">
            Windows 10/11 x64 / ARM64 · macOS 12+ · Linux x64 · WebView2（一般已内置）· Pandoc 可选
          </p>
        </div>
      </section>
          </>
        )}
      </main>

      <footer>
        <div className="wrap">
          <p>© {new Date().getFullYear()} inkmark · 闭源公开使用 · 应用无云端不收集</p>
          <p>Tauri 2 / React 19 / Milkdown / CodeMirror 6 · 均为 MIT 或同类许可</p>
        </div>
      </footer>
    </>
  )
}
