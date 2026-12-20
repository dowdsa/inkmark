/**
 * 官网产品演示视频录制器：在无头 Chromium 里用 Tauri IPC 打桩跑真实界面，
 * Playwright recordVideo 录 webm 原片（/tmp），再用 Remotion 自带 ffmpeg 转成
 * H.264 mp4 交付到 site/public/assets/。
 *
 * 用法：npm run dev                （另开终端先起 Vite，1420）
 *       node scripts/ui-probe/record-demo.cjs
 * 输出：site/public/assets/demo.mp4（1280×800，18–25 秒，<2MB）、site/public/assets/demo-poster.jpg
 *
 * 内容编排（固定顺序，见逐段注释）：
 *   1 打开文档 → 停，看清排版
 *   2 中文段落末尾逐字连续输入（程序化逐键输入，不是输入法组合，画面不出现相关字样）
 *   3 停在渲染出的 mermaid 图上（原本想拍「点图改一行让图重渲」，实测落不进 CodeMirror，见第 3 段注释）
 *   4 平滑滚到表格/列表
 *   5 切深色主题 → 停留 → 切回浅色
 *
 * 头几秒是白屏（页面加载），转码时按 offset.txt 记录的时刻裁掉。
 * 诚实性：第 2 步是 keyboard.type 的逐字输入，不宣称任何输入法能力。
 */
const path = require('path')
const fs = require('fs')
const { execSync } = require('child_process')
const { stubScript } = require('./harness.cjs')

function loadPlaywright() {
  const candidates = ['playwright']
  try {
    const out = execSync('ls -d ~/.npm/_npx/*/node_modules 2>/dev/null || true').toString()
    for (const d of out.split('\n').filter(Boolean)) candidates.push(path.join(d, 'playwright'))
  } catch {}
  for (const c of candidates) {
    try {
      return require(c)
    } catch {}
  }
  throw new Error('没找到 playwright')
}

const { chromium } = loadPlaywright()

const W = 1280
const H = 800
const RAW_DIR = '/tmp/demo-raw'
const URL = 'http://localhost:1420/'

/**
 * 演示文档：刻意不用 demo.md（标题区太大，图表要滚出屏幕）。
 * 首屏（1280×800）要求：标题 + 代码块 + mermaid 渲染图 + 打字目标段落都在；
 * 表格/列表放在稍下方，供第 4 步滚动展示。
 *
 * 布局约束（实测出来的）：**打字的段落必须排在 mermaid 块之后**。
 * 点图进入编辑的实现（syntaxExtensions.ts 的 mermaidDeco）闭包捕获了创建装饰时的
 * nodeStart，增量重扫只重建「变更区间里的」mermaid 装饰——若先在它前面打字，
 * 捕获位置整体偏移，点图会静默选错块（应用侧问题，本脚本不改源码，只避开）。
 */
const DOC = `# Inkmark

一款对标 Typora 的桌面 Markdown 编辑器。标题、列表、表格、代码，都在写作的流里实时呈现，不需要左右分屏。

\`\`\`rust
fn main() {
    let name = "inkmark";
    println!("你好，{name}");
}
\`\`\`

## 工作流

\`\`\`mermaid
graph LR
  A[开始] --> B{条件判断}
  B -->|是| C[执行]
  B -->|否| D[跳过]
  C --> E[结束]
  D --> E
\`\`\`

流程图渲染在代码块正下方，点一下图就能回到源码继续改。从纯文本到图表，inkmark 想把写作这件事做得干净利落。

## 功能一览

- [x] 所见即所得编辑
- [x] 源码模式
- [ ] 大纲面板

| 功能 | 状态 | 快捷键 |
|------|:---:|--------|
| 导出 HTML | 已完成 | — |
| 导出 PDF | 已完成 | — |
| 快速打开 | 已完成 | Ctrl+P |
`

const PREFS = {
  'inkmark.syntax.highlight': '1',
  'inkmark.syntax.diagram.v2': '1',
}

const TYPED_TEXT = '中文输入与大文档性能，是我们最在意的两件事。'
const TYPED_PARA = '干净利落' // 打字目标段落特征词（mermaid 图下方那段）

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

;(async () => {
  if (!fs.existsSync(RAW_DIR)) fs.mkdirSync(RAW_DIR, { recursive: true })
  const browser = await chromium.launch()
  const page = await browser.newPage({
    viewport: { width: W, height: H },
    recordVideo: { dir: RAW_DIR, size: { width: W, height: H } },
  })
  const t0 = Date.now() // 视频从 page 创建那一刻开始录，所以墙钟也从这里起算
  // 从这里到 goto 之间只允许 addInitScript 这类本地 await；中间插进真实等待会让
  // 「墙钟 - 白屏偏移」和原片时长对不上，转码拉伸就算错。
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e.message).slice(0, 200)))
  await page.addInitScript(stubScript({ docText: DOC, prefs: PREFS }))

  try {
    await page.goto(URL, { waitUntil: 'networkidle' })
    await page.waitForTimeout(700)
    // 坑（README 里写过）：桩的 listen 注册是 async 的，轮询 __evtId 非空再发菜单事件
    await page.waitForFunction(() => Object.keys(window.__evtId ?? {}).length > 0, null, { timeout: 10000 })

    // ── 1. 打开文档（走「最近文件」这条路，等价于打开文件）──
    await page.evaluate((p) => window.__menu(`recent:${p}`), '/tmp/demo-record.md')
    await page.waitForSelector('#write .ProseMirror', { timeout: 10000 })
    // 等正文渲染 + mermaid 首渲完成（首渲要动态 import mermaid，可能好几秒）
    await page.waitForSelector('.mermaid-diagram svg', { timeout: 15000 })
    await page.waitForTimeout(800)
    const loadDone = (Date.now() - t0) / 1000
    fs.writeFileSync(path.join(RAW_DIR, 'offset.txt'), loadDone.toFixed(2))
    console.log(`· 文档与首屏渲染完成 @ ${loadDone.toFixed(2)}s（转码裁掉这段白屏）`)

    await sleep(2000) // 让观众看清排版

    // ── 2. 中文段落末尾逐字输入 ──
    const para = page.locator(`#write .ProseMirror > p`, { hasText: TYPED_PARA }).first()
    // 精确落到段落末尾：取该段最后一个文本 client rect 的右端
    const end = await para.evaluate((el) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      const rects = range.getClientRects()
      const r = rects.at(-1) ?? rects[0]
      return { x: Math.min(r.right + 2, window.innerWidth - 4), y: r.top + r.height / 2 }
    })
    await page.mouse.click(end.x, end.y)
    await sleep(400)
    await page.keyboard.type(TYPED_TEXT, { delay: 75 }) // 逐字出现，看得见在打字
    await sleep(1500)

    // ── 3. 停在渲染出的 mermaid 图上 ──
    // 原本这一拍想拍「点图进代码 → 改一行 → 图重渲」，但实测点图能选中代码块（.selected 生效），
    // 再点第二下想把光标送进 CodeMirror 时 NodeSelection 就被取消、输入落不进去。
    // 那是应用侧的事（见 AGENTS.md 6.5.4），不为一个宣传片镜头改编辑器行为，所以只拍「图已经渲染出来」。
    await page.locator('.mermaid-diagram').first().scrollIntoViewIfNeeded()
    await sleep(2600)

    // ── 4. 滚到表格/列表 ──
    await page.evaluate(() => {
      document.querySelector('#write table')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    })
    await sleep(1200) // 平滑滚动动画 + 停留
    await sleep(1500)

    // ── 5. 深色 → 停留 → 浅色 ──
    await page.evaluate(() => window.__menu('theme:night'))
    await sleep(600)
    await sleep(2200)
    await page.evaluate(() => window.__menu('theme:github'))
    await sleep(600)
    // 把鼠标挪到正文右侧空白留白处，别停在文字/按钮上
    await page.mouse.move(W - 40, 20)
    await sleep(1800)
  } finally {
    const wall = (Date.now() - t0) / 1000
    fs.writeFileSync(path.join(RAW_DIR, 'wall.txt'), wall.toFixed(2))
    console.log(`· 墙钟总时长 ${wall.toFixed(2)}s`)
    // **坑（实测踩过）**：直接 browser.close() 会把视频尾部丢掉 —— 第一次录的时候
    // 原片 13.88s / 墙钟 18.04s，缺的正好是最后 4 秒，主题切换那一拍整段没录上。
    // 必须先 page.close() 让视频流 flush，再等 video.path() 落盘，最后才关 browser。
    const video = page.video()
    await page.close()
    const raw = await video.path()
    await browser.close()
    fs.copyFileSync(raw, path.join(RAW_DIR, 'demo.webm'))
    console.log(`· 原片：${path.join(RAW_DIR, 'demo.webm')}`)
    transcode()
  }

  const realErrors = errors.filter((e) => !e.includes('unregisterListener'))
  if (realErrors.length) console.log('· 页面报错：', realErrors.slice(0, 3))
})()

/**
 * 转码：原片 → site/public/assets/demo.mp4 + demo-poster.jpg。
 *
 * 原片没有时长头（Playwright 的 webm 常态），得数帧算：videoDur = 帧数 / 25。
 * 白屏偏移是按**墙钟**记的，要换算成视频时间：ss = offset × videoDur / wall。
 * 系统 ffmpeg 在 PATH 里（Remotion 自带的 CLI 透传不接受 -filter 复合参数，别用那条）。
 */
function transcode() {
  const RAW = path.join(RAW_DIR, 'demo.webm')
  const OUT = path.resolve(__dirname, '../../site/public/assets')
  const wall = parseFloat(fs.readFileSync(path.join(RAW_DIR, 'wall.txt'), 'utf8'))
  const offset = parseFloat(fs.readFileSync(path.join(RAW_DIR, 'offset.txt'), 'utf8'))
  const frames = Number(
    execSync(`ffprobe -v error -select_streams v -count_frames -show_entries stream=nb_read_frames -of csv=p=0 ${RAW}`)
      .toString()
      .trim(),
  )
  const dur = frames / 25
  const ss = (offset * dur) / wall
  console.log(`· 原片 ${frames} 帧 = ${dur.toFixed(2)}s（墙钟 ${wall}s），裁掉前 ${ss.toFixed(2)}s 白屏`)

  execSync(
    `ffmpeg -y -v error -ss ${ss.toFixed(4)} -i ${RAW} -c:v libx264 -crf 28 -preset slow ` +
      `-pix_fmt yuv420p -movflags +faststart ${OUT}/demo.mp4`,
    { stdio: 'inherit' },
  )
  // poster 取成片第 1 秒：文档已渲染完、还没开始打字，是最能说明问题的一屏
  execSync(`ffmpeg -y -v error -ss 1 -i ${OUT}/demo.mp4 -frames:v 1 -q:v 24 ${OUT}/demo-poster.jpg`)
  const size = (fs.statSync(`${OUT}/demo.mp4`).size / 1024).toFixed(0)
  console.log(`· 成片 ${OUT}/demo.mp4（${size} KB，${(dur - ss).toFixed(1)}s）+ demo-poster.jpg`)
}
