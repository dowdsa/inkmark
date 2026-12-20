import { useEffect, useRef, useState } from 'react'
import { ALL_FEATURES, FEATURES } from './data'
import { RELEASE, SITE } from './config'

const THEME_KEY = 'inkmark-site-theme'
type SiteTheme = 'dark' | 'light'

const isHttpUrl = (url: string) => /^https?:\/\/\S+$/.test(url)

function useInitialTheme(): SiteTheme {
  try {
    return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

function FeatureCard({ icon, title, text, delay }: { icon: React.ReactNode; title: string; text: string; delay: number }) {
  return (
    <div className="feat rv" data-delay={delay}>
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
            <button className="icon-btn" id="theme-btn" title="切换黑白主题" onClick={toggleTheme}>
              ◐
            </button>
          </nav>
        </div>
      </header>

      <section className="hero">
        <div className="wrap">
          <div className="hero-badge hi">
            <span className="dot" />v{RELEASE.version}
          </div>
          <h1 className="hi" style={{ animationDelay: '0.12s' }}>
            快得离谱的
            <br />
            <span className="hero-em">Markdown 编辑器</span>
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
          <div className="hero-rule hi" style={{ animationDelay: '0.48s' }}>
            <span>WYSIWYG</span>
            <span>Windows 10 / 11 x64</span>
            <span>本地优先 · 无云端</span>
          </div>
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
