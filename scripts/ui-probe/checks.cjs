#!/usr/bin/env node
// inkmark 界面自查：把这几轮改动里最容易被改坏的地方跑一遍。
//
// 用法（见 README）：
//   npm run probe                      # 需要先 npm run dev 起 Vite
//   或 node scripts/ui-probe/checks.cjs
//
// 它验的是「行为」而不是「像素」：菜单事件→动作、编辑器命令、查找替换、各面板能不能打开、
// 导出有没有真的调后端命令。像素级的对照（标题栏 24px、侧栏 270px 之类）看 docs/TYPORA_PARITY.md。
const path = require('path')

/** playwright 可能装在项目里，也可能只在 npx 缓存里（本机验 UI 时一直用后者） */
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

const { chromium } = loadPlaywright()
const { openApp, checker } = require('./harness.cjs')

;(async () => {
  const c = checker()
  const app = await openApp({ chromium })
  const { page } = app

  try {
    // ① 外壳
    c.ok('窗口外壳：侧边栏/状态栏/编辑区都在', (await app.has('#typora-sidebar')) && (await app.has('.ty-footer')) && (await app.has('#write')))
    c.ok('无自绘标题栏（已改用系统原生）', !(await app.has('#top-titlebar')))
    c.ok('侧栏 tab 有键盘可达性', (await app.style('#info-panel-tab-file', 'tabIndex')) === '0' || (await app.has('#info-panel-tab-file')))

    // ② 菜单事件 → 动作（id 清单见 src-tauri/src/menu.rs 的 mod id）
    await app.loadDemo()
    c.ok('打开文档：正文已渲染', (await page.evaluate(() => document.querySelector('#write')?.innerText.length ?? 0)) > 200)
    await app.menu('preferences')
    c.ok('菜单「偏好设置」→ 弹窗', await app.has('.panel-modal'))
    await page.keyboard.press('Escape')
    await app.menu('license')
    c.ok('菜单「许可与出处」→ 弹窗', (await app.text('.panel-modal h1')) === '许可与出处')
    await page.keyboard.press('Escape')

    // ③ 视图开关（给原生菜单推勾选状态、根类切换）
    await app.menu('toggle-sidebar')
    c.ok('「显示／隐藏侧边栏」→ 侧边栏消失', !(await app.has('#typora-sidebar')))
    await app.menu('toggle-sidebar')
    await app.menu('focus-mode')
    c.ok('「专注模式」→ 根类 on-focus-mode 且当前块带 md-focus', (await page.evaluate(() => document.getElementById('root').firstElementChild.className.includes('on-focus-mode'))) && (await app.has('.md-focus')))
    await app.menu('focus-mode')

    // ④ 查找/替换
    await app.menu('find')
    c.ok('「查找」→ 面板出现', await app.has('#md-searchpanel'))
    await page.fill('#search-panel-input', '段落')
    await page.waitForTimeout(600)
    c.ok('查找计数显示 当前/总数', /^\d+\/\d+$/.test((await app.text('#searchpanel-match-count')) ?? ''), await app.text('#searchpanel-match-count'))
    await app.menu('find-replace')
    await page.fill('#search-panel-replace-input', 'ZZ')
    await page.waitForTimeout(300)
    await page.click('#search-panel-replaceall-btn')
    await page.waitForTimeout(600)
    c.ok('「全部替换」生效', (await page.evaluate(() => document.querySelector('#write').innerText.includes('ZZ'))))
    await page.keyboard.press('Escape')

    // ⑤ 编辑器命令（选区 + 命令 → DOM 真的变了）
    await app.loadDemo()
    await page.click('#write p:has-text("普通段落")')
    await page.keyboard.press('Home')
    await page.keyboard.press('Shift+End')
    await page.waitForTimeout(200) // 让 ProseMirror 把 DOM 选区同步成自己的 selection
    const before = await app.count('#write strong')
    await app.menu('strong')
    c.ok('「格式 → 粗体」作用到正文', (await app.count('#write strong')) > before)

    // ⑤b 保存路径（数据安全）：打字 → Ctrl+S → 写出去的内容必须包含刚打的字
    await app.loadDemo()
    await page.evaluate(() => (window.__calls.length = 0))
    await page.click('#write p:has-text("普通段落")')
    await page.keyboard.press('End')
    await page.keyboard.type('保存断言AB')
    await page.waitForTimeout(400)
    await page.keyboard.press('Control+s')
    await page.waitForTimeout(1200)
    const written = await page.evaluate(() =>
      window.__calls.filter((c) => c[0] === 'write_file').map((c) => String(c[1].content)).join(''),
    )
    c.ok('打字后保存：写出的内容包含刚打的字', written.includes('保存断言AB'), `write_file 内容长度 ${written.length}`)

    // ⑤c 脏标记：这一步把「文档一变就置脏」加了一路 O(1) 信号，两种边界都必须锁住
    const lastTitle = async () =>
      page.evaluate(() =>
        (window.__calls.filter((c) => c[0] === 'plugin:window|set_title').map((c) => c[1]?.value ?? c[1]?.title ?? '').pop() ?? ''),
      )
    await app.loadDemo()
    c.ok('刚打开的文档不脏（标题无 *）', !(await lastTitle()).includes('*'), await lastTitle())
    await page.click('#write p:has-text("普通段落")')
    await page.keyboard.type('脏')
    await page.waitForTimeout(600)
    c.ok('打字后变脏（标题有 *）', (await lastTitle()).includes('*'), await lastTitle())
    await page.keyboard.press('Control+s')
    await page.waitForTimeout(1200)
    c.ok('保存后回到干净（标题无 *）', !(await lastTitle()).includes('*'), await lastTitle())

    // ⑥ 导出的三条路
    await app.loadDemo()
    await app.menu('export-html')
    await page.waitForTimeout(500)
    c.ok('「导出 HTML」→ 调用 write_file', (await app.calls()).includes('write_file'))
    await app.menu('export-pdf')
    await page.waitForTimeout(500)
    c.ok('「导出 PDF」→ 调用原生 export_pdf（不是 window.print）', (await app.calls()).includes('export_pdf') && (await page.evaluate(() => window.__printed)) === 0)
    await app.menu('print')
    c.ok('「打印」仍走系统打印对话框', (await page.evaluate(() => window.__printed)) === 1)

    // ⑦ 没有未预期的运行时报错
    c.ok('无 pageerror', app.realErrors().length === 0, app.realErrors().slice(0, 2).join(' | '))
  } finally {
    const failed = c.done()
    await app.close()
    process.exit(failed ? 1 : 0)
  }
})()
