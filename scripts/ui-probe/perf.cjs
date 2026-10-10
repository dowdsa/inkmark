#!/usr/bin/env node
// 打字性能基线：把 1MB 量级的文档喂进编辑器，量「连打 N 个字符」的耗时。
// 用途：验证「每键全量序列化 markdown」这个问题有没有被解决（改前改后各跑一次对比）。
// 用法：node scripts/ui-probe/perf.cjs [字符数]
const path = require('path')

function loadPlaywright() {
  const candidates = ['playwright']
  try {
    const { execSync } = require('child_process')
    const out = execSync('ls -d ~/.npm/_npx/*/node_modules 2>/dev/null || true').toString()
    for (const d of out.split('\n').filter(Boolean)) candidates.push(path.join(d, 'playwright'))
  } catch {}
  for (const c of candidates) {
    try { return require(c) } catch {}
  }
  throw new Error('没找到 playwright：npm i -D playwright')
}

const { chromium } = loadPlaywright()
const { openApp, demoDoc } = require('./harness.cjs')

// 把 demo 反复拼成 ~1MB（模拟 ROADMAP 里那个 1MB / 2.4 万行的负载）
function bigDoc(targetBytes = 1_000_000) {
  const one = demoDoc()
  return one.repeat(Math.ceil(targetBytes / one.length))
}

;(async () => {
  const chars = Number(process.argv[2] || 30)
  const text = bigDoc()
  // 图表开关默认开（Typora 行为）：1MB 文档里那 186 个 mermaid 围栏会先渲 186 张图、
  // 把首屏和按键测量全带偏 —— 这里测的是打字延迟，不是渲图，所以关掉它
  const app = await openApp({ chromium, docText: text, prefs: { 'inkmark.syntax.diagram.v2': '0' } })
  try {
    await app.loadDemo()
    const size = await app.page.evaluate(() => document.querySelector('#write')?.innerText.length ?? 0)
    await app.page.click('#write p:has-text("普通段落")')
    await app.page.keyboard.press('End')
    // 预热
    await app.page.keyboard.type('x'.repeat(3))
    await app.page.waitForTimeout(1500)

    // 用真实按键：合成 KeyboardEvent 不触发浏览器默认的文本插入，量不到编辑开销
    const t0 = Date.now()
    await app.page.keyboard.type('a'.repeat(chars), { delay: 0 })
    const ms = Date.now() - t0
    console.log(`文档正文 ${size} 字符 ≈ ${Math.round(size / 1024)}KB`)
    console.log(`连打 ${chars} 个字符总耗时 ${ms}ms（平均 ${(ms / chars).toFixed(1)}ms/键）`)
    console.log('（注意：这里量的是应用侧处理耗时，不含 CDP 往返；改前改后同一台机器对比才有意义）')
  } finally {
    await app.close()
  }
})()
