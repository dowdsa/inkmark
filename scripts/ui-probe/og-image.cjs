#!/usr/bin/env node
// 生成官网社交分享图 og:image（1200×630 PNG，<200KB）→ site/public/assets/og.png
//
// 用法：node scripts/ui-probe/og-image.cjs        （不需要 npm run dev，离线渲染，零外部资源）
//
// 它**不截官网页面**（index.html 在被人改，而且分享图本来就该单独设计），
// 而是内联一份一次性的 1200×630 HTML，照抄官网 <style> 里的 :root 变量与字体栈，
// 用无头 Chromium 渲染成 PNG。截图素材直接引用仓库里已有的 site/public/assets/editor-dark.png。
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

const W = 1200
const H = 630

const OG_HTML = `<!doctype html>
<html lang="zh-Hans">
<head>
<meta charset="utf-8" />
<style>
  /* :root 契约照抄 site/src/styles.css（背景/渐变/文字/边框/字体栈），零外部字体、零外部图片 */
  :root {
    --bg: #050508;
    --bg-card: rgba(255, 255, 255, 0.03);
    --fg: #f0f4f8;
    --fg-dim: #8b95a1;
    --fg-faint: #48505a;
    --border: rgba(255, 255, 255, 0.08);
    --accent: #58a6ff;
    --accent-glow: rgba(88, 166, 255, 0.25);
    --accent-2: #a855f7;
    --grad: linear-gradient(135deg, #58a6ff 0%, #a855f7 50%, #ff6b9d 100%);
    --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body { width: ${W}px; height: ${H}px; overflow: hidden; }
  body {
    background:
      radial-gradient(620px 420px at 6% -8%, rgba(88, 166, 255, 0.16), transparent 62%),
      radial-gradient(560px 400px at 96% 6%, rgba(168, 85, 247, 0.13), transparent 60%),
      radial-gradient(480px 320px at 20% 108%, rgba(255, 107, 157, 0.07), transparent 60%),
      var(--bg);
    color: var(--fg);
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC',
      'Microsoft YaHei', sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .stage { position: relative; width: ${W}px; height: ${H}px; padding: 58px 64px; display: flex; align-items: center; }

  /* ── 左侧文案列 ─────────────────────────────── */
  .col-left { width: 540px; }
  h1 {
    font-size: 56px; font-weight: 800; line-height: 1.18;
    letter-spacing: -1.5px; margin-bottom: 22px;
  }
  h1 .grad {
    background: var(--grad); -webkit-background-clip: text; background-clip: text;
    -webkit-text-fill-color: transparent;
    filter: drop-shadow(0 0 26px var(--accent-glow));
  }
  .lede { font-size: 17px; line-height: 1.6; color: var(--fg-dim); margin-bottom: 34px; }
  .stats { display: flex; gap: 14px; }
  .stat {
    font-family: var(--mono); font-size: 18px; font-weight: 600; color: var(--accent);
    background: var(--bg-card); border: 1px solid var(--border); border-radius: 10px;
    padding: 11px 18px; white-space: nowrap;
  }

  /* ── 右侧界面截图 ───────────────────────────── */
  .shot {
    position: absolute; right: 64px; top: 100px;
    width: 548px; height: 362px; border-radius: 12px; overflow: hidden;
    border: 1px solid var(--border);
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.55), 0 0 46px rgba(88, 166, 255, 0.14);
  }
  .shot img { width: 100%; height: 100%; object-fit: cover; display: block; }

  /* ── 右下角品牌 ─────────────────────────────── */
  .brand {
    position: absolute; right: 64px; bottom: 42px; text-align: right; line-height: 1.5;
  }
  .brand .name {
    font-size: 24px; font-weight: 800; letter-spacing: -0.5px;
    background: var(--grad); -webkit-background-clip: text; background-clip: text;
    -webkit-text-fill-color: transparent;
  }
  .brand .repo { font-family: var(--mono); font-size: 13px; color: var(--fg-dim); }
</style>
</head>
<body>
  <div class="stage">
    <div class="col-left">
      <h1>快得离谱的<br /><span class="grad">Markdown 编辑器</span></h1>
      <p class="lede">对标 Typora · 为中文输入与大文档优化 · 安装包不到 5MB</p>
      <div class="stats">
        <span class="stat">220 ms/键</span>
        <span class="stat">17× 快</span>
        <span class="stat">0 云端</span>
      </div>
    </div>
    <div class="shot"><img id="editorShot" src="__SHOT_SRC__" alt="" /></div>
    <div class="brand">
      <div class="name">inkmark</div>
      <div class="repo">gitee.com/lian-haoxiong/inkmark</div>
    </div>
  </div>
</body>
</html>`

;(async () => {
  const { chromium } = loadPlaywright()
  const root = path.resolve(__dirname, '..', '..')
  const shotPath = path.join(root, 'site', 'public', 'assets', 'editor-dark.png')
  const outPath = path.join(root, 'site', 'public', 'assets', 'og.png')
  if (!fs.existsSync(shotPath)) throw new Error(`找不到截图素材：${shotPath}`)

  // 注意：setContent 的页面 origin 是 about:blank，Chromium 会拒绝加载 file:// 子资源
  // （图会碎成占位符）。所以把本地 PNG 直接内联成 data URI —— 也顺带保证离线自包含。
  const shotDataUri = 'data:image/png;base64,' + fs.readFileSync(shotPath).toString('base64')
  const html = OG_HTML.replace('__SHOT_SRC__', shotDataUri)

  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: W, height: H } })
    page.on('pageerror', (e) => console.error('pageerror:', e.message))
    await page.setContent(html, { waitUntil: 'networkidle' })
    // 本地 <img> 要真的 decode 完再截，否则截出来是空块；字体同理
    await page.evaluate(async () => {
      await document.fonts.ready
      const img = document.getElementById('editorShot')
      if (img && !img.complete) await img.decode().catch(() => {})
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
