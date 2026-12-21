#!/usr/bin/env node
// 生成官网社交分享图 og:image（1200×630 PNG，<200KB）→ site/public/assets/og.png
//
// 用法：node scripts/ui-probe/og-image.cjs        （不需要 npm run dev，离线渲染，零外部资源）
//
// 它**不截官网页面**（index.html 在被人改，而且分享图本来就该单独设计），
// 而是内联一份一次性的 1200×630 HTML，照抄官网 <style> 里的 :root 变量与字体栈，
// 纯文字排版、不依赖截图素材，用无头 Chromium 渲染成 PNG。
// 改构图就改下面 OG_HTML 那段，重跑即可。
const path = require('path')
const fs = require('fs')

/** playwright 可能装在项目里，也可能只在 npx 缓存里（本机验 UI 时一直用后者）——同 checks.cjs */
function loadPlaywright() {
  const candidates = ['playwright']
  try {
    const { execSync } = require('child_process')
    const out = execSync('ls -d ~/.npm/_npx/*/node_modules 2>/dev/null || true').toString()
    for (const d of out.split('\n').filter(Boolean)) candidates.push(path.join(d, 'playwright'))
  } catch {
    /* 没有 npx 缓存就算了 */
  }
  for (const c of candidates) {
    try {
      return require(c)
    } catch {
      /* 试下一个 */
    }
  }
  throw new Error('没找到 playwright。装一个：npm i -D playwright（浏览器已经在 ~/.cache/ms-playwright）')
}

const ROOT = path.resolve(__dirname, '..', '..')
const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
const W = 1200
const H = 630

const OG_HTML = `<!doctype html>
<html lang="zh-Hans">
<head>
<meta charset="utf-8" />
<style>
  /* :root 契约照抄 site/src/styles.css（浅色纸感、黑墨、细线、字体栈），零外部字体、零外部图片 */
  :root {
    --bg: #f4f5f6;
    --fg: #101112;
    --fg-dim: #56585c;
    --line: rgba(16, 17, 18, 0.14);
    --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: ${W}px; height: ${H}px; overflow: hidden; }
  body {
    background: var(--bg);
    color: var(--fg);
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC',
      'Microsoft YaHei', sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .stage {
    width: ${W}px; height: ${H}px; padding: 70px 76px;
    display: flex; flex-direction: column; justify-content: space-between;
    border: 1px solid var(--line);
  }
  .top { display: flex; align-items: baseline; justify-content: space-between; }
  .brand { font-size: 30px; font-weight: 750; letter-spacing: -0.035em; }
  .version { font-family: var(--mono); font-size: 14px; color: var(--fg-dim); }
  .title { font-size: 74px; font-weight: 800; line-height: 1.12; letter-spacing: -0.045em; }
  .title .soft { font-weight: 300; letter-spacing: -0.035em; }
  .lede { margin-top: 24px; font-size: 20px; line-height: 1.6; color: var(--fg-dim); }
  .bottom { display: flex; align-items: flex-end; justify-content: space-between; }
  .stats { display: flex; gap: 30px; font-family: var(--mono); font-size: 15px; }
  .stat strong { display: block; font-size: 25px; font-weight: 650; letter-spacing: -0.03em; }
  .stat span { color: var(--fg-dim); }
  .repo { font-family: var(--mono); font-size: 14px; color: var(--fg-dim); }
  .rule { height: 1px; background: var(--line); margin: 28px 0; }
</style>
</head>
<body>
  <div class="stage">
    <div>
      <div class="top">
        <div class="brand">inkmark</div>
        <div class="version">v${version}</div>
      </div>
      <div class="rule"></div>
      <div class="title">快得离谱的<br /><span class="soft">Markdown 编辑器</span></div>
      <p class="lede">对标 Typora · 为中文输入与大文档优化 · 本地使用，无云端</p>
    </div>
    <div class="bottom">
      <div class="stats">
        <div class="stat"><strong>220 ms</strong><span>每键延迟</span></div>
        <div class="stat"><strong>17×</strong><span>大文档提速</span></div>
        <div class="stat"><strong>~ 5 MB</strong><span>安装包</span></div>
      </div>
      <div class="repo">inkmark.lhaox.com</div>
    </div>
  </div>
</body>
</html>`

;(async () => {
  const { chromium } = loadPlaywright()
  const outPath = path.join(ROOT, 'site', 'public', 'assets', 'og.png')

  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: W, height: H } })
    page.on('pageerror', (e) => console.error('pageerror:', e.message))
    await page.setContent(OG_HTML, { waitUntil: 'networkidle' })
    await page.evaluate(async () => {
      await document.fonts.ready
    })
    await page.screenshot({ path: outPath, type: 'png' })
    const kb = fs.statSync(outPath).size / 1024
    console.log(`${outPath}  ${kb.toFixed(1)} KB`)
    if (kb > 200) console.warn('警告：超过 200KB，需要处理')
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exit(1)
})
