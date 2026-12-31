import { useEffect, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import { flushSync } from 'react-dom'
import { ALL_FEATURES } from './data'
import { FAQ_ITEMS } from './faq'
import { PLATFORMS, RELEASE } from './config'
import type { Page, PlatformId } from './config'
import { BENCH_DOC_SIZE, BENCH_KEYS, PERF_AFTER_MS, PERF_BEFORE_MS, PERF_DATA, PERF_SPEEDUP } from './perfData'
import { CHANGELOG } from './changelog'
import FeedbackPage from './FeedbackPage'
import LiveDemo from './LiveDemo'
import { trackDownload, trackPageview } from './analytics'

const THEME_KEY = 'inkmark-site-theme'
type SiteTheme = 'dark' | 'light'

function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
        <path d="M5 18c3.5-1.2 5.6-4 6.2-8.4C11.8 6 13.3 4.5 15.5 4c-.3 4.7-1.8 8.4-4.5 10.7-1.5 1.3-3.5 2.3-6 3.3Z" fill="currentColor" />
        <path d="M7 18c2.8-.6 5.6-2 7.8-4.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    </span>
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

  return <canvas ref={ref} className="hero-canvas" role="presentation" aria-hidden="true" />
}

function PlatformIcon({ id }: { id: PlatformId }) {
  if (id === 'windows') {
    return (
      <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden="true">
        <rect x="4" y="4" width="7" height="7" rx="1.2" />
        <rect x="13" y="4" width="7" height="7" rx="1.2" />
        <rect x="4" y="13" width="7" height="7" rx="1.2" />
        <rect x="13" y="13" width="7" height="7" rx="1.2" />
      </svg>
    )
  }
  if (id === 'macos') {
    return (
      <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="4" y="4" width="16" height="12" rx="2.2" />
        <path d="M8 20h8" />
        <path d="M12 16v4" />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="2.2" />
      <path d="m7 10 3 2-3 2" />
      <path d="M13 14h4" />
    </svg>
  )
}

function Counter({ target, suffix }: { target: number; suffix: string }) {
  const [value, setValue] = useState(target)
  const ref = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setValue(target)
      return
    }
    let raf = 0
    let started = false
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting || started) return
        started = true
        io.disconnect()
        setValue(0)
        const t0 = performance.now()
        const tick = (now: number) => {
          const p = Math.min((now - t0) / 1100, 1)
          setValue(Math.round(target * (1 - Math.pow(1 - p, 3))))
          if (p < 1) raf = requestAnimationFrame(tick)
        }
        raf = requestAnimationFrame(tick)
      },
      { threshold: 0.4, rootMargin: '120px 0px' },
    )
    io.observe(el)
    return () => {
      io.disconnect()
      cancelAnimationFrame(raf)
    }
  }, [target])

  return (
    <span className="perf-number" ref={ref}>
      <span className="count">{value}</span>
      <small>{suffix}</small>
    </span>
  )
}

function PerfCurve() {
  const max = PERF_BEFORE_MS
  const points = PERF_DATA.map((d, i) => ({
    msPerKey: d.msPerKey,
    x: 52 + i * 122,
    y: 220 - (d.msPerKey / max) * 172,
  }))
  const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y.toFixed(1)}`).join(' ')
  const area = `${line} L ${points[points.length - 1].x} 220 L ${points[0].x} 220 Z`

  return (
    <svg
      viewBox="0 0 470 260"
      className="perf-curve"
      role="img"
      aria-label={`每键输入延迟从 ${PERF_BEFORE_MS}ms 降到 ${PERF_AFTER_MS}ms 的实测曲线`}
    >
      <defs>
        <linearGradient id="perf-area" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.2" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      {[48, 105, 162, 220].map((y) => (
        <line key={y} x1="28" y1={y} x2="448" y2={y} className="curve-grid" />
      ))}
      <path d={area} className="curve-area" />
      <path d={line} pathLength={1} className="curve-line" />
      {points.map((p, i) => (
        <g key={p.msPerKey} className="curve-point" style={{ animationDelay: `${0.6 + i * 0.16}s` }}>
          <circle cx={p.x} cy={p.y} r="4.5" className="curve-dot" />
          <circle cx={p.x} cy={p.y} r="10" className="curve-ring" />
          <text x={p.x} y={p.y - 16} textAnchor="middle" className="curve-label">
            {p.msPerKey}
            <tspan className="curve-unit"> ms</tspan>
          </text>
        </g>
      ))}
      <text x="28" y="248" className="curve-caption">
        每键输入延迟 · 实测 {PERF_BEFORE_MS} → {PERF_AFTER_MS} ms
      </text>
    </svg>
  )
}

function useScrollEffects(page: string) {
  useEffect(() => {
    const reveals = document.querySelectorAll<HTMLElement>('.rv')
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduced || !('IntersectionObserver' in window)) return
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('on')
            io.unobserve(entry.target)
          }
        }
      },
      { threshold: 0.08, rootMargin: '0px 0px -6% 0px' },
    )
    for (const el of reveals) io.observe(el)
    return () => {
      io.disconnect()
    }
  }, [page])
}

function useHeroTilt(page: string) {
  useEffect(() => {
    if (page !== 'home') return
    const stage = document.querySelector<HTMLElement>('.hero-stage')
    if (!stage) return
    const fine = matchMedia('(hover: hover) and (pointer: fine)').matches
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    if (!fine || reduced) return
    let raf = 0
    let targetX = 0
    let targetY = 0
    const apply = () => {
      raf = 0
      stage.style.setProperty('--ry', `${targetY}deg`)
      stage.style.setProperty('--rx', `${targetX}deg`)
    }
    const onMove = (event: PointerEvent) => {
      const rect = stage.getBoundingClientRect()
      const x = (event.clientX - rect.left) / rect.width - 0.5
      const y = (event.clientY - rect.top) / rect.height - 0.5
      targetY = x * 4
      targetX = -y * 3
      if (!raf) raf = requestAnimationFrame(apply)
    }
    const onLeave = () => {
      targetX = 0
      targetY = 0
      if (!raf) raf = requestAnimationFrame(apply)
    }
    stage.addEventListener('pointermove', onMove, { passive: true })
    stage.addEventListener('pointerleave', onLeave)
    return () => {
      cancelAnimationFrame(raf)
      stage.removeEventListener('pointermove', onMove)
      stage.removeEventListener('pointerleave', onLeave)
    }
  }, [page])
}

function useBentoGlow(page: string) {
  useEffect(() => {
    if (page !== 'home') return
    const grid = document.querySelector<HTMLElement>('.bento-grid')
    if (!grid) return
    const fine = matchMedia('(hover: hover) and (pointer: fine)').matches
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
    if (!fine || reduced) return
    let raf = 0
    let active: HTMLElement | null = null
    let px = 0
    let py = 0
    const reset = (card: HTMLElement) => {
      card.style.removeProperty('--rx')
      card.style.removeProperty('--ry')
      card.style.removeProperty('--mx')
      card.style.removeProperty('--my')
    }
    const apply = () => {
      raf = 0
      if (!active) return
      const w = active.offsetWidth || 1
      const h = active.offsetHeight || 1
      const nx = px / w - 0.5
      const ny = py / h - 0.5
      active.style.setProperty('--mx', `${px}px`)
      active.style.setProperty('--my', `${py}px`)
      active.style.setProperty('--ry', `${nx * 3}deg`)
      active.style.setProperty('--rx', `${-ny * 2.4}deg`)
    }
    const onMove = (event: PointerEvent) => {
      const card = event.target instanceof Element ? event.target.closest<HTMLElement>('.bento-card') : null
      if (!card) return
      if (active && active !== card) reset(active)
      const rect = card.getBoundingClientRect()
      active = card
      px = event.clientX - rect.left
      py = event.clientY - rect.top
      if (!raf) raf = requestAnimationFrame(apply)
    }
    const onOut = (event: PointerEvent) => {
      if (!(event.target instanceof Element)) return
      const card = event.target.closest<HTMLElement>('.bento-card')
      if (!card) return
      const next = event.relatedTarget
      if (next instanceof Node && card.contains(next)) return
      reset(card)
      if (active === card) active = null
    }
    grid.addEventListener('pointermove', onMove, { passive: true })
    grid.addEventListener('pointerout', onOut)
    return () => {
      cancelAnimationFrame(raf)
      grid.removeEventListener('pointermove', onMove)
      grid.removeEventListener('pointerout', onOut)
    }
  }, [page])
}

function FeatureMarquee() {
  const items = (clone: boolean) =>
    ALL_FEATURES.map((feature) => <li key={`${clone ? 'clone-' : ''}${feature}`}>{feature}</li>)

  return (
    <div className="marquee-wrap rv">
      <div className="marquee-viewport" role="region" aria-label="完整功能列表">
        <div className="marquee-track">
          <ul className="marquee-group">{items(false)}</ul>
          <ul className="marquee-group marquee-clone" aria-hidden="true">
            {items(true)}
          </ul>
        </div>
      </div>
    </div>
  )
}

function ChangelogSection() {
  return (
    <section id="changelog" className="changelog-page">
      <div className="wrap">
        <div className="section-head rv">
          <h1 className="sec-title">更新日志</h1>
          <p className="sec-sub">每个版本的新增、改进与修复，写清楚改了什么。</p>
        </div>
        <div className="changelog-list rv">
          {CHANGELOG.map((release) => (
            <article className="changelog-item" key={release.version}>
              <div className="changelog-meta">
                <div className="changelog-version-row">
                  <span className="changelog-version">v{release.version}</span>
                  {release.version === RELEASE.version ? <span className="changelog-tag">当前版本</span> : null}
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

function SplitVisual() {
  return (
    <div className="split-visual" aria-hidden="true">
      <div className="mini-pane mini-source">
        <div className="mini-head">Markdown</div>
        <pre>
          <span className="mini-hash">#</span> 写作，本该很轻{'\n\n'}
          把注意力留给文字。{'\n'}
          <span className="mini-blue">**</span>inkmark<span className="mini-blue">**</span> 会处理好排版。
          {'\n'}
          <span className="mini-caret" />
        </pre>
      </div>
      <div className="mini-pane mini-preview">
        <div className="mini-head">预览</div>
        <h4>写作，本该很轻</h4>
        <p>
          把注意力留给文字。<b>inkmark</b> 会处理好排版。
        </p>
        <blockquote>好的工具，应该让你忘记它的存在。</blockquote>
      </div>
    </div>
  )
}

function DocVisual() {
  const docs = [
    { title: '写作灵感.md', excerpt: '把注意力留给文字，inkmark 会处理好排版。', date: '12月25日', active: true },
    { title: '产品笔记.md', excerpt: '把复杂留给自己，把简单留给写作者。', date: '12月24日', active: false },
    { title: '周报草稿.md', excerpt: '这一周主要做了三件事，整理工作流。', date: '12月22日', active: false },
  ]
  return (
    <div className="doc-visual" aria-hidden="true">
      {docs.map((doc) => (
        <div className={`doc-card${doc.active ? ' active' : ''}`} key={doc.title}>
          <div className="doc-card-main">
            <strong>{doc.title}</strong>
            <p>{doc.excerpt}</p>
          </div>
          <time>{doc.date}</time>
        </div>
      ))}
    </div>
  )
}

function FormulaVisual() {
  return (
    <div className="formula-visual" aria-hidden="true">
      <div className="formula-line">
        <span className="formula-var">E</span>
        <span>=</span>
        <span>
          m<span className="formula-sup">c</span>
          <span className="formula-sup">2</span>
        </span>
      </div>
      <svg viewBox="0 0 180 54" className="diagram-mini" aria-hidden="true">
        <path d="M18 27h34M70 27h34M122 27h38" />
        <circle cx="18" cy="27" r="5" />
        <circle cx="70" cy="27" r="5" />
        <circle cx="122" cy="27" r="5" />
        <circle cx="160" cy="27" r="5" />
        <path d="M70 27c16-22 30-22 52 0" className="diagram-arc" />
      </svg>
    </div>
  )
}

export default function App({ page = 'home' }: { page?: Page }) {
  const [theme, setTheme] = useState<SiteTheme>('light')
  const [activePlatform, setActivePlatform] = useState<PlatformId>('windows')
  const [copyText, setCopyText] = useState('复制')
  const copyTimer = useRef<number | undefined>(undefined)
  const themeTransition = useRef(0)

  useEffect(() => {
    let stored: SiteTheme = 'light'
    try {
      stored = localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light'
    } catch {
      /* 隐私模式下按浅色启动 */
    }
    document.documentElement.dataset.theme = stored
    setTheme(stored)
  }, [])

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

  useScrollEffects(page)
  useHeroTilt(page)
  useBentoGlow(page)

  // 独立页面之间切换时先淡出再跳转，新页面由 CSS 淡入；前进/后退与 bfcache 恢复时清理状态
  useEffect(() => {
    const root = document.documentElement
    root.classList.remove('page-leaving')
    let leaving = false
    let navTimer: number | undefined
    let cancelTimer: number | undefined
    const resetLeaving = () => {
      if (navTimer !== undefined) {
        window.clearTimeout(navTimer)
        navTimer = undefined
      }
      if (cancelTimer !== undefined) {
        window.clearTimeout(cancelTimer)
        cancelTimer = undefined
      }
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
      navTimer = window.setTimeout(() => {
        navTimer = undefined
        // 交给原生链接导航（上面的同源校验已通过），不再手写 location 跳转
        anchor.click()
        // 合成点击被阻止或导航未发生时恢复页面，避免停在一半淡出状态
        cancelTimer = window.setTimeout(() => {
          cancelTimer = undefined
          if (leaving) resetLeaving()
        }, 600)
      }, 260)
    }
    window.addEventListener('pageshow', resetLeaving)
    document.addEventListener('click', onClick)
    return () => {
      window.removeEventListener('pageshow', resetLeaving)
      document.removeEventListener('click', onClick)
      resetLeaving()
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
      root.classList.add('theme-transitioning')
      const token = ++themeTransition.current
      const transition = doc.startViewTransition(() => flushSync(apply))
      const cleanup = () => {
        if (themeTransition.current === token) root.classList.remove('theme-transitioning')
      }
      transition.finished.then(cleanup, cleanup)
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
      <a className="skip-link" href="#main">
        跳到主要内容
      </a>
      <div className="scroll-progress" aria-hidden="true" />
      <header className="bar">
        <div className="wrap bar-inner">
          <a className="brand" href={page === 'home' ? '#top' : './'} aria-label="inkmark 首页">
            <BrandMark />
            inkmark
            <span className="version-chip">v{RELEASE.version}</span>
          </a>
          <nav aria-label="主导航">
            <a className="nav-link-secondary" href={`${anchor}#features`}>
              功能
            </a>
            <a className="nav-link-secondary" href={`${anchor}#perf`}>
              性能
            </a>
            <a className="nav-cta" href={`${anchor}#download`}>
              下载
            </a>
            <a className="nav-link-secondary" href={`${anchor}#faq`}>
              问答
            </a>
            <a className="nav-link-secondary" href="./changelog.html" aria-current={page === 'changelog' ? 'page' : undefined}>
              更新日志
            </a>
            <a href="./feedback.html" aria-current={page === 'feedback' ? 'page' : undefined}>
              反馈
            </a>
            <button
              type="button"
              className={`day-night${theme === 'dark' ? ' night' : ''}`}
              id="theme-btn"
              title={theme === 'dark' ? '切换到浅色模式' : '切换到深色模式'}
              aria-label={theme === 'dark' ? '切换到浅色模式' : '切换到深色模式'}
              aria-pressed={theme === 'dark'}
              onClick={toggleTheme}
            >
              <span className="dn-stars" aria-hidden="true">
                <i className="dn-star-1" />
                <i className="dn-star-2" />
                <i className="dn-star-3" />
              </span>
              <span className="dn-knob" aria-hidden="true">
                <svg className="dn-rays" viewBox="0 0 52 52">
                  {Array.from({ length: 8 }, (_, index) => (
                    <path key={index} d="M26 4v5" transform={`rotate(${index * 45} 26 26)`} />
                  ))}
                </svg>
                <b className="dn-mask" />
              </span>
            </button>
          </nav>
        </div>
      </header>

      <main className="page-body" id="main">
        {page === 'changelog' && <ChangelogSection />}
        {page === 'feedback' && <FeedbackPage />}
        {page === 'home' && (
          <>
            <section className="hero" id="top">
              <div className="hero-glow" aria-hidden="true" />
              <InkField theme={theme} />
              <div className="wrap">
                <div className="hero-copy">
                  <p className="hero-kicker hi" style={{ animationDelay: '0.02s' }}>
                    <span className="hero-kicker-dot" aria-hidden="true" />
                    inkmark {RELEASE.version} · 为中文写作而生的 Markdown 编辑器
                  </p>
                  <h1 className="hero-title" aria-label="写作，本该很轻。">
                    <span className="line">
                      {Array.from('写作，').map((char, index) => (
                        <span
                          className="char"
                          aria-hidden="true"
                          key={index}
                          style={{ animationDelay: `${0.06 + index * 0.055}s` }}
                        >
                          {char}
                        </span>
                      ))}
                    </span>
                    <span className="line accent-line">
                      {Array.from('本该很轻。').map((char, index) => (
                        <span
                          className="char"
                          aria-hidden="true"
                          key={index}
                          style={{ animationDelay: `${0.26 + index * 0.055}s` }}
                        >
                          {char}
                        </span>
                      ))}
                    </span>
                  </h1>
                  <p className="hero-lede hi" style={{ animationDelay: '0.26s' }}>
                    为中文输入与大文档优化的桌面 Markdown 编辑器。所见即所得，本地保存，安静不打扰。
                  </p>
                  <div className="hero-actions hi" style={{ animationDelay: '0.34s' }}>
                    <a className="btn btn-primary" id="download-windows" href="#download">
                      下载安装包
                    </a>
                    <a className="btn btn-secondary" href="#demo">
                      在线试写
                    </a>
                  </div>
                  <p className="hero-meta hi" style={{ animationDelay: '0.4s' }}>
                    v{RELEASE.version} · {RELEASE.size} · Windows / macOS / Linux
                  </p>
                </div>
                <div className="hero-stage hi" id="demo" style={{ animationDelay: '0.46s' }}>
                  <LiveDemo />
                </div>
              </div>
            </section>

            <section className="stats-band" aria-label="关键数据">
              <div className="wrap stats-grid">
                <div className="stat rv">
                  <strong>
                    {PERF_AFTER_MS}<small>ms</small>
                  </strong>
                  <p>{BENCH_DOC_SIZE} 文档每键延迟</p>
                </div>
                <div className="stat rv" data-delay="1">
                  <strong>
                    {PERF_SPEEDUP}<small>×</small>
                  </strong>
                  <p>比优化前更快</p>
                </div>
                <div className="stat rv" data-delay="2">
                  <strong>
                    {RELEASE.size.split(' ')[0]}
                    <small>{RELEASE.size.split(' ')[1] ?? ''}</small>
                  </strong>
                  <p>安装包大小</p>
                </div>
                <div className="stat rv" data-delay="3">
                  <strong>
                    0<small>云端</small>
                  </strong>
                  <p>无账号，不收集数据</p>
                </div>
              </div>
            </section>

            <section id="features" className="section features-section">
              <div className="wrap">
                <div className="section-head rv">
                  <h2 className="sec-title">为写作做的取舍。</h2>
                  <p className="sec-sub">不是功能堆砌。每个细节都为中文、长文和顺手服务。</p>
                </div>
                <div className="bento-grid">
                  <article className="bento-card b-main rv" data-delay="0">
                    <div className="bento-copy">
                      <span className="bento-label">分栏预览</span>
                      <h3>左边写，右边看。</h3>
                      <p>左边编辑 Markdown 原文，右边同步显示排版结果。按 Ctrl+Shift+M 打开，写完直接保存。</p>
                    </div>
                    <SplitVisual />
                  </article>

                  <article className="bento-card b-docs rv" data-delay="1">
                    <div className="bento-copy">
                      <span className="bento-label">文档列表</span>
                      <h3>文件多了，也能一眼找到。</h3>
                      <p>文件栏一键切换成卡片列表，标题、摘要和日期都在眼前。</p>
                    </div>
                    <DocVisual />
                  </article>

                  <article className="bento-card b-ime rv" data-delay="2">
                    <div className="bento-copy">
                      <span className="bento-label">中文优先</span>
                      <h3>中文输入，跟手。</h3>
                      <p>成熟的输入法处理，连续输入不跳变、不错位、不重复。</p>
                    </div>
                    <div className="ime-visual" aria-hidden="true">
                      <span className="ime-char">写</span>
                      <span className="ime-caret" />
                      <span className="ime-tag">长文不卡</span>
                    </div>
                  </article>

                  <article className="bento-card b-math rv" data-delay="3">
                    <div className="bento-copy">
                      <span className="bento-label">公式与图表</span>
                      <h3>公式图表，写进文章。</h3>
                      <p>内联公式、mermaid / flow / sequence 图表，打上闭合符号即时生效。</p>
                    </div>
                    <FormulaVisual />
                  </article>

                  <article className="bento-card b-local rv" data-delay="4">
                    <div className="bento-copy">
                      <span className="bento-label">本地优先</span>
                      <h3>你的文件，只在你这里。</h3>
                      <p>无云端、无账号、不收集数据。自动保存，崩溃也能恢复。</p>
                    </div>
                    <div className="local-visual" aria-hidden="true">
                      <span className="local-lock">
                        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <rect x="5" y="10" width="14" height="10" rx="2.5" />
                          <path d="M8 10V7.5a4 4 0 0 1 8 0V10" />
                          <path d="M12 14.5v2" />
                        </svg>
                      </span>
                      <span className="local-chip">本地文件</span>
                      <span className="local-chip">无账号</span>
                      <span className="local-chip">不收集</span>
                    </div>
                  </article>

                  <article className="bento-card b-export rv" data-delay="4">
                    <div className="bento-copy">
                      <span className="bento-label">导入导出</span>
                      <h3>写完，还能去任何地方。</h3>
                      <p>导出 HTML、PDF、图片、Word、LaTeX、EPUB；也能把 Word、LaTeX、HTML、EPUB 导入成 Markdown。</p>
                    </div>
                    <div className="export-visual" aria-hidden="true">
                      {['HTML', 'PDF', 'PNG', 'Word', 'LaTeX', 'EPUB'].map((format) => (
                        <span className="export-chip" key={format}>
                          {format}
                        </span>
                      ))}
                    </div>
                  </article>
                </div>
              </div>
            </section>

            <section id="perf" className="perf-section">
              <div className="wrap">
                <div className="perf-head rv">
                  <h2 className="sec-title">快，是量出来的。</h2>
                  <p className="sec-sub">
                    {BENCH_DOC_SIZE} Markdown 文档，同机同探针，连续输入 {BENCH_KEYS} 个字符取平均。
                  </p>
                </div>
                <div className="perf-panel rv">
                  <div className="perf-copy">
                    <div className="perf-metrics">
                      <div className="perf-metric">
                        <Counter target={PERF_AFTER_MS} suffix=" ms" />
                        <span>每键输入延迟</span>
                      </div>
                      <div className="perf-metric">
                        <Counter target={PERF_SPEEDUP} suffix="×" />
                        <span>比优化前快</span>
                      </div>
                    </div>
                    <p className="perf-note">
                      三个隐藏的 O(n) 热点逐个拆掉：每键全量序列化、全量装饰扫描、勾选框装饰重建。剩下约 {PERF_AFTER_MS}ms 来自浏览器排版引擎。
                    </p>
                    <div className="perf-steps" aria-hidden="true">
                      {PERF_DATA.map((item) => (
                        <div className="perf-step" key={item.msPerKey}>
                          <span>{item.msPerKey}</span>
                          <small>{item.tag}</small>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="perf-visual">
                    <PerfCurve />
                  </div>
                </div>
              </div>
            </section>

            <section id="download" className="section download-section">
              <div className="wrap">
                <div className="section-head rv">
                  <h2 className="sec-title">选择你的平台。</h2>
                  <p className="sec-sub">Windows、macOS、Linux 都已准备好。下载、安装，马上开始写。</p>
                </div>
                <div className="download-tabs rv" role="tablist" aria-label="选择操作系统">
                  {PLATFORMS.map((platform) => (
                    <button
                      key={platform.id}
                      type="button"
                      role="tab"
                      id={`platform-tab-${platform.id}`}
                      aria-selected={activePlatform === platform.id}
                      aria-controls={`platform-panel-${platform.id}`}
                      className={`download-tab${activePlatform === platform.id ? ' active' : ''}`}
                      onClick={() => setActivePlatform(platform.id)}
                    >
                      <PlatformIcon id={platform.id} />
                      {platform.name}
                    </button>
                  ))}
                </div>
                <div className="download-panels rv">
                  {PLATFORMS.map((platform) => {
                    const available = platform.variants.some((variant) => variant.available)
                    return (
                      <article
                        key={platform.id}
                        id={`platform-panel-${platform.id}`}
                        role="tabpanel"
                        aria-labelledby={`platform-tab-${platform.id}`}
                        hidden={activePlatform !== platform.id}
                        className={`platform-card ${available ? 'available' : 'pending'}`}
                      >
                        <div className="platform-head">
                          <span className="platform-icon">
                            <PlatformIcon id={platform.id} />
                          </span>
                          <div className="platform-heading">
                            <h3>{platform.name}</h3>
                            <p className="platform-req">{platform.requirement}</p>
                            <p className="platform-format">{platform.format}</p>
                          </div>
                          <span className={`platform-status ${available ? 'ready' : ''}`}>
                            {available ? '已提供' : '准备中'}
                          </span>
                        </div>
                        {platform.variants.length > 0 ? (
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
                        ) : (
                          <button type="button" className="btn platform-btn" disabled>
                            暂未提供安装包
                          </button>
                        )}
                        <p className="platform-note">{platform.note}</p>
                      </article>
                    )
                  })}
                </div>
                <div className="release-meta rv">
                  <span>
                    当前版本 v{RELEASE.version} · {RELEASE.name} · <span id="dl-size">{RELEASE.size}</span>
                  </span>
                  <span className="release-md5">
                    MD5 <code id="dl-md5">{RELEASE.md5}</code>
                    <button type="button" id="copy-md5" onClick={() => void copyMd5()}>
                      {copyText}
                    </button>
                  </span>
                </div>
              </div>
            </section>

            <section id="all" className="section specs-section">
              <div className="wrap">
                <div className="section-head rv">
                  <h2 className="sec-title">还有这些，都在里面。</h2>
                  <p className="sec-sub">从打开文件到导出成稿，常用细节都替你准备好了。</p>
                </div>
                <FeatureMarquee />
              </div>
            </section>

            <section id="install" className="section install-section">
              <div className="wrap">
                <div className="install-panel rv">
                  <h2 className="sec-title">现在，开始写。</h2>
                  <p className="sec-sub">下载、安装、打开文件。三步就绪。</p>
                  <div className="install-cta">
                    <a className="btn btn-primary" href="#download">
                      下载 inkmark
                    </a>
                    <span>
                      v{RELEASE.version} · {RELEASE.size}
                    </span>
                  </div>
                  <div className="steps">
                    <div className="step">
                      <span className="n">1</span>
                      <h3>下载</h3>
                      <p>
                        在上方「下载」栏目选择对应系统的安装包，Windows 版约 <span id="dl-size2">{RELEASE.size}</span>。
                      </p>
                    </div>
                    <div className="step">
                      <span className="n">2</span>
                      <h3>安装</h3>
                      <p>
                        双击安装。未签名，Windows 会拦一下：点「<b>更多信息 → 仍要运行</b>」。
                      </p>
                    </div>
                    <div className="step">
                      <span className="n">3</span>
                      <h3>打开文件</h3>
                      <p>
                        <code>Ctrl+O</code> 打开 Markdown 文件，或 <code>Ctrl+P</code> 在文件夹里搜。
                      </p>
                    </div>
                  </div>
                  <p className="install-note">
                    Windows 10/11 x64 / ARM64 · macOS 12+ · Linux x64 · WebView2（一般已内置）· Pandoc 可选
                  </p>
                </div>
              </div>
            </section>

            <section id="faq" className="section faq-section">
              <div className="wrap">
                <div className="section-head rv">
                  <h2 className="sec-title">常见问题。</h2>
                  <p className="sec-sub">关于系统、性能、隐私和安装，你可能想先知道的事。</p>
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

          </>
        )}
      </main>

      <footer>
        <div className="wrap footer-inner">
          <div className="footer-brand">
            <BrandMark />
            <span>inkmark</span>
            <span className="footer-copy">© {new Date().getFullYear()} inkmark · 源码公开保留所有权利 · 应用无云端不收集</span>
          </div>
          <nav className="footer-nav" aria-label="底部导航">
            <a href={`${anchor}#features`}>功能</a>
            <a href={`${anchor}#perf`}>性能</a>
            <a href={`${anchor}#download`}>下载</a>
            <a href={`${anchor}#faq`}>问答</a>
            <a href="./changelog.html" aria-current={page === 'changelog' ? 'page' : undefined}>
              更新日志
            </a>
            <a href="./feedback.html" aria-current={page === 'feedback' ? 'page' : undefined}>
              反馈
            </a>
          </nav>
        </div>
      </footer>
    </>
  )
}
