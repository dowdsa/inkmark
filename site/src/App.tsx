import { useEffect, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import { ALL_FEATURES, FEATURES } from './data'
import { RELEASE, SITE } from './config'

const THEME_KEY = 'inkmark-site-theme'
type SiteTheme = 'dark' | 'light'

const isHttpUrl = (url: string) => /^https?:\/\/\S+$/.test(url)

function useInitialTheme(): SiteTheme {
  try {
    return localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark'
  } catch {
    return 'dark'
  }
}

function FeatureCard({ icon, title, text, delay }: { icon: React.ReactNode; title: string; text: string; delay: number }) {
  const onMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`)
    e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`)
  }

  return (
    <div className="feat rv" data-delay={delay} onMouseMove={onMouseMove}>
      <div className="ico-wrap">
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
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
          const p = Math.min((now - t0) / 900, 1)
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

function useScrollEffects() {
  useEffect(() => {
    const reveals = document.querySelectorAll<HTMLElement>('.rv')
    if (!('IntersectionObserver' in window)) {
      reveals.forEach((el) => el.classList.add('on'))
      return
    }
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('on')
            io.unobserve(entry.target)
          }
        }),
      { threshold: 0.12 },
    )
    reveals.forEach((el) => io.observe(el))

    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const videoIo = new IntersectionObserver(
        (entries) =>
          entries.forEach((entry) => {
            const video = entry.target as HTMLVideoElement
            if (entry.isIntersecting) {
              if (!video.currentSrc && video.dataset.src) video.src = video.dataset.src
              void video.play().catch(() => {})
            } else {
              video.pause()
            }
          }),
        { threshold: 0.35 },
      )
      document.querySelectorAll<HTMLVideoElement>('video[data-src]').forEach((v) => videoIo.observe(v))
      return () => {
        io.disconnect()
        videoIo.disconnect()
      }
    }
    return () => io.disconnect()
  }, [])
}

export default function App() {
  const [theme, setTheme] = useState<SiteTheme>(useInitialTheme)
  const [copyText, setCopyText] = useState('复制')
  const copyTimer = useRef<number | undefined>(undefined)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  useScrollEffects()

  useEffect(() => () => window.clearTimeout(copyTimer.current), [])

  const toggleTheme = () => {
    setTheme((current) => {
      const next: SiteTheme = current === 'dark' ? 'light' : 'dark'
      try {
        localStorage.setItem(THEME_KEY, next)
      } catch {
        /* 隐私模式下只切当前页面，不写持久化 */
      }
      return next
    })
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

  const repoSite = isHttpUrl(SITE.repo)
  const issuesSite = isHttpUrl(SITE.issues)

  return (
    <>
      <header className="bar">
        <div className="wrap">
          <div className="brand">inkmark</div>
          <nav>
            <a href="#features">功能</a>
            <a href="#perf">性能</a>
            <a href="#install">安装</a>
            {repoSite && <a href={SITE.repo}>仓库</a>}
            <button className="icon-btn" id="theme-btn" title="切换深浅色" onClick={toggleTheme}>
              ◐
            </button>
          </nav>
        </div>
      </header>

      <section className="hero">
        <div className="orb orb-1" />
        <div className="orb orb-2" />
        <div className="orb orb-3" />
        <div className="grid-bg" />
        <div className="wrap">
          <div className="hero-badge hi">
            <span className="dot" />v{RELEASE.version}
          </div>
          <h1 className="hi" style={{ animationDelay: '0.12s' }}>
            快得离谱的
            <br />
            <span className="grad">Markdown 编辑器</span>
          </h1>
          <p className="lede hi" style={{ animationDelay: '0.24s' }}>
            对标 Typora。为中文输入与大文档优化，700KB 文档打字不卡，安装包不到 5MB。
          </p>
          <div className="cta-row hi" style={{ animationDelay: '0.36s' }}>
            <a className="btn btn-primary" id="download" href={RELEASE.url} download={RELEASE.name}>
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="7 10 12 15 17 10" />
                <line x1="12" x2="12" y1="15" y2="3" />
              </svg>
              下载 Windows 安装包
            </a>
            <a className="btn btn-ghost" href="#features">
              看看功能
            </a>
          </div>
          <p className="meta hi" style={{ animationDelay: '0.36s' }}>
            <span id="dl-size">{RELEASE.size}</span> · MD5 <code id="dl-md5">{RELEASE.md5}</code>
            <button id="copy-md5" onClick={() => void copyMd5()}>
              {copyText}
            </button>
          </p>
          <figure className="hero-shot hi" style={{ animationDelay: '0.48s' }}>
            <div className="frame">
              <img
                id="shot"
                src={theme === 'dark' ? './assets/editor-dark.png' : './assets/editor-light.png'}
                alt="inkmark 编辑器截图"
              />
            </div>
          </figure>
        </div>
        <a className="scroll-hint" href="#features" aria-label="跳到功能一节">
          ↓
        </a>
      </section>

      <section id="demo">
        <div className="wrap">
          <figure className="perf-movie rv">
            <video
              id="demo-movie"
              className="demo-movie"
              poster="./assets/demo-poster.jpg"
              muted
              loop
              playsInline
              preload="none"
              data-src="./assets/demo.mp4"
              aria-label="inkmark 编辑器录屏：打开文档、逐字输入中文、渲染 mermaid 流程图、切换深浅主题"
            />
            <figcaption>
              真实界面录屏（浏览器里跑同一套前端代码）· 中文为逐字按键输入，不宣称输入法能力
            </figcaption>
          </figure>
        </div>
      </section>

      <div className="divider" />

      <section id="features">
        <div className="wrap">
          <div className="rv">
            <p className="sec-label">核心特性</p>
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

      <div className="divider" />

      <section id="perf">
        <div className="wrap">
          <div className="rv">
            <p className="sec-label">实测数据</p>
            <h2 className="sec-title">快不是口号，是量出来的</h2>
            <p className="sec-sub">734KB Markdown 文档（75 万字符）· 同机同探针 · 连打 30 个字符取平均</p>
          </div>
          <figure className="perf-movie rv" data-delay="1">
            <video
              id="perf-movie"
              poster="./assets/perf-curve-poster.jpg"
              muted
              loop
              playsInline
              preload="none"
              data-src="./assets/perf-curve.mp4"
              aria-label="每键输入延迟从 3922ms 逐次优化到 220ms 的实测曲线"
            />
            <figcaption>同一台机器、软件渲染、无头 Chromium · 改前改后各跑一次才有可比性</figcaption>
          </figure>
          <div className="perf-grid">
            <div className="rv" data-delay="1">
              <Counter target={220} suffix=" ms" />
              <p className="perf-label">每键输入延迟</p>
            </div>
            <div className="rv" data-delay="2">
              <Counter target={17} suffix=" × 快" />
              <p className="perf-label">比优化前快</p>
            </div>
            <div className="rv" data-delay="3">
              <Counter target={5} suffix=" MB" />
              <p className="perf-label">安装包大小</p>
            </div>
          </div>
          <p className="perf-note rv" data-delay="4">
            剩余开销 81% 在浏览器排版引擎 —— 三个 O(n) 元凶（每键全量序列化、全量装饰、全量重建勾选框）都拆了。
          </p>
        </div>
      </section>

      <div className="divider" />

      <section id="themes">
        <div className="wrap">
          <div className="rv">
            <p className="sec-label">主题</p>
            <h2 className="sec-title">浅色 / 深色 / 你的 CSS</h2>
            <p className="sec-sub">内置两个主题，往主题文件夹丢一个 .css 就能用你自己的。</p>
          </div>
          <div className="theme-row">
            <div className="theme-shot rv" data-delay="1">
              <img src="./assets/editor-light.png" alt="浅色主题" />
              <span className="cap">浅色</span>
            </div>
            <div className="theme-shot rv" data-delay="2">
              <img src="./assets/editor-dark.png" alt="深色主题" />
              <span className="cap">深色</span>
            </div>
          </div>
        </div>
      </section>

      <div className="divider" />

      <section id="all">
        <div className="wrap">
          <div className="rv">
            <p className="sec-label">不止这些</p>
            <h2 className="sec-title">全部功能</h2>
          </div>
          <ul className="all-feats rv" data-delay="1">
            {ALL_FEATURES.map((feature) => (
              <li key={feature}>{feature}</li>
            ))}
          </ul>
        </div>
      </section>

      <div className="divider" />

      <section id="install">
        <div className="wrap">
          <div className="rv">
            <p className="sec-label">开始使用</p>
            <h2 className="sec-title">三步装好</h2>
          </div>
          <div className="steps">
            <div className="step rv" data-delay="1">
              <span className="n">1</span>
              <h3>下载</h3>
              <p>
                点上面的下载按钮，拿到 <code>inkmark-setup.exe</code>（约 <span id="dl-size2">{RELEASE.size}</span>）。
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
            Windows 10/11 x64 · WebView2（一般已内置）· Pandoc 可选 · 卸载不留垃圾
          </p>
        </div>
      </section>

      <footer>
        <div className="wrap">
          <p>© {new Date().getFullYear()} inkmark · 闭源公开使用 · 无云端不收集</p>
          <p>
            Tauri 2 / React 19 / Milkdown / CodeMirror 6 · 均为 MIT 或同类许可
            {repoSite && (
              <>
                {' · '}
                <a href={SITE.repo}>源码仓库</a>
              </>
            )}
            {issuesSite && (
              <>
                {' · '}
                <a href={SITE.issues}>问题反馈</a>
              </>
            )}
          </p>
        </div>
      </footer>
    </>
  )
}
