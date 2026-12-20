/**
 * 官网截图生成器：用一份**专门设计的展示文档**拍界面 —— 不是 demo.md（那是给断言用的）。
 * 产物给 site/ 官网用，UI 改了重跑一次即可。
 *
 * 用法：npm run shots          （需要先 npm run dev）
 * 输出：site/public/assets/editor-light.png、site/public/assets/editor-dark.png
 */
const path = require('path')
const fs = require('fs')

function loadPlaywright() {
  const candidates = ['playwright']
  try {
    const { execSync } = require('child_process')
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

/**
 * 展示文档：不是功能测试清单，是一篇看起来像「有人在认真写」的文章。
 * 顺手覆盖：标题层级 / 行内元素 / 引用 / 代码块 / 列表+任务 / 表格 / 公式 / mermaid。
 * 一次拍完刚好满屏，不多不少。
 */
const SHOWCASE = `# Markdown 写作指南

简洁优雅的所见即所得编辑体验。*斜体*、**粗体**、~~删除线~~、\`行内代码\`、[链接](https://example.com) 随手可用，打上闭合符号即时生效。

## 代码高亮

\`\`\`rust
fn main() {
    let greeting = "你好，inkmark";
    println!("{greeting}");
}
\`\`\`

## 任务清单

- [x] 完成基本排版
- [x] 代码块语法高亮
- [ ] 补充数学公式

> 引用块适合放重要的提示或引文，左侧竖线让它在正文里一眼可辨。

## 数据表格

| 功能 | 状态 | 快捷键 |
|------|:---:|--------|
| 所见即所得 | ✅ | — |
| 源码模式 | ✅ | Ctrl+/ |
| 快速打开 | ✅ | Ctrl+P |

## 公式与图表

质能方程 $E = mc^2$ 展示行内公式渲染效果。

\`\`\`mermaid
graph LR
  A[开始] --> B{条件判断}
  B -->|是| C[执行]
  B -->|否| D[跳过]
  C --> E[结束]
  D --> E
\`\`\`
`

const PREFS = {
  'inkmark.syntax.highlight': '1',
  'inkmark.syntax.math': '1',
  'inkmark.syntax.diagram.v2': '1',
}

const SHOTS = [
  { name: 'editor-light', theme: 'github' },
  { name: 'editor-dark', theme: 'night' },
]

;(async () => {
  const outDir = path.join(__dirname, '..', '..', 'site', 'public', 'assets')
  fs.mkdirSync(outDir, { recursive: true })

  for (const shot of SHOTS) {
    const app = await openApp({
      chromium,
      docText: SHOWCASE,
      viewport: { width: 1280, height: 832 }, // 16:10.4，截出来比例好看
      prefs: { ...PREFS, 'inkmark.theme': shot.theme },
    })
    try {
      await app.loadDemo()
      await app.menu('show-outline')
      await app.page.waitForSelector('.mermaid-diagram svg', { timeout: 8000 }).catch(() => {})
      await app.page.waitForSelector('.math-inline .katex', { timeout: 8000 }).catch(() => {})
      // 镜头对准文档中间：标题+代码+列表可见，表格/公式/图表也在
      await app.page.evaluate(() => {
        document.querySelector('#write')?.scrollTo({ top: 0 })
      })
      await app.page.waitForTimeout(600)
      const file = path.join(outDir, `${shot.name}.png`)
      await app.page.screenshot({ path: file })
      console.log(`✓ ${path.relative(process.cwd(), file)}`)
    } finally {
      await app.close()
    }
  }
})()

// openApp 的本地包装（harness 里那个 viewport 参数要传进去）
async function openApp({ chromium, docText, viewport, prefs }) {
  const { openApp: harnessOpenApp } = require('./harness.cjs')
  return harnessOpenApp({ chromium, docText, viewport, prefs })
}
