#!/usr/bin/env node
// 官网截图生成器：用探针那套（无头 Chromium + Tauri IPC 桩）拍**真实界面**，
// 产物给 site/ 用 —— 这样官网不需要任何外部图片素材，UI 改了重跑一次即可。
//
// 用法：npm run shots          （需要先 npm run dev）
// 输出：site/assets/editor-light.png、site/assets/editor-dark.png
const path = require('path')
const fs = require('fs')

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
  throw new Error('没找到 playwright')
}

const { chromium } = loadPlaywright()
const { openApp, demoDoc } = require('./harness.cjs')

/** 官网要展示的东西都打开：扩展语法 + 图表 + 侧栏大纲 */
const PREFS = {
  'inkmark.syntax.highlight': '1',
  'inkmark.syntax.subscript': '1',
  'inkmark.syntax.superscript': '1',
  'inkmark.syntax.math': '1',
  'inkmark.syntax.diagram.v2': '1',
}

const SHOTS = [
  { name: 'editor-light', theme: 'github' },
  { name: 'editor-dark', theme: 'night' },
]

;(async () => {
  const outDir = path.join(__dirname, '..', '..', 'site', 'assets')
  fs.mkdirSync(outDir, { recursive: true })
  // 用一份「官网友好」的示例文档：短、能同时展示标题/列表/表格/代码/公式/图表
  const doc = demoDoc()

  for (const shot of SHOTS) {
    const app = await openApp({
      chromium,
      docText: doc,
      prefs: { ...PREFS, 'inkmark.theme': shot.theme },
    })
    try {
      await app.loadDemo()
      await app.menu('show-outline') // 侧栏切到大纲：截图看起来更完整
      // 等图表与公式渲染完（异步）
      await app.page.waitForSelector('.mermaid-diagram svg', { timeout: 8000 }).catch(() => {})
      await app.page.waitForSelector('.math-inline .katex', { timeout: 8000 }).catch(() => {})
      // 镜头对准信息最密的一段：代码块 + 扩展语法（高亮/上下标/公式）+ mermaid 图
      await app.page.evaluate(() => {
        document.querySelector('.mermaid-diagram')?.scrollIntoView({ block: 'center' })
      })
      await app.page.waitForTimeout(700)
      const file = path.join(outDir, `${shot.name}.png`)
      await app.page.screenshot({ path: file })
      console.log(`✓ ${path.relative(process.cwd(), file)}`)
    } finally {
      await app.close()
    }
  }
})()
