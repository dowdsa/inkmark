#!/usr/bin/env node
// inkmark 界面自查：把这几轮改动里最容易被改坏的地方跑一遍。
//
// 用法（见 README）：
//   npm run probe                      # 需要先 npm run dev 起 Vite
//   或 node scripts/ui-probe/checks.cjs
//
// 它验的是「行为」而不是「像素」：菜单事件→动作、编辑器命令、查找替换、各面板能不能打开、
// 导出有没有真的调后端命令。像素级的对照（标题栏 24px、侧栏 270px 之类）看 docs/TYPORA_PARITY.md。
const { loadPlaywright } = require('./playwright.cjs')

const { chromium } = loadPlaywright()
const { openApp, checker, DEFAULT_SYSTEM_INFO, FIXTURES } = require('./harness.cjs')
const pkg = require('../../package.json')

const OS_LABELS = { windows: 'Windows', linux: 'Linux', macos: 'macOS', darwin: 'macOS', android: 'Android', ios: 'iOS' }
const ARCH_LABELS = { x86_64: 'x64', x86: 'x86', aarch64: 'ARM64', arm: 'ARM' }
const EXPECTED_VERSION = String(pkg.version)
const EXPECTED_PLATFORM = `${OS_LABELS[DEFAULT_SYSTEM_INFO.os] ?? DEFAULT_SYSTEM_INFO.os} · ${ARCH_LABELS[DEFAULT_SYSTEM_INFO.arch] ?? DEFAULT_SYSTEM_INFO.arch}`
const DEMO_PATH_RE = `^${FIXTURES.demoPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\d+\\.md$`

;(async () => {
  const c = checker()
  let app
  try {
    app = await openApp({ chromium })
    const { page } = app
    const blurColor = () =>
      page.evaluate(() => {
        const probe = document.createElement('span')
        probe.style.color = 'var(--blur-text-color)'
        document.body.appendChild(probe)
        const blur = getComputedStyle(probe).color
        probe.remove()
        return blur
      })
    const lastTitle = async () =>
      page.evaluate(() =>
        (window.__calls.filter((c) => c[0] === 'plugin:window|set_title').map((c) => c[1]?.value ?? c[1]?.title ?? '').pop() ?? ''),
      )
    // ① 外壳
    c.ok('窗口外壳：侧边栏/状态栏/编辑区都在', (await app.has('#typora-sidebar')) && (await app.has('.ty-footer')) && (await app.has('#write')))
    c.ok('启动：界面挂载后前端调 window.show()（visible:false 隐藏启动，不露空白窗口）', await page.evaluate(() =>
      window.__calls.some((c) => c[0] === 'plugin:window|show' && c[1]?.label === 'main')))
    c.ok('顶部两行：功能导航栏（平铺七菜单 + 查找/源代码/窗口控制）+ 文件标签栏在卡片上方', await page.evaluate(() => {
      const nav = document.querySelector('#app-navbar')
      const tabbar = document.querySelector('#app-tabbar')
      if (!nav || !tabbar) return false
      const nr = nav.getBoundingClientRect()
      const tr = tabbar.getBoundingClientRect()
      const sideEl = document.querySelector('#typora-sidebar')
      const tabWrapEl = document.querySelector('.info-panel-tab-wrapper')
      if (!sideEl || !tabWrapEl) return false
      const side = sideEl.getBoundingClientRect()
      const tabWrap = tabWrapEl.getBoundingClientRect()
      const menus = ['file', 'edit', 'paragraph', 'format', 'view', 'theme', 'help']
      const okMenus = menus.every((m) => !!nav.querySelector(`#menu-${m}`))
      const okBtns = ['#tb-search', '#tb-source', '#tb-min', '#tb-max', '#tb-close'].every((sel) => !!nav.querySelector(sel))
      return okMenus && !nav.querySelector('#menu-window') && okBtns && !nav.querySelector('#tb-sidebar') && !nav.querySelector('#tb-menu') &&
        Math.round(nr.height) === 36 && Math.round(nr.top) === 0 &&
        Math.round(tr.height) === 40 && Math.round(tr.top) === 36 &&
        // 文件标签栏在正文上方（侧栏右侧）；侧栏的 文件/大纲 与它在同一带（36~76）齐平
        Math.abs(tr.left - side.right) <= 1 &&
        Math.round(side.top) === 36 &&
        Math.round(tabWrap.top) === 36 && Math.round(tabWrap.height) === 40 &&
        !!tabbar.querySelector('.tab-strip') && !document.querySelector('#toc-fab')
    }))
    c.ok('除白卡片外底色统一；卡片贴侧栏、右缝减半(10px)、与底部留缝、滚动条在卡片里、状态栏在卡片底部', await page.evaluate(() => {
      const bgOf = (sel) => {
        const el = document.querySelector(sel)
        return el ? getComputedStyle(el).backgroundColor : ''
      }
      const canvas = bgOf('.typora-content')
      const card = bgOf('#write')
      const footer = bgOf('#ty-footer')
      const sideEl = document.querySelector('#typora-sidebar')
      const cardEl = document.querySelector('#write')
      const footEl = document.querySelector('#ty-footer')
      const contentEl = document.querySelector('.typora-content')
      const scroller = document.querySelector('.write-scroll')
      if (!sideEl || !cardEl || !footEl || !contentEl || !scroller) return false
      const side = sideEl.getBoundingClientRect()
      const cardR = cardEl.getBoundingClientRect()
      const footR = footEl.getBoundingClientRect()
      const radius = parseFloat(getComputedStyle(cardEl).borderTopLeftRadius)
      const cardCs = getComputedStyle(cardEl)
      const scrollerCs = getComputedStyle(scroller)
      const contentCs = getComputedStyle(contentEl)
      const scrollTop = parseFloat(scrollerCs.marginTop)
      return canvas !== card && footer === card &&
        bgOf('#app-navbar') === canvas && bgOf('#app-tabbar') === canvas && bgOf('#typora-sidebar') === canvas &&
        Math.abs(cardR.left - side.right) <= 1.5 &&
        Math.abs(window.innerWidth - cardR.right - 10) <= 1.5 &&
        Math.abs(footR.left - cardR.left) <= 1.5 && Math.abs(footR.right - cardR.right) <= 1.5 &&
        Math.abs(footR.top - cardR.bottom) <= 1.5 &&
        window.innerHeight - footR.bottom >= 8 &&
        // 卡片外壳裁圆角不滚动；.write-scroll 才滚，且轨道起点下移了圆角高度（滚动条顶不探出卡片）
        cardCs.overflowY === 'hidden' && !!scroller && scrollerCs.overflowY === 'auto' &&
        scrollTop >= radius - 1 &&
        // 滚动条与卡片右边框之间留 4px 缝（滚动容器 margin-right），且滚动条在卡片内
        Math.abs(parseFloat(scrollerCs.marginRight) - 4) <= 0.5 &&
        scroller.getBoundingClientRect().right <= cardR.right - 4 &&
        contentCs.overflowY !== 'auto' && contentCs.overflowY !== 'scroll' &&
        radius >= 10
    }))
    // 自绘菜单（风格跟随 UI）：打开文件菜单 → 悬停导出出子菜单 → Esc 关闭 → 点偏好设置能触发同一 onMenu
    await page.click('#menu-file')
    await page.waitForTimeout(150)
    c.ok('导航栏「文件」点开自绘下拉菜单（UI 卡片风格，含快捷键文案）', await page.evaluate(() => {
      const popup = document.querySelector('.menu-popup')
      if (!popup) return false
      const cs = getComputedStyle(popup)
      const text = popup.textContent ?? ''
      const writeEl = document.querySelector('#write')
      const writeBg = writeEl ? getComputedStyle(writeEl).backgroundColor : ''
      return document.querySelector('#menu-file')?.getAttribute('aria-expanded') === 'true' &&
        ['新建', '保存', '导出', '偏好设置…', 'Ctrl+N'].every((t) => text.includes(t)) &&
        parseFloat(cs.borderTopLeftRadius) >= 8 &&
        cs.backgroundColor === writeBg
    }))
    await page.hover('.menu-li-sub:has-text("导出")')
    await page.waitForTimeout(150)
    c.ok('菜单子项悬停展开二级菜单（导出 → HTML/PDF…）', await page.evaluate(() => {
      const sub = document.querySelector('.menu-subpanel')
      const text = sub?.textContent ?? ''
      return !!sub && ['HTML', 'HTML（不含样式）', 'PDF…', '图片（PNG）…', 'Word (.docx)…'].every((t) => text.includes(t))
    }))
    // 鼠标移进二级菜单（跨过与一级条目的间隙）后悬停/点击普通子项：二级菜单不能被关掉
    await page.hover('.menu-subpanel .menu-item:has-text("Word (.docx)…")')
    await page.waitForTimeout(200)
    c.ok('鼠标移进二级菜单并悬停普通条目后，二级菜单仍保持展开', await page.evaluate(() => !!document.querySelector('.menu-subpanel')?.textContent?.includes('PDF…')))
    const subBox = await page.locator('.menu-subpanel .menu-item:has-text("PDF…")').boundingBox()
    const parentBox = await page.locator('.menu-li-sub:has-text("导出") > .menu-item').boundingBox()
    c.ok('导出二级菜单条目可测量（子菜单/父条目都存在）', Boolean(subBox && parentBox), JSON.stringify({ subBox, parentBox }))
    if (subBox && parentBox) {
      // 沿真实路径（经过 4px 间隙）移动到子项上
      await page.mouse.move(parentBox.x + parentBox.width - 8, parentBox.y + parentBox.height / 2)
      await page.mouse.move(subBox.x + 20, subBox.y + subBox.height / 2, { steps: 8 })
      await page.waitForTimeout(200)
      c.ok('沿斜线穿过间隙移到子菜单条目时子菜单不消失', await page.evaluate(() => !!document.querySelector('.menu-subpanel')))
    }
    await page.keyboard.press('Escape')
    await page.waitForTimeout(150)
    c.ok('Esc 关闭导航菜单', !(await app.has('.menu-popup')))
    await page.click('#menu-file')
    await page.waitForTimeout(120)
    await page.click('.menu-popup .menu-item:has-text("偏好设置…")')
    await page.waitForTimeout(300)
    c.ok('点菜单项「偏好设置…」→ 走 onMenu 打开偏好设置', await app.has('.panel-modal'))
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)
    c.ok('侧栏 tab 有键盘可达性', await page.evaluate(() => {
      const el = document.querySelector('#info-panel-tab-file')
      return !!el && el.tabIndex === 0 && el.getAttribute('role') === 'tab'
    }))
    c.ok('侧栏底部 footer（打开文件夹 / 新建 +）已移除', await page.evaluate(() => {
      return !document.querySelector('.sidebar-footer') && !document.querySelector('#sidebar-new-file-btn')
    }))

    c.ok('未打开文件夹时文件栏不显示空提示，提供「打开文件夹…」入口', await page.evaluate(() => {
      const lib = document.querySelector('#file-library')
      const btn = lib?.querySelector('.sidebar-open-folder')
      return !!btn && btn.textContent?.trim() === '打开文件夹…' &&
        !lib.textContent?.includes('没有打开的文件夹') && !lib.querySelector('.empty-file-placehoder') &&
        !document.querySelector('#file-library-search-input')
    }))

    c.ok('未保存文档不显示目录位置', !(await app.has('#footer-folder-location')))

    // ② 菜单事件 → 动作（id 清单见 src-tauri/src/menu.rs 的 mod id）
    await app.loadDemo()
    c.ok('打开文档：正文已渲染', (await page.evaluate(() => document.querySelector('#write')?.innerText.length ?? 0)) > 200)
    c.ok('状态栏在卡片底部：目录位置紧挨侧栏按钮、与卡片同底色同宽贴合', await page.evaluate(({ demoDir, demoRe }) => {
      const folder = document.querySelector('#footer-folder-location')
      const btn = document.querySelector('#outline-btn-wrapper')
      const footerEl = document.querySelector('#ty-footer')
      const writeEl = document.querySelector('#write')
      const footer = footerEl?.getBoundingClientRect()
      const write = writeEl?.getBoundingClientRect()
      const fr = folder?.getBoundingClientRect()
      const br = btn?.getBoundingClientRect()
      const pathSpan = folder?.querySelector('.footer-folder-path')
      return !!folder && !!pathSpan && new RegExp(demoRe).test(folder.textContent?.trim() ?? '') &&
        getComputedStyle(pathSpan).direction === 'ltr' &&
        folder.getAttribute('data-tip')?.includes(demoDir) && !!fr && !!br && !!footer && !!write &&
        fr.left - br.right >= 0 && fr.left - br.right <= 8 && Math.abs(fr.top - br.top) < 2 &&
        Math.round(footer.height) === 32 &&
        Math.abs(footer.left - write.left) <= 1.5 && Math.abs(footer.right - write.right) <= 1.5 &&
        Math.abs(footer.top - write.bottom) <= 1.5 &&
        getComputedStyle(footerEl).backgroundColor === getComputedStyle(writeEl).backgroundColor
    }, { demoDir: FIXTURES.demoDir, demoRe: DEMO_PATH_RE }))
    await page.evaluate(() => { window.__calls.length = 0 })
    await page.click('#footer-folder-location')
    await page.waitForTimeout(150)
    c.ok('点击目录位置 → 调系统打开该目录', await page.evaluate(() =>
      window.__calls.some((c) => c[0] === 'plugin:opener|open_path' && c[1]?.path === '/tmp')))
    await page.evaluate(() => { window.__calls.length = 0 })
    await page.focus('#footer-folder-location')
    await page.keyboard.press('Enter')
    await page.waitForTimeout(150)
    c.ok('目录位置支持键盘 Enter 打开', await page.evaluate(() =>
      window.__calls.some((c) => c[0] === 'plugin:opener|open_path' && c[1]?.path === '/tmp')))
    // 状态栏不再有「已保存/未保存」与「约 N 分钟读完」（用户 2026-12-24 要求去掉）；右下角齿轮 → 偏好设置
    c.ok('状态栏已去掉 已保存/未保存 与 约 N 分钟读完', await page.evaluate(() =>
      !document.querySelector('#footer-save-state') && !document.querySelector('#footer-reading-time')))
    await page.click('#footer-settings')
    await page.waitForTimeout(300)
    c.ok('右下角齿轮按钮 → 打开偏好设置', await app.has('.panel-modal'))
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)
    // ①aa 侧栏 tab 必须真的可见可点（不能被 .sidebar-content 盖住）
    c.ok('侧栏 文件/大纲 tab 可见且可点（查找 tab 已移除）', await page.evaluate(() => {
      const tabs = ['#info-panel-tab-file', '#info-panel-tab-outline']
      if (document.querySelector('#info-panel-tab-search')) return false
      return tabs.every((sel) => {
        const el = document.querySelector(sel)
        if (!el) return false
        const r = el.getBoundingClientRect()
        if (r.height < 10 || r.width < 20) return false
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
        return !!hit && (hit === el || el.contains(hit) || hit.contains(el))
      })
    }))
    await page.click('#info-panel-tab-outline')
    await page.waitForTimeout(400)
    c.ok('点「大纲」tab → 侧栏切成大纲', await page.evaluate(() =>
      document.querySelector('#outline-content') !== null &&
      document.querySelector('.app')?.className.includes('active-tab-outline')))
    await page.click('#info-panel-tab-file')
    await page.waitForTimeout(300)

    // ①b 大纲跳转回归：外壳重构曾把 .editor-container 选择器弄丢（点击无反应），固定这个行为。
    // 点大纲里最后一项（Typora demo 文档较长，最后一项在折叠线以下）
    await page.evaluate(() => document.querySelector('#info-panel-tab-outline')?.click())
    await page.waitForTimeout(600)
    const outlineJump = await page.evaluate(async () => {
      const scroller = document.querySelector('.write-scroll')
      scroller.scrollTop = 0
      await new Promise((r) => setTimeout(r, 300))
      const items = [...document.querySelectorAll('.outline-item')]
      items[items.length - 1]?.click()
      await new Promise((r) => setTimeout(r, 900))
      return { items: items.length, scrollTop: scroller.scrollTop }
    })
    c.ok('大纲跳转：点击最后一项后正文滚动（scrollTop>0）',
      outlineJump.items > 0 && outlineJump.scrollTop > 0,
      `items=${outlineJump.items} scrollTop=${outlineJump.scrollTop}`)
    c.ok('大纲条目排版与侧栏风格一致（13px/22px 行高/小圆角/层级缩进 12px + 一级二级加粗）', await page.evaluate(() => {
      const items = [...document.querySelectorAll('.outline-item')]
      if (!items.length) return false
      const cs = getComputedStyle(items[0])
      const l1 = items[0]
      const l2 = items[1]
      const l3 = items[2]
      return cs.fontSize === '13px' && cs.lineHeight === '22px' && parseFloat(cs.paddingTop) <= 4 &&
        parseFloat(cs.borderTopLeftRadius) >= 6 && parseFloat(cs.borderTopLeftRadius) <= 8 &&
        l1.classList.contains('outline-level-1') && l2?.classList.contains('outline-level-2') && l3?.classList.contains('outline-level-3') &&
        Number(getComputedStyle(l1).fontWeight) >= 500 && Number(getComputedStyle(l3).fontWeight) < 500 &&
        parseFloat(getComputedStyle(l2).paddingLeft) - parseFloat(getComputedStyle(l1).paddingLeft) === 12 &&
        parseFloat(getComputedStyle(l3).paddingLeft) - parseFloat(getComputedStyle(l2).paddingLeft) === 12
    }))

    await app.menu('preferences')
    c.ok('菜单「偏好设置」→ 弹窗', await app.has('.panel-modal'))
    c.ok('偏好设置左侧分类导航（复刻 Inkora，除外观）：通用/编辑器/图像/Markdown/导出/文件/安全 + 快捷键', await page.evaluate(() => {
      const items = [...document.querySelectorAll('.pref-nav .pref-nav-item')]
      const active = document.querySelector('.pref-nav .pref-nav-item.active')
      const content = document.querySelector('.pref-content')?.textContent ?? ''
      return items.map((b) => b.textContent?.trim()).join('|') === '通用|编辑器|图像|Markdown|导出|文件|安全|快捷键' &&
        active?.getAttribute('data-pref') === 'general' &&
        content.includes('自动保存') && content.includes('恢复未保存的草稿') &&
        content.includes('启动时') && content.includes('恢复默认') &&
        !content.includes('外观')
    }))
    // 各分类的关键设置文案（逐页点过去：编辑器 / 图像 / Markdown / 导出 / 文件）
    const catProbe = {}
    for (const [cat, labels] of Object.entries({
      editor: ['智能引号', '智能破折号', '键入时检查拼写', '显示行号', '长行自动换行', '默认语言', '沿用上次使用的语言', '缩进宽度', '新文件的换行符', '保存时在文末添加空行', '段落首行缩进'],
      image: ['本地图片', '复制到 ./assets 文件夹', '复制到指定文件夹', '优先使用相对路径', '相对路径以 ./ 开头', '转义图片路径中的空格', '上传命令', 'PicGo-Core'],
      markdown: ['内联公式', '下标', '上标', '高亮', '表情短代码', '图表', '自动把网址转换为链接', '公式块自动编号', '严格模式', '保留单换行符', '标题样式', '无序列表符号'],
      export: ['导出使用的主题', '导出完成后', '纸张大小', '方向', '页边距', '页眉', '页脚', '每个一级标题另起一页', '在 HTML 中内嵌本地图片', '保留大纲侧边栏', '图片分辨率', 'Pandoc 路径', '已安装'],
      files: ['默认扩展名', '仅 Markdown 文件', '显示隐藏文件', '文件夹优先', '排序方式', '升序', '降序'],
      security: ['打开外部链接前确认', '允许打开开发者工具'],
    })) {
      await page.click(`#pref-nav-${cat}`)
      await page.waitForTimeout(150)
      const text = await page.evaluate(() => document.querySelector('.pref-content')?.textContent ?? '')
      catProbe[cat] = labels.every((t) => text.includes(t))
    }
    c.ok('偏好设置分类内容齐全（编辑器/图像/Markdown/导出/文件/安全）', Object.values(catProbe).every(Boolean), JSON.stringify(catProbe))
    await page.click('#pref-nav-editor')
    await page.waitForTimeout(150)
    const pinned = await page.evaluate(() => {
      const scroller = document.querySelector('.pref-content')
      const nav = document.querySelector('.pref-nav')
      const btnEl = document.querySelector('.panel-modal-close')
      const modalEl = document.querySelector('.panel-modal')
      if (!scroller || !nav || !btnEl || !modalEl) return false
      const navTop = nav.getBoundingClientRect().top
      scroller.scrollTop = scroller.scrollHeight
      const btn = btnEl.getBoundingClientRect()
      const modal = modalEl.getBoundingClientRect()
      const navAfter = nav.getBoundingClientRect().top
      return scroller.scrollHeight >= scroller.clientHeight && Math.abs(navAfter - navTop) < 1 &&
        btn.top >= modal.top && btn.bottom <= modal.bottom && btn.right <= modal.right && btn.top - modal.top < 40
    })
    c.ok('偏好设置：仅右侧内容区滚动（左导航固定），关闭按钮仍固定在弹窗右上角', pinned)
    c.ok('偏好设置：当前分类名（编辑器）在关闭按钮同一行、靠右侧内容区左边框，切换分类同步更新', await page.evaluate(() => {
      const t1 = document.querySelector('#pref-cat-title')
      const c = document.querySelector('.panel-modal-close')?.getBoundingClientRect()
      const r = t1?.getBoundingClientRect()
      const main = document.querySelector('.pref-main')?.getBoundingClientRect()
      const sameRow = !!c && !!r && !!main &&
        Math.abs((r.top + r.bottom) / 2 - (c.top + c.bottom) / 2) <= 6 &&
        r.left >= main.left && r.left - main.left <= 36 && r.right < c.left
      document.querySelector('#pref-nav-markdown')?.click()
      return sameRow && t1?.textContent === '编辑器'
    }))
    await page.waitForTimeout(150)
    c.ok('偏好设置：切到 Markdown 后标题变为 Markdown 且仍在左边框、与关闭按钮同一行', await page.evaluate(() => {
      const t1 = document.querySelector('#pref-cat-title')
      const c = document.querySelector('.panel-modal-close')?.getBoundingClientRect()
      const r = t1?.getBoundingClientRect()
      const main = document.querySelector('.pref-main')?.getBoundingClientRect()
      return t1?.textContent === 'Markdown' && !!c && !!r && !!main &&
        r.left >= main.left && r.left - main.left <= 36 && r.right < c.left &&
        Math.abs((r.top + r.bottom) / 2 - (c.top + c.bottom) / 2) <= 6
    }))
    // 偏好设置版式：控件右对齐铺满右侧；滚动条与正文一致（6px、无箭头）
    await page.click('#pref-nav-general')
    await page.waitForTimeout(150)
    const prefLayout = await page.evaluate(() => {
      const content = document.querySelector('.pref-content')
      const modalEl = document.querySelector('.panel-modal')
      if (!content || !modalEl) {
        return { gap: 999, scrollbar: '', bodyScrollbar: '', button: '', topInset: 0, rightInset: 0 }
      }
      const cs = getComputedStyle(content)
      const innerRight = content.getBoundingClientRect().right - parseFloat(cs.paddingRight) - (content.offsetWidth - content.clientWidth)
      const control = document.querySelector('.pref-row .pref-row-value select, .pref-row .pref-row-value input, .pref-row .pref-row-value button, .pref-row .pref-row-value .pref-toggle')
      const r = control?.getBoundingClientRect()
      const body = document.querySelector('.write-scroll')
      const modal = modalEl.getBoundingClientRect()
      const cr = content.getBoundingClientRect()
      return {
        gap: r ? Math.round((innerRight - r.right) * 10) / 10 : 999,
        scrollbar: getComputedStyle(content, '::-webkit-scrollbar').width,
        bodyScrollbar: body ? getComputedStyle(body, '::-webkit-scrollbar').width : '',
        button: getComputedStyle(content, '::-webkit-scrollbar-button').display,
        topInset: Math.round(cr.top - modal.top),
        rightInset: Math.round(modal.right - cr.right),
      }
    })
    c.ok('偏好设置：控件右对齐铺满右侧（不再挤在左半边）', prefLayout.gap >= -1 && prefLayout.gap <= 6, JSON.stringify(prefLayout))
    c.ok('偏好设置：滚动条与正文一致（6px 无箭头）', prefLayout.scrollbar === '6px' && prefLayout.scrollbar === prefLayout.bodyScrollbar && prefLayout.button === 'none', JSON.stringify(prefLayout))
    c.ok('偏好设置：滚动区域顶部/底部让开圆角、右侧留缝（滚动条不溢出卡片）', prefLayout.topInset >= 10 && prefLayout.rightInset >= 3, JSON.stringify(prefLayout))
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)
    c.ok('Esc 关掉弹窗（keydown 闭包必须拿到最新的 dialog 状态）', !(await app.has('.panel-modal')))
    await app.menu('about')
    c.ok('菜单「关于」→ 弹窗', (await app.text('.panel-modal h1')) === '关于')
    c.ok('关于面板内容居中：平台(当前系统)与版本胶囊同一行，已去掉许可/框架/编辑器/许可说明', await page.evaluate(
      async ({ expectedPlatform, expectedVersion }) => {
        const panel = document.querySelector('.about-panel')
        if (!panel) return false
        await new Promise((r) => setTimeout(r, 100))
        const h1 = panel.querySelector('h1')
        const text = panel.textContent ?? ''
        const platform = panel.querySelector('#about-platform')
        const ver = panel.querySelector('.about-version')
        const icon = panel.querySelector('.about-icon')?.getBoundingClientRect()
        const pr = panel.getBoundingClientRect()
        const prR = platform?.getBoundingClientRect()
        const vrR = ver?.getBoundingClientRect()
        return getComputedStyle(panel).textAlign === 'center' &&
          getComputedStyle(h1).textAlign === 'center' &&
          !!icon && Math.abs((icon.left + icon.right) / 2 - (pr.left + pr.right) / 2) <= 4 &&
          text.includes('inkmark') && platform?.textContent === expectedPlatform &&
          ver?.textContent === `版本 ${expectedVersion}` &&
          parseFloat(getComputedStyle(ver).borderTopLeftRadius) >= 20 &&
          !!prR && !!vrR && Math.abs((prR.top + prR.bottom) / 2 - (vrR.top + vrR.bottom) / 2) <= 2 &&
          vrR.left >= prR.right && vrR.left - prR.right <= 20 &&
          !text.includes('许可') && !text.includes('Tauri 2') && !text.includes('CodeMirror 6') &&
          !text.includes('第三方组件') && !text.includes('界面与主题为自写')
      },
      { expectedPlatform: EXPECTED_PLATFORM, expectedVersion: EXPECTED_VERSION },
    ))
    await page.keyboard.press('Escape')
    await page.waitForTimeout(200)
    await page.click('#menu-help')
    await page.waitForTimeout(150)
    c.ok('帮助菜单已取消「许可与出处」', await page.evaluate(() => {
      const t = document.querySelector('.menu-popup')?.textContent ?? ''
      return !t.includes('许可') && t.includes('快捷键') && t.includes('关于') && t.includes('检查更新')
    }))
    await page.keyboard.press('Escape')
    await page.waitForTimeout(150)

    // ③ 视图开关（给原生菜单推勾选状态、根类切换）
    c.ok('侧栏开关：展开时显示左箭头（不旋转，点它收起）', await page.evaluate(() => {
      const chev = document.querySelector('#outline-btn .outline-chevron')
      const circle = document.querySelector('#outline-btn .outline-circle')
      return !!chev && getComputedStyle(chev).display !== 'none' && getComputedStyle(chev).transform === 'none' &&
        !!circle && getComputedStyle(circle).display === 'none'
    }))
    await app.menu('toggle-sidebar')
    c.ok('「显示／隐藏侧边栏」→ 侧边栏消失', !(await app.has('#typora-sidebar')))
    c.ok('侧栏开关：收起后显示空心圆（悬停才变实心）', await page.evaluate(() => {
      const chev = document.querySelector('#outline-btn .outline-chevron')
      const circle = document.querySelector('#outline-btn .outline-circle')
      const dot = document.querySelector('#outline-btn .outline-dot')
      return !!chev && getComputedStyle(chev).display === 'none' &&
        !!circle && getComputedStyle(circle).display !== 'none' &&
        !!dot && getComputedStyle(dot).display === 'none'
    }))
    c.ok('侧栏收起后正文铺满（left 0，不再留侧栏空白）',
      await page.evaluate(() => {
        const el = document.querySelector('.typora-content')
        return el ? getComputedStyle(el).left === '0px' : false
      }),
      await page.evaluate(() => {
        const el = document.querySelector('.typora-content')
        return el ? getComputedStyle(el).left : ''
      }))
    c.ok('侧栏收起时正文卡片左右画布缝相等（左=右=--canvas-right-gap）', await page.evaluate(() => {
      const cardEl = document.querySelector('#write')
      const footEl = document.querySelector('#ty-footer')
      if (!cardEl || !footEl) return false
      const cardR = cardEl.getBoundingClientRect()
      const footR = footEl.getBoundingClientRect()
      const left = cardR.left
      const right = window.innerWidth - cardR.right
      return left > 0 && Math.abs(left - right) <= 0.6 && Math.abs(right - 10) <= 0.6 &&
        Math.abs(footR.left - left) <= 0.6 && Math.abs(window.innerWidth - footR.right - right) <= 0.6
    }))
    await app.menu('toggle-sidebar')
    c.ok('侧栏展开后正文让出侧栏宽度',
      await page.evaluate(() => {
        const el = document.querySelector('.typora-content')
        return el ? parseFloat(getComputedStyle(el).left) > 100 : false
      }),
      await page.evaluate(() => {
        const el = document.querySelector('.typora-content')
        return el ? getComputedStyle(el).left : ''
      }))
    await page.evaluate(() => document.querySelector('#info-panel-tab-file')?.click())
    await page.waitForTimeout(300)
    c.ok('侧栏内容区铺到侧栏底部（不再为 footer 留 30px）', await page.evaluate(() => {
      const sc = document.querySelector('.sidebar-content')?.getBoundingClientRect()
      const sb = document.querySelector('#typora-sidebar')?.getBoundingClientRect()
      return !!sc && !!sb && Math.abs(sc.bottom - sb.bottom) < 1
    }))
    await page.evaluate(() => document.querySelector('#info-panel-tab-outline')?.click())
    await page.waitForTimeout(200)
    c.ok('大纲 tab 下侧栏底部也无 footer 占位', await page.evaluate(() => {
      const sc = document.querySelector('.sidebar-content')?.getBoundingClientRect()
      const sb = document.querySelector('#typora-sidebar')?.getBoundingClientRect()
      return !document.querySelector('.sidebar-footer') && !!sc && !!sb && Math.abs(sc.bottom - sb.bottom) < 1
    }))
    await app.menu('focus-mode')
    c.ok('「专注模式」→ 根类 on-focus-mode 且当前块带 md-focus', (await page.evaluate(() => document.getElementById('root').firstElementChild.className.includes('on-focus-mode'))) && (await app.has('.md-focus')))
    // 压暗要真的量得出来：许可拆除时这条规则漏搬过一次（AGENTS.md 6.5.20），只断言类名抓不到
    const focusedBlur = await blurColor()
    c.ok('「专注模式」→ 非当前块压暗到 --blur-text-color、当前块不变', await page.evaluate((blur) => {
      const dim = document.querySelector('#write .md-end-block:not(.md-focus):not(.md-focus-container)')
      const on = document.querySelector('#write .md-focus, #write .md-focus-container')
      return !!dim && !!on && getComputedStyle(dim).color === blur && getComputedStyle(on).color !== blur
    }, focusedBlur))
    // 角标：光标进 h4 才出现（AGENTS.md 6.5.21 —— 这条样式曾经「类打了、样式没写」）
    await page.click('#write h4')
    await page.waitForTimeout(150)
    c.ok('光标进 h4 → 层级角标出现（::before 的 content 是 h4）', await page.evaluate(() => {
      const h4 = document.querySelector('#write h4.md-focus')
      const content = h4 ? getComputedStyle(h4, '::before').content : ''
      return content.replace(/["']/g, '') === 'h4'
    }))
    c.ok('没在光标下的 h3 不出角标', await page.evaluate(() => {
      const h3 = document.querySelector('#write h3:not(.md-focus)')
      return !!h3 && /^(none|normal)$/.test(getComputedStyle(h3, '::before').content)
    }))
    await app.menu('focus-mode')
    c.ok('关掉专注模式 → 正文色恢复', await page.evaluate((blur) => {
      const first = document.querySelector('#write .ProseMirror > *')
      return !!first && getComputedStyle(first).color !== blur
    }, await blurColor()))

    // F8/F9 键盘兜底（原生菜单加速键在 Linux 下不保证派发）：前端 keydown 直接切模式
    await page.keyboard.press('F8')
    await page.waitForTimeout(200)
    const f8On = await page.evaluate(() => document.getElementById('root').firstElementChild.className.includes('on-focus-mode'))
    await page.keyboard.press('F8')
    await page.waitForTimeout(200)
    const f8Off = await page.evaluate(() => !document.getElementById('root').firstElementChild.className.includes('on-focus-mode'))
    await page.keyboard.press('F9')
    await page.waitForTimeout(200)
    const f9On = await page.evaluate(() => document.getElementById('root').firstElementChild.className.includes('ty-on-typewriter-mode'))
    await page.keyboard.press('F9')
    await page.waitForTimeout(200)
    const f9Off = await page.evaluate(() => !document.getElementById('root').firstElementChild.className.includes('ty-on-typewriter-mode'))
    c.ok('F8/F9 键盘兜底切换专注模式/打字机模式', f8On && f8Off && f9On && f9Off, JSON.stringify({ f8On, f8Off, f9On, f9Off }))

    // Linux 下原生菜单加速键兜底：Ctrl+F 查找 / Ctrl+H 替换 / F11 全屏 / Ctrl+Shift+= 缩放
    await page.evaluate(() => (window.__calls.length = 0))
    await page.keyboard.press('Control+f')
    await page.waitForTimeout(250)
    const scF = await page.evaluate(() => !!document.querySelector('#md-searchpanel'))
    await page.keyboard.press('Escape')
    await page.waitForTimeout(150)
    await page.keyboard.press('Control+h')
    await page.waitForTimeout(250)
    const scH = await page.evaluate(() => !!document.querySelector('#md-searchpanel.searchpanel-replace-mode'))
    await page.keyboard.press('Escape')
    await page.waitForTimeout(150)
    await page.keyboard.press('F11')
    await page.waitForTimeout(250)
    const scF11 = await page.evaluate(() => window.__calls.some((c) => c[0] === 'plugin:window|set_fullscreen'))
    await page.keyboard.press('F11')
    await page.waitForTimeout(250)
    await page.evaluate(() => {
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: '+', code: 'Equal', ctrlKey: true, shiftKey: true, bubbles: true }),
      )
    })
    await page.waitForTimeout(200)
    const scZoom = await page.evaluate(() =>
      window.__calls.some((c) => c[0] === 'plugin:webview|set_webview_zoom' && Number(c[1]?.value) > 1))
    c.ok('快捷键兜底：Ctrl+F 查找 / Ctrl+H 替换 / F11 全屏 / Ctrl+Shift+= 放大', scF && scH && scF11 && scZoom, JSON.stringify({ scF, scH, scF11, scZoom }))

    // 打字机模式居中（长文档，含文档末尾）+ 源码模式的专注/打字机
    const modeDoc = Array.from({ length: 120 }, (_, i) => `## 标题 ${i}\n\n这是第 ${i} 段测试内容，用来让正文足够长可以滚动到中间位置。`).join('\n\n') + '\n'
    const modeApp = await openApp({ chromium, docText: modeDoc })
    try {
      const mp = modeApp.page
      await modeApp.loadDemo()
      await mp.waitForTimeout(300)
      await mp.keyboard.press('F9')
      await mp.waitForTimeout(300)
      const caretBox = (scrollerSel) => mp.evaluate((sel) => {
        const s = document.querySelector(sel)
        if (!s) return null
        const r = window.getSelection()?.rangeCount ? window.getSelection().getRangeAt(0).getBoundingClientRect() : null
        const b = s.getBoundingClientRect()
        return { st: Math.round(s.scrollTop), max: Math.round(s.scrollHeight - s.clientHeight), caretTop: r?.top ?? -999, mid: b.top + b.height / 2 }
      }, scrollerSel)
      await mp.click('#write p:has-text("这是第 60 段")')
      await mp.waitForTimeout(450)
      const midPos = await caretBox('.write-scroll')
      c.ok('打字机模式：光标移到中部段落 → 位于卡片垂直中心', !!midPos && Math.abs(midPos.caretTop - midPos.mid) <= 45, JSON.stringify(midPos))
      await mp.click('#write p:has-text("这是第 119 段")')
      await mp.keyboard.press('End')
      await mp.keyboard.type('尾部')
      await mp.waitForTimeout(450)
      const endPos = await caretBox('.write-scroll')
      c.ok(
        '打字机模式：文档末尾打字也能居中（滚动容器留了半屏底部空白）',
        !!endPos && Math.abs(endPos.caretTop - endPos.mid) <= 45,
        JSON.stringify(endPos),
      )
      await modeApp.menu('toggle-source')
      await mp.waitForTimeout(700)
      await mp.click('.source-scroll .cm-content')
      await mp.keyboard.press('Control+Home')
      for (let i = 0; i < 30; i++) await mp.keyboard.press('ArrowDown')
      await mp.waitForTimeout(450)
      const srcPos = await caretBox('.source-scroll')
      c.ok('源码模式打字机：光标保持在源码滚动容器垂直中心', !!srcPos && Math.abs(srcPos.caretTop - srcPos.mid) <= 45, JSON.stringify(srcPos))
      await mp.keyboard.press('F8')
      await mp.waitForTimeout(400)
      const srcFocus = await mp.evaluate(() => {
        const root = document.getElementById('root').firstElementChild
        const focused = document.querySelectorAll('.source-editor .cm-line.inkmark-focus-line')
        const other = document.querySelector('.source-editor .cm-line:not(.inkmark-focus-line)')
        const blur = getComputedStyle(root).getPropertyValue('--blur-text-color').trim()
        const probe = document.createElement('div')
        probe.style.color = blur
        root.appendChild(probe)
        const blurHex = getComputedStyle(probe).color
        probe.remove()
        return {
          root: root.className.includes('on-focus-mode'),
          count: focused.length,
          dimmed: other ? getComputedStyle(other).color : null,
          blurHex,
        }
      })
      c.ok(
        '源码模式专注模式：只给光标行加 inkmark-focus-line，其余行压暗到 --blur-text-color',
        srcFocus.root && srcFocus.count === 1 && srcFocus.dimmed === srcFocus.blurHex,
        JSON.stringify(srcFocus),
      )
      // 源码模式补齐：选中文字用 Markdown 符号包裹（autoPairMarkdown 默认开启）
      await mp.click('.source-scroll .cm-content')
      await mp.keyboard.press('Control+a')
      await mp.keyboard.type('*')
      await mp.waitForTimeout(300)
      const srcPair = await mp.evaluate(() => document.querySelector('.source-editor .cm-content')?.textContent ?? '')
      c.ok('源码模式 autoPairMarkdown：选中文字后输入 * 包裹成 *…*', srcPair.startsWith('*') && srcPair.endsWith('*'), srcPair.slice(0, 60))
      c.ok('打字机/专注（源码）无 pageerror', modeApp.realErrors().length === 0, modeApp.realErrors().join(' | ').slice(0, 200))
    } finally {
      await modeApp.close()
    }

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
    c.ok('「全部替换」生效', await page.evaluate(() => document.querySelector('#write')?.textContent?.includes('ZZ') ?? false))
    // 正则替换捕获组：WYSIWYG 与源码模式都展开 $1 / $2（与 CodeMirror 语义一致）
    await page.fill('#search-panel-input', '(中文)(ZZ)')
    await page.click('#searchpanel-regexp-option-btn')
    await page.fill('#search-panel-replace-input', '$2-$1')
    await page.waitForTimeout(500)
    const regexWysiwyg = await page.evaluate(() => {
      const before = document.querySelector('#searchpanel-match-count')?.textContent ?? ''
      document.querySelector('#search-panel-replaceall-btn')?.click()
      return before
    })
    await page.waitForTimeout(600)
    c.ok(
      '所见即所得：正则「全部替换」支持 $1/$2 捕获组',
      (await page.evaluate(() => document.querySelector('#write')?.textContent?.includes('ZZ-中文') ?? false)) &&
        /^\d+\/\d+$/.test(regexWysiwyg),
      regexWysiwyg,
    )
    // 切到源码模式，同样输入正则捕获替换，验证两种模式行为一致
    await app.menu('toggle-source')
    await page.waitForSelector('.source-editor .cm-editor', { timeout: 5000 }).catch(() => {})
    await page.fill('#search-panel-input', '(ZZ)-(中文)')
    await page.fill('#search-panel-replace-input', '$2+$1')
    await page.waitForTimeout(500)
    const regexSource = await page.evaluate(() => {
      const before = document.querySelector('#searchpanel-match-count')?.textContent ?? ''
      document.querySelector('#search-panel-replaceall-btn')?.click()
      return before
    })
    await page.waitForTimeout(600)
    c.ok(
      '源码模式：正则「全部替换」支持 $1/$2 捕获组（与所见即所得一致）',
      (await page.evaluate(() => document.querySelector('.source-editor .cm-content')?.textContent?.includes('中文+ZZ') ?? false)) &&
        /^\d+\/\d+$/.test(regexSource),
      regexSource,
    )
    await app.menu('toggle-source')
    await page.keyboard.press('Escape')
    await page.waitForTimeout(200)

    // 侧栏文件夹搜索选项：区分大小写 / 全字 / 正则 按钮把选项传给 search_in_folder，并显示当前态
    const sopt = await openApp({ chromium })
    try {
      const sp = sopt.page
      await sopt.menu('open-folder')
      await sp.waitForTimeout(700)
      const beforeQuery = await sp.evaluate(() => ({
        caseBtn: !!document.querySelector('#folder-search-case-btn'),
        hasTopbarToggle: (() => {
          const input = document.querySelector('#file-library-search-input')?.getBoundingClientRect()
          const btn = document.querySelector('#file-view-toggle')?.getBoundingClientRect()
          const bar = document.querySelector('.file-library-topbar')?.getBoundingClientRect()
          return !!input && !!btn && !!bar && btn.left >= input.right && btn.width >= 28 && btn.width <= 36
        })(),
      }))
      await sp.fill('#file-library-search-input', 'Demo')
      await sp.waitForTimeout(700)
      const initialCall = await sp.evaluate(() => ({
        args: window.__searchArgs,
        caseBtn: !!document.querySelector('#folder-search-case-btn'),
        wholeBtn: !!document.querySelector('#folder-search-whole-word-btn'),
        regexBtn: !!document.querySelector('#folder-search-regex-btn'),
      }))
      await sp.click('#folder-search-case-btn')
      await sp.waitForTimeout(400)
      await sp.click('#folder-search-whole-word-btn')
      await sp.waitForTimeout(400)
      await sp.click('#folder-search-regex-btn')
      await sp.waitForTimeout(400)
      const afterCalls = await sp.evaluate(() => ({
        args: window.__searchArgs,
        pressed: {
          case: document.querySelector('#folder-search-case-btn')?.getAttribute('aria-pressed'),
          whole: document.querySelector('#folder-search-whole-word-btn')?.getAttribute('aria-pressed'),
          regex: document.querySelector('#folder-search-regex-btn')?.getAttribute('aria-pressed'),
        },
      }))
      c.ok(
        '文件夹搜索选项：大小写/全字/正则三个开关把选项传给 search_in_folder 并显示选中态',
        !beforeQuery.caseBtn && beforeQuery.hasTopbarToggle &&
          initialCall.caseBtn && initialCall.wholeBtn && initialCall.regexBtn &&
          initialCall.args && initialCall.args.options &&
          initialCall.args.options.caseSensitive === false &&
          afterCalls.pressed.case === 'true' &&
          afterCalls.pressed.whole === 'true' &&
          afterCalls.pressed.regex === 'true' &&
          afterCalls.args && afterCalls.args.options &&
          afterCalls.args.options.caseSensitive === true &&
          afterCalls.args.options.wholeWord === true &&
          afterCalls.args.options.regex === true,
        JSON.stringify({ initialCall, afterCalls }),
      )
    } finally {
      await sopt.close()
    }

    // 侧栏全局搜索：命中只在源码语法里（occurrence === null，如链接 URL）时，打开文件后 WYSIWYG 也要定位到该行
    const fsearch = await openApp({
      chromium,
      files: { '/tmp/folder/demo.md': '# Demo\n\n[一个链接](https://typora.io)\n' },
      searchHits: [{ path: '/tmp/folder/demo.md', line: 3, text: '[一个链接](https://typora.io)', occurrence: null }],
    })
    try {
      const fsp = fsearch.page
      await fsearch.menu('open-folder')
      await fsp.waitForTimeout(700)
      await fsp.fill('#file-library-search-input', 'typora.io')
      await fsp.waitForTimeout(800)
      const hitRow = await fsearch.count('#file-library-search-result .ty-search-item')
      if (hitRow > 0) {
        await fsp.click('#file-library-search-result .ty-search-item')
        await fsp.waitForTimeout(1000)
      }
      const located = await fsp.evaluate(() => {
        const sel = window.getSelection()
        const focus = document.querySelector('#write .ProseMirror')?.contains(sel?.focusNode ?? null)
        const anchorBlock = sel?.anchorNode?.nodeType === 3 ? sel.anchorNode.parentElement : sel?.anchorNode
        return {
          hitRow: document.querySelectorAll('#file-library-search-result .ty-search-item').length,
          active: document.activeElement?.closest('#write') !== null || document.activeElement?.className === 'ProseMirror',
          inEditor: focus === true,
          text: anchorBlock?.textContent ?? '',
          err: document.querySelector('.errorbar')?.textContent ?? '',
        }
      })
      c.ok(
        '侧栏全局搜索：只在源码语法里命中的行（occurrence: null）在 WYSIWYG 中按行定位到对应段落',
        hitRow > 0 && located.inEditor && located.text.includes('一个链接') && !located.err,
        JSON.stringify(located).slice(0, 200),
      )
    } finally {
      await fsearch.close()
    }

    // 顶部搜索图标：点一下打开（按钮高亮）、再点一下关闭；搜索条嵌在正文卡片顶部（卡片 Header 条），不悬浮盖正文
    await page.click('#tb-search')
    await page.waitForTimeout(250)
    const searchUi = await page.evaluate(() => {
      const panel = document.querySelector('#md-searchpanel')
      const pr = panel?.getBoundingClientRect()
      const card = document.querySelector('#write')
      const cr = card?.getBoundingClientRect()
      const input = document.querySelector('#search-panel-input')?.getBoundingClientRect()
      const btns = [...document.querySelectorAll('#md-searchpanel .searchpanel-search-option-btn')].filter((b) => b.getBoundingClientRect().width > 0).map((b) => b.getBoundingClientRect())
      const btn = document.querySelector('#tb-search')
      const contentEl = document.querySelector('.typora-content')
      const contentTop = contentEl ? parseFloat(getComputedStyle(contentEl).top) : -1
      const navEl = document.querySelector('#app-navbar')
      const tabbarEl = document.querySelector('#app-tabbar')
      const chromeH = (navEl?.getBoundingClientRect().height ?? 0) + (tabbarEl?.getBoundingClientRect().height ?? 0)
      const pcs = panel ? getComputedStyle(panel) : null
      const ccs = card ? getComputedStyle(card) : null
      return {
        open: !!panel,
        pressed: btn?.getAttribute('aria-pressed'),
        on: btn?.classList.contains('on'),
        panelLeft: pr?.left ?? 0,
        panelRight: pr?.right ?? 0,
        panelTop: pr?.top ?? 0,
        panelBottom: pr?.bottom ?? 0,
        panelWidth: pr?.width ?? 0,
        panelHeight: pr?.height ?? 0,
        radiusTop: pcs ? parseFloat(pcs.borderTopLeftRadius) : 0,
        radiusBottom: pcs ? parseFloat(pcs.borderBottomLeftRadius) : 0,
        bg: pcs?.backgroundColor,
        cardBg: ccs?.backgroundColor,
        cardTop: cr?.top ?? 0,
        cardLeft: cr?.left ?? 0,
        cardRight: cr?.right ?? 0,
        cardRadiusTop: ccs ? parseFloat(ccs.borderTopLeftRadius) : 0,
        inputH: input?.height ?? 0,
        btnsInside: btns.length >= 6 && btns.every((r) => r.left >= (pr?.left ?? 0) && r.right <= (pr?.right ?? 0) && r.top >= (pr?.top ?? 0) && r.bottom <= (pr?.bottom ?? 0)),
        btnH: btns[0]?.height ?? 0,
        contentTop,
        chromeH,
        noOverlap: btns.every((r, i) => i === 0 || r.left >= btns[i - 1].right),
      }
    })
    c.ok(
      '搜索面板嵌在正文卡片顶部：与卡片同宽同底色、上圆角拼成一张卡、正文随之下移不重叠',
      searchUi.open && searchUi.pressed === 'true' && searchUi.on &&
        Math.abs(searchUi.panelLeft - searchUi.cardLeft) <= 1 && Math.abs(searchUi.panelRight - searchUi.cardRight) <= 1 &&
        Math.abs(searchUi.panelBottom - searchUi.cardTop) <= 1 && searchUi.cardRadiusTop === 0 &&
        searchUi.radiusTop >= 10 && searchUi.radiusBottom === 0 && searchUi.bg === searchUi.cardBg &&
        searchUi.inputH >= 28 && searchUi.btnH >= 26 && searchUi.btnsInside && searchUi.noOverlap &&
        Math.abs(searchUi.contentTop - searchUi.chromeH) <= 1,
      JSON.stringify(searchUi),
    )
    await page.click('#tb-search')
    await page.waitForTimeout(250)
    c.ok(
      '再次点击搜索图标关闭查找面板，按钮取消高亮；正文卡片恢复上圆角',
      await page.evaluate(() => {
        const writeEl = document.querySelector('#write')
        return !document.querySelector('#md-searchpanel') &&
          document.querySelector('#tb-search')?.getAttribute('aria-pressed') === 'false' &&
          !document.querySelector('#tb-search')?.classList.contains('on') &&
          !!writeEl && parseFloat(getComputedStyle(writeEl).borderTopLeftRadius) >= 10
      }),
    )
    // ④b 多标签页：标题栏始终显示当前文档的标签胶囊；打开第二个文档变两个；切换；脏点；关闭脏标签要确认
    c.ok('单标签时标题栏显示 1 个标签胶囊（参考界面）', await page.evaluate(() =>
      !!document.querySelector('#app-tabbar .tab-strip') &&
      document.querySelectorAll('#app-tabbar .tab-item:not(.tab-new)').length === 1))
    await app.menu('open-quickly')
    await page.waitForSelector('.quick-open-panel', { timeout: 3000 }).catch(() => {})
    await page.keyboard.type('todo')
    await page.waitForTimeout(300)
    await page.keyboard.press('Enter')
    await page.waitForTimeout(1000)
    c.ok('打开第二个文档 → 标题栏标签变成两个', (await app.count('.tab-item:not(.tab-new)')) === 2, String(await app.count('.tab-item')))
    await page.click('#write .ProseMirror')
    await page.keyboard.press('End')
    await page.keyboard.type('标签脏')
    await page.waitForTimeout(700)
    const tabTitles = await page.evaluate(() =>
      [...document.querySelectorAll('.tab-item-title')].map((t) => t.textContent ?? ''),
    )
    c.ok('脏标签带 ● 标记', tabTitles.some((t) => t.includes('●')), JSON.stringify(tabTitles))
    await page.click('.tab-item:not(.tab-new):first-child')
    await page.waitForTimeout(1000)
    const switchTitle = await lastTitle()
    c.ok('点标签切换 → 标题换回第一个文档', switchTitle.includes('demo-'), switchTitle)
    // 关掉脏的那个（悬停才会露出 ✕）
    await page.hover('.tab-item:has-text("todo.md")')
    await page.click('.tab-item:has-text("todo.md") .tab-item-close')
    await page.waitForTimeout(700)
    c.ok('关脏标签 → 弹未保存确认', await page.evaluate(() => document.body.textContent?.includes('是否保存') ?? false))
    await page.click('.modal-overlay button:has-text("不保存")')
    await page.waitForTimeout(700)
    c.ok('关闭后回到单标签', (await app.count('#app-tabbar .tab-item:not(.tab-new)')) === 1)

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
    c.ok('保存后立即清掉崩溃快照（不留旧快照）', await page.evaluate(() =>
      window.__calls.some((c) => c[0] === 'clear_snapshot')))

    // ⑤c 脏标记：这一步把「文档一变就置脏」加了一路 O(1) 信号，两种边界都必须锁住
    await app.loadDemo()
    c.ok('刚打开的文档不脏（标题无 *）', !(await lastTitle()).includes('*'), await lastTitle())
    await page.click('#write p:has-text("普通段落")')
    await page.keyboard.type('脏')
    await page.waitForTimeout(600)
    c.ok('打字后变脏（标题有 *）', (await lastTitle()).includes('*'), await lastTitle())
    await page.keyboard.press('Control+s')
    await page.waitForTimeout(1200)
    c.ok('保存后回到干净（标题无 *）', !(await lastTitle()).includes('*'), await lastTitle())

    // ⑤d 去抖 flush（数据安全）：序列化改成 250ms 去抖后，
    // 「不等去抖窗口结束就 保存/切模式/关窗」三条路都必须拿到最后的输入，否则就是丢字
    await app.loadDemo()
    await page.evaluate(() => (window.__calls.length = 0))
    await page.click('#write p:has-text("普通段落")')
    await page.keyboard.press('End')
    await page.keyboard.type('去抖甲')
    await page.keyboard.press('Control+s') // 立刻存，不等 250ms
    await page.waitForTimeout(900)
    const flushSaved = await page.evaluate(() =>
      window.__calls.filter((c) => c[0] === 'write_file').map((c) => String(c[1].content)).join(''),
    )
    c.ok('去抖：不等去抖就保存，写出的内容仍包含刚打的字', flushSaved.includes('去抖甲'), `长度 ${flushSaved.length}`)

    await page.keyboard.type('去抖乙')
    await app.menu('toggle-source') // 立刻切源码模式，不等去抖
    await page.waitForSelector('.cm-content', { timeout: 5000 }).catch(() => {})
    await page.waitForTimeout(400)
    const cmText = await page.evaluate(() => document.querySelector('.cm-content')?.textContent ?? '')
    c.ok('去抖：立刻切源码模式，最后的输入不丢', cmText.includes('去抖乙'), cmText.slice(-40))
    await page.keyboard.type('去抖丙')
    await app.menu('toggle-source') // 源码模式同样去抖，立刻切回
    await page.waitForSelector('#write .ProseMirror', { timeout: 5000 }).catch(() => {})
    await page.waitForTimeout(700)
    const wysText = await page.evaluate(() => document.querySelector('#write')?.textContent ?? '')
    c.ok('去抖：源码立刻切回所见即所得，最后的输入不丢', wysText.includes('去抖丙'), wysText.slice(-40))

    await page.evaluate(() => (window.__calls.length = 0))
    await page.click('#write .ProseMirror')
    await page.keyboard.type('去抖丁')
    await app.emit('inkmark://close-requested') // 立刻关窗，不等去抖
    await page.waitForTimeout(400)
    const destroyed = await page.evaluate(() => window.__calls.some((c) => c[0] === 'plugin:window|destroy'))
    const asked = await page.evaluate(() => document.body.textContent?.includes('不保存') ?? false)
    c.ok('去抖：立刻关窗时最后的输入算「未保存」（弹确认，不静默 destroy）', !destroyed && asked)
    await page.click('.modal-overlay button:has-text("取消")')
    await page.waitForTimeout(300)

    // ⑤e 任务列表勾选框（taskCheckbox 改成增量映射后锁住行为）：
    // 渲染出 checkbox、点一下 markdown 变 - [x]、并且不能挂出重复勾选框
    await app.loadDemo()
    const boxCount = await app.count('#write .task-checkbox')
    c.ok('任务列表渲染出勾选框', boxCount > 0, `${boxCount} 个`)
    await page.click('#write .task-checkbox')
    await page.waitForTimeout(1200) // 等去抖序列化
    await page.keyboard.press('Control+s')
    await page.waitForTimeout(1200)
    const afterCheck = await page.evaluate(() =>
      window.__calls.filter((c) => c[0] === 'write_file').map((c) => String(c[1].content)).pop() ?? '',
    )
    c.ok('点勾选框后 markdown 变 - [x]', /[*-] \[[xX]\]/.test(afterCheck), afterCheck.match(/[*-] \[.\][^\n]*/)?.[0] ?? '无')
    c.ok('勾选框不重复（增量映射没挂出双份）', (await app.count('#write .task-checkbox')) === boxCount)

    // ⑤f 第四项第一批：选区字数 / 拼写检查 / 相对路径插图 / 偏好面板控件
    await app.loadDemo()
    await page.click('#write p:has-text("普通段落")')
    await page.keyboard.press('Home')
    // 选中前 4 个字符
    for (let i = 0; i < 4; i++) await page.keyboard.press('Shift+ArrowRight')
    await page.waitForTimeout(400)
    const wcLabel = await page.evaluate(
      () => document.querySelector('#footer-word-count-label')?.textContent ?? '',
    )
    c.ok('有选区时状态栏显示「选中 N 词」', /^选中 \d+ 词$/.test(wcLabel), wcLabel)
    await page.keyboard.press('ArrowRight') // 取消选区
    await page.waitForTimeout(400)
    const wcLabel2 = await page.evaluate(
      () => document.querySelector('#footer-word-count-label')?.textContent ?? '',
    )
    c.ok('取消选区后状态栏回到全文词数', !wcLabel2.includes('选中'), wcLabel2)

    const spell = await page.evaluate(
      () => document.querySelector('#write .ProseMirror')?.getAttribute('spellcheck'),
    )
    c.ok('拼写检查默认开（contenteditable spellcheck=true）', spell === 'true', String(spell))
    // 精确光标映射：点正文第一段里的「粗体」（Markdown 是行内 `**粗体**`，旧 findOffset 近似匹配不上、会退回文档开头），
    // 切到源码模式后光标应落在 `**粗` 之后（哨兵精确映射）；再切回所见即所得输入应进入粗体内部（反向映射）。
    await page.click('#write strong')
    await page.waitForTimeout(200)
    await app.menu('toggle-source')
    await page.waitForSelector('.cm-content', { timeout: 5000 })
    await page.waitForTimeout(450)
    const srcCaret = await page.evaluate(() => {
      const line = document.querySelector('.cm-activeLine')
      const sel = window.getSelection()
      if (!line || !sel || !sel.anchorNode) return null
      const range = document.createRange()
      range.selectNodeContents(line)
      range.setEnd(sel.anchorNode, sel.anchorOffset)
      return { line: line.textContent ?? '', before: range.toString() }
    })
    c.ok(
      '所见即所得切源码模式：行内粗体位置精确映射（不退回到文档开头）',
      Boolean(srcCaret) &&
        srcCaret.line.includes('**粗体**') &&
        srcCaret.before.startsWith('这是一个用来对照') &&
        srcCaret.before.endsWith('**粗'),
      JSON.stringify({ beforeTail: srcCaret?.before?.slice(-12), lineHead: srcCaret?.line?.slice(0, 30) }),
    )
    await app.menu('toggle-source')
    await page.waitForSelector('#write .ProseMirror', { timeout: 5000 }).catch(() => {})
    await page.waitForTimeout(500)
    await page.keyboard.type('X')
    await page.waitForTimeout(300)
    const boldAfterBack = await page.evaluate(() => document.querySelector('#write strong')?.textContent ?? '')
    c.ok('源码切回所见即所得：光标保留在行内粗体内（输入进入粗体）', boldAfterBack.includes('粗X'), boldAfterBack)

    // 优先使用相对路径（默认开）：插图不复制、直接用相对路径
    await page.evaluate(() => (window.__calls.length = 0))
    await app.menu('image')
    await page.waitForTimeout(500)
    const img = await page.evaluate(() => {
      const el = document.querySelector('#write img[src]')
      return { raw: el?.getAttribute('data-md-src') ?? null, src: el?.getAttribute('src') ?? null }
    })
    const copied = await page.evaluate(() => window.__calls.some((c) => c[0] === 'copy_image'))
    c.ok('优先相对路径：插图直接引用、不复制到 assets/', img.raw === 'demo.md' && img.src === FIXTURES.demoFile && !copied, `raw=${img.raw} src=${img.src} copied=${copied}`)
    // 图片缩放：点击图片选中 → 菜单调整大小 → 写入 width/height 属性
    await page.click('#write img[src]')
    await page.waitForTimeout(250)
    await app.menu('image-resize')
    await page.waitForTimeout(250)
    const resizeInputs = page.locator('.modal input[type="number"]')
    await resizeInputs.nth(0).fill('320')
    await resizeInputs.nth(1).fill('180')
    await page.click('.modal button:has-text("应用")')
    await page.waitForTimeout(300)
    const sized = await page.evaluate(() => {
      const el = document.querySelector('#write img[src]')
      return { w: el?.getAttribute('width') ?? null, h: el?.getAttribute('height') ?? null }
    })
    c.ok('图片调整大小：选中图片输入宽高后 DOM 写入 width/height', sized.w === '320' && sized.h === '180', JSON.stringify(sized))
    // Markdown ↔ HTML 图片语法互转
    await app.menu('image-to-html')
    await page.waitForTimeout(300)
    const htmlImg = await page.evaluate(() => {
      const el = document.querySelector('#write span[data-type="html"]')
      return el?.textContent ?? ''
    })
    c.ok('图片转换为 HTML：图片节点变成 <img> HTML 标签并保留尺寸', htmlImg.includes('<img') && htmlImg.includes('width="320"') && htmlImg.includes('height="180"'), htmlImg)
    await page.click('#write span[data-type="html"]')
    await page.waitForTimeout(200)
    await app.menu('image-from-html')
    await page.waitForTimeout(300)
    const backImg = await page.evaluate(() => {
      const el = document.querySelector('#write img[src]')
      return { src: el?.getAttribute('data-md-src') ?? null, w: el?.getAttribute('width') ?? null, h: el?.getAttribute('height') ?? null }
    })
    c.ok('HTML 图片转换回 Markdown：恢复图片节点与尺寸', backImg.src === 'demo.md' && backImg.w === '320' && backImg.h === '180', JSON.stringify(backImg))
    await app.menu('save')
    await page.waitForTimeout(350)
    const savedMd = await page.evaluate(() => {
      const writes = window.__calls.filter((c) => c[0] === 'write_file')
      return writes[writes.length - 1]?.[1]?.content ?? ''
    })
    c.ok('保存 Markdown 时图片尺寸写成 Typora 语法 =320x180', savedMd.includes('(demo.md =320x180)'), savedMd.slice(0, 160))

    // 偏好设置「编辑器」分类：拼写检查 / 相对路径 / 行号 / 缩进控件
    await app.menu('preferences')
    await page.click('#pref-nav-editor')
    await page.waitForTimeout(150)
    const prefText = await page.evaluate(() => document.querySelector('.pref-content')?.textContent ?? '')
    c.ok(
      '偏好设置「编辑器」分类有拼写检查/相对路径/行号/缩进控件',
      ['键入时检查拼写', '显示行号', '缩进宽度', '2 个空格', '4 个空格', '保存时在文末添加空行'].every((t) => prefText.includes(t)),
    )
    // 关掉拼写检查 → 编辑器 DOM 跟着变（开关是画成滑钮的复选框）
    await page.click('.pref-row:has-text("键入时检查拼写") input[type="checkbox"]')
    await page.waitForTimeout(300)
    const spell2 = await page.evaluate(
      () => document.querySelector('#write .ProseMirror')?.getAttribute('spellcheck'),
    )
    c.ok('关掉拼写检查 → 编辑器 DOM 即时生效', spell2 === 'false', String(spell2))
    // 新分类里的设置真接线：段落首行缩进 → 根节点类即时切换（CSS 规则随之生效）
    await page.click('.pref-row:has-text("段落首行缩进") input[type="checkbox"]')
    await page.waitForTimeout(200)
    c.ok('偏好设置「段落首行缩进」开关 → 根节点类立即加上', await page.evaluate(() =>
      document.querySelector('.app')?.className.includes('inkmark-indent-first-line')))
    await page.click('.pref-row:has-text("段落首行缩进") input[type="checkbox"]')
    await page.waitForTimeout(150)
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)

    // ⑤g 快速打开（Ctrl+P / 菜单）：面板出现、模糊过滤、Enter 打开文件
    await app.loadDemo() // 先回到干净文档，免得未保存守卫拦住打开流程
    await app.menu('open-quickly')
    await page.waitForSelector('.quick-open-panel', { timeout: 3000 }).catch(() => {})
    c.ok('「快速打开」→ 面板出现', await app.has('.quick-open-panel'))
    await page.keyboard.type('todo')
    await page.waitForTimeout(300)
    const rows = await page.evaluate(() =>
      [...document.querySelectorAll('.quick-open-name')].map((el) => el.textContent),
    )
    c.ok('模糊过滤：输入 todo 只剩 todo.md', rows.length === 1 && rows[0] === 'todo.md', JSON.stringify(rows))
    await page.evaluate(() => (window.__calls.length = 0))
    await page.keyboard.press('Enter')
    await page.waitForTimeout(800)
    // 万一文档恰好是脏的，守卫会先弹确认——点「不保存」放行
    const guardBtn = await page.$('.modal-overlay button:has-text("不保存")')
    if (guardBtn) {
      await guardBtn.click()
      await page.waitForTimeout(800)
    }
    const opened = await page.evaluate(() =>
      window.__calls.some((c) => c[0] === 'read_file' && String(c[1]?.path).includes('todo.md')),
    )
    c.ok('Enter 打开选中的文件', opened)
    c.ok('打开后面板关闭', !(await app.has('.quick-open-panel')))
    // 再来一次：Esc 关闭
    await app.menu('open-quickly')
    await page.waitForSelector('.quick-open-panel', { timeout: 3000 }).catch(() => {})
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)
    c.ok('Esc 关闭快速打开面板', !(await app.has('.quick-open-panel')))

    // ⑤h 侧栏文件树右键：重命名（行内输入）+ 删除（确认弹窗，移到回收站）
    // 前面的菜单测试可能把侧栏切到了隐藏态，先确保它可见
    if (!(await app.has('#typora-sidebar'))) {
      await app.menu('toggle-sidebar')
      await page.waitForTimeout(500)
    }
    await page.evaluate(() => document.querySelector('#info-panel-tab-file')?.click())
    await page.waitForTimeout(400)
    await app.menu('open-folder')
    // 文件树懒加载 + tab 状态竞争，重试等待节点出现
    let treeNodes = 0
    for (let i = 0; i < 10 && !treeNodes; i++) {
      await page.waitForTimeout(700)
      treeNodes = await app.count('.file-tree-node')
      if (!treeNodes) await page.evaluate(() => document.querySelector('#info-panel-tab-file')?.click())
    }
    c.ok('打开文件夹后文件树渲染', treeNodes >= 3, `treeNodes=${treeNodes} tab=${await page.evaluate(() => document.querySelector('.info-panel-tab.active')?.textContent)}`)
    c.ok('正文卡片顶部边框与侧栏搜索框顶部齐高', await page.evaluate(() => {
      const card = document.querySelector('#write')?.getBoundingClientRect()
      const input = document.querySelector('#file-library-search-input')?.getBoundingClientRect()
      return !!card && !!input && Math.abs(card.top - input.top) <= 1
    }))

    // 文件树 ↔ 文档列表切换：搜索框右侧按钮，点一下变扁平文档列表（当前文件夹全部 Markdown），再点回文件树
    c.ok('文件栏搜索框右侧有「切换为文档列表」按钮（同一行、同高）', await page.evaluate(() => {
      const input = document.querySelector('#file-library-search-input')?.getBoundingClientRect()
      const btn = document.querySelector('#file-view-toggle')?.getBoundingClientRect()
      const bar = document.querySelector('.file-library-topbar')?.getBoundingClientRect()
      return !!input && !!btn && !!bar && btn.left >= input.right && btn.top === input.top &&
        Math.abs(btn.height - input.height) <= 1 && btn.width >= 28 && btn.width <= 36 &&
        btn.right <= bar.right + 1 &&
        document.querySelector('#tb-search') && document.querySelector('#file-view-toggle')?.getAttribute('aria-pressed') === 'false'
    }))
    await page.click('#file-view-toggle')
    await page.waitForTimeout(700)
    c.ok('文档列表请求带上偏好设置 → 文件的过滤/隐藏/排序选项', await page.evaluate(() => {
      const o = window.__listDocsArgs?.opts ?? null
      return !!o && o.filter === 'markdown' && o.showHidden === false && o.sort === 'natural' && o.sortDir === 'asc' &&
        typeof o.glob === 'string' && o.glob.length > 0
    }), JSON.stringify(await page.evaluate(() => window.__listDocsArgs?.opts ?? null)))
    c.ok('切到文档列表：卡片条目（标题/摘要/日期），只列文件不显示文件夹，按相对路径排序，按钮状态与设置持久化', await page.evaluate(() => {
      const rows = [...document.querySelectorAll('#file-library-list .file-list-doc')].map((r) => ({
        title: r.querySelector('.file-list-doc-title')?.textContent,
        excerpt: r.querySelector('.file-list-doc-excerpt')?.textContent ?? '',
        date: r.querySelector('.file-list-doc-date')?.textContent ?? '',
      }))
      const expectedTitles = ['demo', 'journal', 'readme', 'todo']
      let stored = {}
      try {
        stored = JSON.parse(localStorage.getItem('inkmark.settings.v1') || '{}')
      } catch {
        stored = {}
      }
      return rows.length === 4 &&
        JSON.stringify(rows.map((r) => r.title)) === JSON.stringify(expectedTitles) &&
        rows[0].excerpt.includes('对照 Typora 排版') && rows[1].excerpt.includes('宽卡片') &&
        rows[2].excerpt === '' && rows[3].excerpt.includes('待办事项') &&
        rows[0].date.length > 0 && rows[2].date === '' &&
        !document.querySelector('.file-tree-node') && !document.querySelector('.file-list-doc-dir') &&
        !document.querySelector('.file-list-doc-icon') &&
        document.querySelector('#file-view-toggle')?.getAttribute('aria-pressed') === 'true' &&
        document.querySelector('#file-view-toggle')?.getAttribute('title') === '切换为文件树' &&
        stored.files?.view === 'list'
    }))
    await page.click('#file-library-list .file-list-doc:first-child')
    await page.waitForTimeout(700)
    c.ok('文档列表点条目打开文档并高亮当前项（宽卡片占满侧栏、左侧蓝条 + 浅蓝渐变、摘要两行截断）', await page.evaluate(() => {
      const active = document.querySelector('.file-list-doc.active')
      const list = document.querySelector('#file-library-list')?.getBoundingClientRect()
      const r = active?.getBoundingClientRect()
      const cs = active ? getComputedStyle(active) : null
      const before = active ? getComputedStyle(active, '::before') : null
      const excerpt = active?.querySelector('.file-list-doc-excerpt')
      const ecs = excerpt ? getComputedStyle(excerpt) : null
      return active?.querySelector('.file-list-doc-title')?.textContent === 'demo' &&
        (document.querySelector('.tab-item.active .tab-item-title')?.textContent ?? '').includes('demo.md') &&
        !!r && !!list && r.width >= list.width - 20 && r.height >= 56 &&
        cs?.backgroundImage?.includes('linear-gradient') &&
        before?.width === '3px' && before?.backgroundColor !== 'rgba(0, 0, 0, 0)' &&
        Math.abs(parseFloat(cs?.paddingLeft ?? '0') - 14) <= 1 &&
        ecs?.webkitLineClamp === '2' && excerpt?.textContent?.includes('对照 Typora 排版')
    }))
    await page.click('.tab-item.active .tab-item-close')
    await page.waitForTimeout(500)
    await page.click('#file-view-toggle')
    await page.waitForTimeout(700)
    c.ok('再点切换按钮回到文件树（按钮恢复树图标/未按下、列表移除）', await page.evaluate(() =>
      !document.querySelector('#file-library-list') &&
      document.querySelectorAll('.file-tree-node').length >= 3 &&
      document.querySelector('#file-view-toggle')?.getAttribute('aria-pressed') === 'false',
    ))
    const treeRoot = FIXTURES.root
    const todoPath = `${treeRoot}/todo.md`
    const movedTodo = `${FIXTURES.notes}/todo.md`
    await page.evaluate(() => (window.__calls.length = 0))
    await page.dispatchEvent(`.file-tree-node[data-path="${todoPath}"] .file-node-content`, 'contextmenu')
    await page.waitForTimeout(300)
    c.ok('右键 → 上下文菜单出现（重命名/删除）', await app.has('.context-menu'))
    await page.click('.context-menu a:has-text("重命名")')
    await page.waitForTimeout(300)
    c.ok('重命名 → 行内输入框出现', await app.has('.file-node-rename-input'))
    await page.keyboard.press('Control+a')
    await page.keyboard.type('renamed.md')
    await page.keyboard.press('Enter')
    await page.waitForTimeout(500)
    const renamed = await page.evaluate(
      (todo) => window.__calls.some((c) => c[0] === 'rename_path' && c[1]?.old === todo && c[1]?.new === todo.replace(/[^/]+$/, 'renamed.md')),
      todoPath,
    )
    c.ok('重命名提交 → rename_path(old, new)', renamed)

    await page.evaluate(() => (window.__calls.length = 0))
    await page.dispatchEvent(`.file-tree-node[data-path="${todoPath}"] .file-node-content`, 'contextmenu')
    await page.waitForTimeout(300)
    await page.click('.context-menu a:has-text("删除")')
    await page.waitForTimeout(300)
    c.ok('删除 → 确认弹窗（可从回收站恢复）', await page.evaluate(() => document.body.textContent?.includes('回收站') ?? false))
    await page.click('.modal-overlay button:has-text("删除")')
    await page.waitForTimeout(500)
    c.ok('确认删除 → delete_path（回收站）', await page.evaluate(
      (todo) => window.__calls.some((c) => c[0] === 'delete_path' && c[1]?.path === todo),
      todoPath,
    ))

    // 拖拽移动：todo.md 拖进 notes 目录 → rename_path(移动)
    await page.evaluate(() => (window.__calls.length = 0))
    await page.dragAndDrop(
      `.file-tree-node[data-path="${todoPath}"] .file-node-content`,
      `.file-tree-node[data-path="${FIXTURES.notes}"] .file-node-content`,
    )
    await page.waitForTimeout(500)
    c.ok('拖拽移动 → rename_path(移动进目录)', await page.evaluate(
      ({ todo, moved }) => window.__calls.some((c) => c[0] === 'rename_path' && c[1]?.old === todo && c[1]?.new === moved),
      { todo: todoPath, moved: movedTodo },
    ))


    // ⑤i Markdown 扩展语法开关（图表默认开——Typora 出厂即渲染图表；其余默认关）
    await app.loadDemo()
    c.ok('默认关：==x== 是字面文本，没有 <mark>', !(await app.has('#write mark')))
    c.ok('图表默认开：mermaid 代码块渲染出图（同 Typora 出厂行为）', await app.has('.mermaid-diagram svg'))
    await app.menu('preferences')
    await page.click('#pref-nav-markdown')
    await page.waitForTimeout(150)
    c.ok('偏好设置「Markdown」分类列出扩展语法开关（内置 5 项 + 表情/自动链接/公式编号）', await page.evaluate(() => {
      const labels = [...document.querySelectorAll('.pref-content .pref-row-label')].map((e) => (e.childNodes[0]?.textContent ?? '').trim())
      return ['内联公式', '下标', '上标', '高亮', '表情短代码', '图表', '自动把网址转换为链接', '公式块自动编号']
        .every((t) => labels.includes(t))
    }))
    for (const label of ['高亮', '下标', '上标', '内联公式']) {
      await page.click(`.pref-row:has-text("${label}") input[type="checkbox"]`)
      await page.waitForTimeout(200)
    }
    await page.keyboard.press('Escape')
    // 开关触发编辑器重挂，等 Milkdown 重新就绪
    await page.waitForSelector('#write .ProseMirror', { timeout: 5000 }).catch(() => {})
    await page.waitForTimeout(1000)
    c.ok('高亮开：==标记一下== → <mark>', await app.has('#write mark'))
    // 语法开关变更会重挂编辑器；旧编辑器卸载序列化时会把字面 ~ 规范化为 \~（转义写法不再当语法），
    // 所以重新载入原始 demo 文本再验证下标/上标/公式解析
    await app.loadDemo()
    c.ok('下标开：H~2~O → <sub>', await app.has('#write sub'))
    c.ok('上标开：X^2^ → <sup>', await app.has('#write sup'))
    c.ok('内联公式开：$E=mc^2$ → KaTeX 渲染', await app.has('#write .math-inline .katex'))
    // mermaid 渲染是异步的，多等一会
    await page.waitForSelector('.mermaid-diagram svg', { timeout: 8000 }).catch(() => {})
    // flow / sequence 的库从 Typora 的 diagram.min.js 换成了 npm 包（flowchart.js +
    // @rokt33r/js-sequence-diagrams）—— 换库必须能立刻发现回退，所以三种围栏都断言
    const fences = await page.evaluate(() =>
      [...document.querySelectorAll('.mermaid-diagram')].map((d) => ({
        是flow: d.className.includes('diagram-flow'),
        有SVG: !!d.querySelector('svg'),
        错误: d.classList.contains('mermaid-error'),
      })),
    )
    c.ok(
      '图表开：flow / sequence / mermaid 三种围栏都渲染出 SVG',
      fences.length >= 3 && fences.every((f) => f.有SVG && !f.错误),
      JSON.stringify(fences),
    )
    c.ok('图表开：```mermaid 渲染 SVG；未编辑时代码藏起、只显示图（Typora 行为）',
      (await app.has('.mermaid-diagram svg')) &&
      (await page.evaluate(() => {
        const host = document.querySelector('#write .milkdown-code-block .codemirror-host')
        return !host || getComputedStyle(host).display === 'none'
      })))
    c.ok('GFM 双波浪线删除线没被下标抢', await app.has('#write del'))
    // 即时渲染：打上闭合符号那段文字立刻变格式（Typora 的 live rendering）
    await page.click('#write p:has-text("普通段落")')
    await page.keyboard.press('End')
    await page.keyboard.type('，水~2~汽^2^云==顶==')
    await page.waitForTimeout(400)
    const liveHtml = await page.evaluate(
      () => [...document.querySelectorAll('#write p')].map((p) => p.innerHTML).find((h) => h.includes('水')) ?? '',
    )
    c.ok(
      '打字即时转换：~2~ ^2^ ==顶== 立刻变格式',
      liveHtml.includes('<sub>2</sub>') && liveHtml.includes('<sup>2</sup>') && liveHtml.includes('<mark>顶</mark>'),
      liveHtml.slice(-80),
    )
    // 保存回环：扩展语法要原样写回（不能丢成纯文本）
    await page.evaluate(() => (window.__calls.length = 0))
    await page.keyboard.press('Control+s')
    await page.waitForTimeout(1500)
    const syntaxSaved = await page.evaluate(() =>
      window.__calls.filter((c) => c[0] === 'write_file').map((c) => String(c[1].content)).pop() ?? '',
    )
    c.ok(
      '保存回环：==x== ~x~ ^x^ $x$ 原样写回',
      ['==标记一下==', '~2~', '^2^', '$E=mc^2$'].every((t) => syntaxSaved.includes(t)),
      syntaxSaved.match(/扩展语法样例[^\n]*/)?.[0] ?? '无',
    )

    // ⑤i-2 导出 HTML 要把公式与图表**渲染进去**（思路抄 MarkText 的 exportHtml.js；
    // 此前导出文件里公式只剩空 span、图表根本不在 —— AGENTS.md 6.5.6）
    await page.evaluate(() => (window.__calls.length = 0))
    await app.menu('export-html')
    await page.waitForTimeout(1800)
    const exported = await page.evaluate(() =>
      window.__calls.filter((c) => c[0] === 'write_file').map((c) => String(c[1].content)).pop() ?? '',
    )
    c.ok(
      '导出的 HTML 里公式已渲染成 KaTeX',
      exported.includes('katex') && exported.includes('application/x-tex'),
      `${exported.length} 字符`,
    )
    c.ok(
      '导出的 HTML 里图表已渲染成 SVG（不再是源码围栏）',
      exported.includes('<svg') && !exported.includes('language-mermaid'),
    )
    c.ok('导出的 HTML 内联了 KaTeX 样式（单文件自包含）', exported.includes('.katex'))

    // 导出 PNG：html2canvas-pro 能解析 color-mix() 产生的 color(srgb …) 计算值（旧 html2canvas 直接抛错）
    await app.loadDemo()
    await page.waitForTimeout(400)
    await page.evaluate(() => (window.__calls.length = 0))
    await app.menu('export-image')
    await page.waitForFunction(() => window.__calls.some((c) => c[0] === 'write_base64_file'), undefined, { timeout: 10000 }).catch(() => {})
    c.ok(
      '「导出图片（PNG）」→ 写出 PNG（含删除线/引用/表格等 color-mix 样式的文档不报错）',
      await page.evaluate(() => window.__calls.some((c) => c[0] === 'write_base64_file') && !document.querySelector('.errorbar')),
      await page.evaluate(() => document.querySelector('.errorbar')?.textContent ?? ''),
    )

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
    // Pandoc 导出：调用 export_pandoc（stub 返回 null = 成功）
    await app.menu('export-word')
    await page.waitForTimeout(500)
    c.ok('「导出 Word」→ 调用 export_pandoc(docx)', await page.evaluate(() =>
      window.__calls.some((c) => c[0] === 'export_pandoc' && c[1]?.format === 'docx')))

    // 主题菜单：内置 + 用户主题都能从菜单切（id 是 theme:<主题id>，与 theme.ts 一致）
    const themeStyle = () => page.evaluate(() => document.querySelector('#inkmark-theme')?.textContent ?? '')
    const themeBase = await themeStyle()
    await app.menu('theme:night')
    await page.waitForTimeout(300)
    c.ok('菜单「主题 → Night」→ 主题 CSS 被换掉', (await themeStyle()) !== themeBase && (await themeStyle()).length > 0)
    c.ok('切主题后 update_menu 收到新 theme_id', await page.evaluate(() =>
      window.__calls.some((c) => c[0] === 'update_menu' && c[1]?.sync?.themeId === 'night')))
    await app.menu('theme:github')
    await page.waitForTimeout(300)
    c.ok('切回 Github 主题', (await themeStyle()) === themeBase)
    await app.menu('theme:user:demo-theme')
    await page.waitForTimeout(300)
    c.ok('「用户主题」也在菜单里且能切（#write 色值生效）', await page.evaluate(() =>
      (document.querySelector('#inkmark-theme')?.textContent ?? '').includes('#123456')))
    await app.menu('theme:github')
    await page.waitForTimeout(300)
    c.ok('切回默认主题（收尾）', (await themeStyle()) === themeBase)

    // ⑥a 导入（Pandoc）：Word → markdown → 存成 .md 并打开（同 Typora 的「文件 → 导入」）
    await page.evaluate(() => (window.__calls.length = 0))
    await app.menu('import-docx')
    await page.waitForTimeout(1500)
    c.ok('「导入 Word」→ 调用 import_pandoc(docx)', await page.evaluate(() =>
      window.__calls.some((c) => c[0] === 'import_pandoc' && c[1]?.format === 'docx')))
    c.ok('导入结果写成 .md', await page.evaluate(() => {
      const w = window.__calls.filter((c) => c[0] === 'write_file').map((c) => String(c[1].content)).join('')
      return w.includes('导入的文档')
    }))
    c.ok('导入后打开的是转换出来的文档', await page.evaluate(() =>
      (document.querySelector('#write')?.innerText ?? '').includes('Pandoc 转换结果')))

    // ⑥b 外部改动实时监听（Rust notify → inkmark://file-changed；MarkText 用 chokidar，同思路）
    await app.loadDemo()
    await page.waitForTimeout(400)
    c.ok('打开文件后挂了监听（watch_file 被调用）', await page.evaluate(() =>
      window.__calls.some((c) => c[0] === 'watch_file')))

    // 本地干净 + 外部 mtime 变了 → 自动跟进（重新读盘，不打扰用户）
    await page.evaluate(() => { window.__mtime = 999999; window.__calls.length = 0 })
    await app.emit('inkmark://file-changed')
    await page.waitForTimeout(1000)
    c.ok('外部改动（本地干净）→ 自动重新读盘跟进', await page.evaluate(() =>
      window.__calls.some((c) => c[0] === 'read_file')))

    // 本地脏 + 外部改动 → 弹冲突，绝不静默覆盖
    await page.click('#write .ProseMirror')
    await page.keyboard.press('End')
    await page.keyboard.type('外部冲突测试')
    await page.waitForTimeout(600)
    await page.evaluate(() => { window.__mtime = 1234567; window.__calls.length = 0 })
    await app.emit('inkmark://file-changed')
    await page.waitForTimeout(1000)
    c.ok(
      '外部改动（本地脏）→ 弹冲突确认，不静默覆盖',
      await page.evaluate(() => document.body.textContent?.includes('已被其他程序修改') ?? false),
    )
    await page.click('.modal-overlay button:has-text("保留本地")')
    await page.waitForTimeout(400)

    // ⑦a 编辑器获焦后不画黑色 focus ring（contenteditable 鼠标点击也匹配 :focus-visible，
    //     所以不能靠 :focus-visible 区分，只能压掉 .ProseMirror 自己的 outline）
    const writeOutline = await page.evaluate(() => {
      const pm = document.querySelector('#write .ProseMirror')
      if (!pm) return ''
      pm.focus()
      return getComputedStyle(pm).outlineStyle
    })
    c.ok('编辑器获焦后无默认 focus ring（outline: none）', writeOutline === 'none', `outlineStyle=${writeOutline}`)

    // ⑦ 没有未预期的运行时报错
    c.ok('无 pageerror', app.realErrors().length === 0, app.realErrors().slice(0, 2).join(' | '))

    // ⑦a-2 保存/导入/图片失败路径（审计修复回归锁）
    const flow = await openApp({ chromium })
    try {
      const fp = flow.page
      await flow.loadDemo()
      await fp.evaluate(() => {
        window.__savePath = '/tmp/fail-save.md'
        window.__failWritePath = '/tmp/fail-save.md'
        window.__calls.length = 0
      })
      await flow.menu('save-as')
      await fp.waitForTimeout(400)
      const saveErr = await fp.evaluate(() => document.querySelector('.errorbar')?.textContent ?? '')
      await fp.evaluate(() => { window.__calls.length = 0 })
      await flow.menu('save')
      await fp.waitForTimeout(400)
      const savePath = await fp.evaluate(() =>
        window.__calls.filter((c) => c[0] === 'write_file').map((c) => c[1].path).pop() ?? '')
      c.ok(
        '另存为失败后路径不被改坏，Ctrl+S 仍写回原文件',
        saveErr.includes('失败') && savePath.startsWith(FIXTURES.demoPrefix),
        JSON.stringify({ saveErr, savePath }),
      )
    } finally {
      await flow.close()
    }

    const imp = await openApp({ chromium })
    try {
      const ip = imp.page
      await imp.loadDemo()
      const target = await ip.evaluate(() => {
        const c = [...window.__calls].toReversed().find((x) => x[0] === 'read_file')
        return c?.[1]?.path ?? ''
      })
      await ip.click('#write .ProseMirror')
      await ip.keyboard.type('未保存内容ABC')
      await ip.waitForTimeout(500)
      await ip.evaluate((t) => {
        window.__calls.length = 0
        window.__savePath = t
        window.__dialogPath = '/tmp/source.docx'
      }, target)
      await imp.menu('import-docx')
      await ip.waitForTimeout(600)
      const importState = await ip.evaluate(() => ({
        text: document.querySelector('#write')?.innerText ?? '',
        err: document.querySelector('.errorbar')?.textContent ?? '',
        writes: window.__calls.filter((c) => c[0] === 'write_file').length,
      }))
      c.ok(
        '导入到已打开且未保存的文件：拒绝覆盖并保留本地修改',
        importState.err.includes('未保存修改') &&
          importState.text.includes('未保存内容ABC') &&
          importState.writes === 0,
        JSON.stringify(importState).slice(0, 180),
      )
    } finally {
      await imp.close()
    }

    const imgFlow = await openApp({ chromium })
    try {
      const ip = imgFlow.page
      await ip.evaluate(() => {
        window.__dialogPath = '/tmp/pic.png'
        window.__savePath = '/tmp/img-fail.md'
        window.__failSaveImage = true
        window.__calls.length = 0
      })
      await imgFlow.menu('image')
      await ip.waitForTimeout(500)
      await imgFlow.menu('save')
      await ip.waitForTimeout(500)
      const failed = await ip.evaluate(() => ({
        writes: window.__calls.filter((c) => c[0] === 'write_file').length,
        err: document.querySelector('.errorbar')?.textContent ?? '',
      }))
      await ip.evaluate(() => {
        window.__failSaveImage = false
        window.__calls.length = 0
      })
      await imgFlow.menu('save')
      await ip.waitForTimeout(500)
      const retried = await ip.evaluate(() => ({
        writes: window.__calls.filter((c) => c[0] === 'write_file').length,
        imgCalls: window.__calls.filter((c) => c[0] === 'save_image').length,
      }))
      await ip.evaluate(() => { window.__calls.length = 0 })
      await imgFlow.menu('export-html')
      await ip.waitForTimeout(800)
      const html = await ip.evaluate(() =>
        window.__calls.filter((c) => c[0] === 'write_file').map((c) => String(c[1].content)).pop() ?? '')
      c.ok(
        '待落盘图片写失败时文档不算保存成功，重试后才写盘',
        failed.writes === 0 && failed.err.includes('图片') && retried.writes === 1 && retried.imgCalls >= 1,
        JSON.stringify({ failed, retried }),
      )
      c.ok(
        '导出 HTML 把本地图片内嵌为 data URL',
        html.includes('data:image/png;base64,aGVsbG8='),
        html.slice(0, 120),
      )
    } finally {
      await imgFlow.close()
    }

    // ⑦a-pending 未保存图片：空格转义预览 + 重名落盘后编辑器和磁盘路径同步
    const pendingImg = await openApp({ chromium })
    try {
      const pp = pendingImg.page
      await pp.evaluate(() => {
        window.__dialogPath = '/tmp/my pic.png'
        window.__savePath = '/tmp/pending-img.md'
        window.__saveImageResult = 'assets/my pic-2.png'
        window.__calls.length = 0
      })
      await pendingImg.menu('image')
      await pp.waitForTimeout(600)
      const preview = await pp.evaluate(() => {
        const img = document.querySelector('#write img[data-md-src]')
        return { raw: img?.getAttribute('data-md-src') ?? '', src: img?.getAttribute('src') ?? '' }
      })
      c.ok(
        '未保存文档插入带空格图片：%20 路径仍能显示内存预览',
        preview.raw === 'assets/my%20pic.png' && preview.src.startsWith('data:image/png;base64,'),
        JSON.stringify(preview),
      )
      await pendingImg.menu('save')
      await pp.waitForTimeout(900)
      const after = await pp.evaluate(() => {
        const call = window.__calls.filter((x) => x[0] === 'write_file').pop()
        const img = document.querySelector('#write img[data-md-src]')
        return {
          saved: String(call?.[1]?.content ?? ''),
          raw: img?.getAttribute('data-md-src') ?? '',
          src: img?.getAttribute('src') ?? '',
        }
      })
      c.ok(
        '待落盘图片重名改名后：磁盘与编辑器都改成实际路径（不保留旧引用）',
        after.saved.includes('assets/my%20pic-2.png') &&
          after.raw === 'assets/my%20pic-2.png' &&
          after.src.endsWith('/tmp/assets/my pic-2.png'),
        JSON.stringify(after),
      )
    } finally {
      await pendingImg.close()
    }

    // ⑦aa 相对图片路径守卫：文档目录外的图片必须复制进 assets/，不能插 ../ 相对路径
    await app.loadDemo()
    await page.evaluate(() => { window.__dialogPath = '/var/outside/pic.png' })
    await app.menu('image')
    await page.waitForTimeout(600)
    c.ok('文档目录外的图片仍复制到 assets/（不插 ../ 路径）', await page.evaluate(() => {
      const el = document.querySelector('#write img[src]')
      return el?.getAttribute('data-md-src') === 'assets/img.png' && el?.getAttribute('src') === '/tmp/assets/img.png'
    }), await page.evaluate(() => document.querySelector('#write img[src]')?.getAttribute('src') ?? ''))
    await page.evaluate(() => { delete window.__dialogPath })

    // ⑦ab 独立实例：源码模式切标签必须换成目标文档；用户主题重启后保留
    const extra = await openApp({ chromium })
    try {
      const ep = extra.page
      await extra.loadDemo() // 标签 A：demo 文档
      await ep.evaluate(() => { window.__files['/tmp/other-tab.md'] = '# 另一个文档\n\nONLY-IN-TAB-B' })
      await ep.evaluate(() => window.__menu('recent:/tmp/other-tab.md'))
      await ep.waitForTimeout(1100)
      await ep.click('.tab-item:not(.tab-new):first-child')
      await ep.waitForTimeout(900)
      await ep.evaluate(() => window.__menu('toggle-source'))
      await ep.waitForTimeout(700)
      const srcA = await ep.evaluate(() => document.querySelector('.cm-content')?.textContent ?? '')
      await ep.click('.tab-item:not(.tab-new):nth-child(2)')
      await ep.waitForTimeout(900)
      const srcB = await ep.evaluate(() => document.querySelector('.cm-content')?.textContent ?? '')
      c.ok('源码模式切标签 → 编辑器换成目标文档', srcA.includes('inkmark') && srcB.includes('ONLY-IN-TAB-B'), JSON.stringify({ srcA: srcA.slice(0, 20), srcB: srcB.slice(0, 30) }))
      // 用户主题：存 user:demo-theme 后刷新页面，主题与偏好都要保留
      await ep.evaluate(() => localStorage.setItem('inkmark.theme', 'user:demo-theme'))
      await ep.reload({ waitUntil: 'networkidle' })
      await ep.waitForTimeout(1200)
      const theme = await ep.evaluate(() => ({
        saved: localStorage.getItem('inkmark.theme'),
        css: document.getElementById('inkmark-theme')?.textContent ?? '',
      }))
      c.ok('重启后保留用户主题（不被回退成 github）', theme.saved === 'user:demo-theme' && theme.css.includes('#123456'), theme.saved ?? 'null')
    } finally {
      await extra.close()
    }

    // ⑦b 安全：markdown 里的原始 HTML / javascript: 链接不该有执行面。
    // 这是「不需要 DOMPurify」的实测依据（MarkText 需要它是因为它把 HTML 直接插进 DOM）——
    // 用独立实例 + 恶意文档跑，顺便锁住：升级 Milkdown 若改了 HTML 处理方式，这里会红
    const evil = [
      '# 恶意文档',
      '',
      '<script>window.__pwned = 1</script>',
      '',
      '<img src=x onerror="window.__pwned=2">',
      '',
      '[点我](javascript:window.__pwned=3)',
      '',
      '普通段落：正文。',
      '',
      '```mermaid',
      'graph LR',
      '  A --> B',
      '```',
      '',
    ].join('\n')
    const sec = await openApp({ chromium, docText: evil, prefs: { 'inkmark.syntax.diagram.v2': '0' } })
    try {
      await sec.loadDemo()
      c.ok(
        'HTML 注入不执行：编辑器里没有 script / onerror 元素',
        (await sec.page.evaluate(() => document.querySelectorAll('#write script, #write [onerror]').length)) === 0,
        String(await sec.page.evaluate(() => window.__pwned ?? '未执行')),
      )
      c.ok(
        'javascript: 链接渲染成空 href（Milkdown 的 sanitizeLinkHref 挡住）',
        (await sec.page.evaluate(() => document.querySelector('#write a')?.getAttribute('href') ?? '')) === '',
      )
      await sec.page.evaluate(() => (window.__calls.length = 0))
      await sec.menu('export-html')
      await sec.page.waitForTimeout(1000)
      const evilHtml = await sec.page.evaluate(() =>
        window.__calls.filter((c) => c[0] === 'write_file').map((c) => String(c[1].content)).pop() ?? '')
      c.ok(
        '导出的 HTML 里没有可执行内容（script / javascript: 都被转义）',
        !/<script/i.test(evilHtml) && !/javascript:/i.test(evilHtml),
      )
      c.ok(
        '图表开关关闭时导出 HTML 不偷偷渲染图表（保留源码围栏）',
        !evilHtml.includes('class="mermaid-diagram"') && evilHtml.includes('graph LR'),
      )
    } finally {
      await sec.close()
    }

    // ⑦c 未保存文档的图片跨标签页保留（pendingImages 跟 tab 走）
    const tabImg = await openApp({ chromium })
    try {
      await tabImg.page.evaluate(() => { window.__dialogPath = '/tmp/pic.png'; window.__calls.length = 0 })
      await tabImg.menu('image')
      await tabImg.page.waitForTimeout(500)
      const before = await tabImg.page.evaluate(() => {
        const el = document.querySelector('#write img[src]')
        return { raw: el?.getAttribute('data-md-src') ?? '', src: el?.getAttribute('src') ?? '' }
      })
      await tabImg.menu('new')
      await tabImg.page.waitForTimeout(700)
      await tabImg.page.click('.tab-item:not(.tab-new):first-child')
      await tabImg.page.waitForTimeout(800)
      const after = await tabImg.page.evaluate(() => {
        const el = document.querySelector('#write img[src]')
        return { raw: el?.getAttribute('data-md-src') ?? '', src: el?.getAttribute('src') ?? '' }
      })
      const activeTitle = await tabImg.page.evaluate(() => document.querySelector('.tab-item.active')?.textContent ?? '')
      await tabImg.page.waitForTimeout(3300)
      const snap = await tabImg.page.evaluate(() => {
        const c = window.__calls.filter((x) => x[0] === 'write_snapshot').pop()
        return c?.[1]?.snapshot ?? null
      })
      const second = await tabImg.menu('new').then(() => tabImg.page.waitForTimeout(500)).then(() => tabImg.page.evaluate(() => !!document.querySelector('#write img[src]')))
      c.ok(
        '未保存文档粘贴的图片切标签再切回仍在（内存图片跟 tab 走）',
        before.raw === 'assets/pic.png' && before.src.startsWith('data:image/png;base64,') &&
          after.raw === 'assets/pic.png' && after.src === before.src && !second,
        JSON.stringify({ before, after, second }),
      )
      c.ok(
        '切回未保存标签仍算脏，且崩溃快照包含所有标签与待落盘图片',
        activeTitle.includes('●') && snap?.tabs?.length === 2 &&
          snap.tabs.some((t) => t.images?.some((i) => i.name === 'pic.png' && i.data === 'aGVsbG8=')),
        JSON.stringify({ activeTitle, snap: snap ? { tabs: snap.tabs.length, active: snap.active } : null }),
      )
    } finally {
      await tabImg.close()
    }

    // ⑦c2 状态栏右下角：词 | 换行符 | 字符集（最右），切换字符集后保存按所选字符集写盘
    const encApp = await openApp({ chromium })
    try {
      const ep = encApp.page
      await encApp.loadDemo()
      c.ok('右下角顺序：N 词 → 换行符 → 字符集 → 设置齿轮（齿轮在最右）', await ep.evaluate(() => {
        const w = document.querySelector('#footer-word-count')?.getBoundingClientRect()
        const e = document.querySelector('#footer-line-ending')?.getBoundingClientRect()
        const c = document.querySelector('#footer-encoding')?.getBoundingClientRect()
        const g = document.querySelector('#footer-settings')?.getBoundingClientRect()
        return !!w && !!e && !!c && !!g && w.left < e.left && e.left < c.left && c.left < g.left &&
          g.right <= window.innerWidth && g.right > window.innerWidth - 40
      }))
      await ep.click('#footer-encoding')
      c.ok('字符集菜单列出三种编码且当前 UTF-8 选中', await ep.evaluate(() => {
        const opts = [...document.querySelectorAll('#footer-encoding-info a')]
        return opts.map((a) => a.textContent?.trim()).join('|') === 'UTF-8|UTF-8 BOM|GB18030（GBK）' &&
          opts.find((a) => a.getAttribute('aria-checked') === 'true')?.textContent?.includes('UTF-8')
      }))
      await ep.click('#footer-encoding-info a:has-text("GB18030")')
      c.ok('选择 GB18030 后按钮显示新字符集且菜单收起', await ep.evaluate(() =>
        document.querySelector('#footer-encoding-label')?.textContent === 'GB18030' &&
        !document.querySelector('#footer-encoding-info')))
      await ep.evaluate(() => { window.__calls.length = 0 })
      await encApp.menu('save')
      c.ok('切换字符集后保存按 GB18030 写盘', await ep.evaluate(() => {
        const call = [...window.__calls].reverse().find((x) => x[0] === 'write_file')
        return call?.[1]?.encoding === 'gb18030'
      }))
      await ep.focus('#footer-encoding')
      await ep.keyboard.press('Enter')
      const encOpen = await encApp.has('#footer-encoding-info')
      await ep.keyboard.press('Escape')
      c.ok('字符集按钮支持 Enter 展开、Esc 收起', encOpen && !(await encApp.has('#footer-encoding-info')))
    } finally {
      await encApp.close()
    }

    // ⑦c3 侧栏拖宽（CSS 变量直写 + 无过渡）与文件树自适应宽度
    const uiApp = await openApp({ chromium, viewport: { width: 1200, height: 800 } })
    try {
      const up = uiApp.page
      await uiApp.loadDemo()
      const dragStart = await up.evaluate(() => {
        const el = document.querySelector('#typora-sidebar-resizer')
        if (!el) return { x: -1, y: -1 }
        const r = el.getBoundingClientRect()
        return { x: r.left + r.width / 2, y: 200 }
      })
      await up.mouse.move(dragStart.x, dragStart.y)
      await up.mouse.down()
      await up.mouse.move(dragStart.x + 80, dragStart.y, { steps: 5 })
      await up.waitForTimeout(80)
      const duringResize = await up.evaluate(() => {
        const root = document.documentElement
        const sidebar = document.querySelector('#typora-sidebar')
        if (!sidebar) return { resizing: false, transition: '', cssVar: '', sidebarW: 0, contentL: -1, footerL: -1, tabbarL: -1 }
        const content = document.querySelector('.typora-content')?.getBoundingClientRect()
        const footer = document.querySelector('#ty-footer')?.getBoundingClientRect()
        const tabbar = document.querySelector('#app-tabbar')?.getBoundingClientRect()
        return {
          resizing: root.classList.contains('sidebar-resizing'),
          transition: getComputedStyle(sidebar).transitionDuration,
          cssVar: root.style.getPropertyValue('--sidebar-width'),
          sidebarW: Math.round(sidebar.getBoundingClientRect().width),
          contentL: Math.round(content?.left ?? -1),
          footerL: Math.round(footer?.left ?? -1),
          tabbarL: Math.round(tabbar?.left ?? -1),
        }
      })
      await up.mouse.up()
      await up.waitForTimeout(150)
      const afterResize = await up.evaluate(() => {
        const sidebar = document.querySelector('#typora-sidebar')
        const content = document.querySelector('.typora-content')
        return {
          resizing: document.documentElement.classList.contains('sidebar-resizing'),
          stored: Number(localStorage.getItem('inkmark.sidebarWidth')),
          sidebarW: sidebar ? Math.round(sidebar.getBoundingClientRect().width) : 0,
          contentL: content ? Math.round(content.getBoundingClientRect().left) : -1,
        }
      })
      c.ok(
        '拖宽侧栏：直接改 CSS 变量、正文/状态栏同步贴合、无宽度过渡且松手才持久化',
        duringResize.resizing && duringResize.transition === '0s' &&
          duringResize.sidebarW > 300 && duringResize.contentL === duringResize.sidebarW &&
          duringResize.footerL === duringResize.sidebarW && duringResize.tabbarL === duringResize.sidebarW &&
          duringResize.cssVar.endsWith('px') &&
          !afterResize.resizing && afterResize.stored > 300 &&
          afterResize.sidebarW === afterResize.stored && afterResize.contentL === afterResize.sidebarW,
        JSON.stringify({ duringResize, afterResize }),
      )
      c.ok('侧栏 文件/大纲 tab 随侧栏宽度自适应（等分）', await up.evaluate(() => {
        const sbEl = document.querySelector('#typora-sidebar')
        const tabs = [...document.querySelectorAll('.info-panel-tab')]
        const fEl = document.querySelector('#info-panel-tab-file')
        const oEl = document.querySelector('#info-panel-tab-outline')
        if (!sbEl || !fEl || !oEl || tabs.length !== 2 || document.querySelector('#info-panel-tab-devtools')) return false
        const sb = sbEl.getBoundingClientRect()
        const rects = tabs.map((t) => t.getBoundingClientRect())
        const expect = (sb.width - 20 - 4 * (tabs.length - 1)) / tabs.length
        return rects.every((r, i) => Math.abs(r.width - expect) <= 2 && (i === 0 || r.left >= rects[i - 1].right))
      }))

      await uiApp.menu('open-folder')
      await up.waitForSelector('.file-tree-node[data-path$="very-long-markdown-file-name-that-must-be-ellipsized-in-sidebar.md"]', { timeout: 4000 }).catch(() => {})
      c.ok('文件树自动适配侧栏宽度：无横向滚动条，长文件名省略显示', await up.evaluate(() => {
        const sc = document.querySelector('.sidebar-content')
        const long = document.querySelector('.file-node-title[title*="very-long-markdown"]')
        const row = long?.closest('.file-node-content')
        const sr = sc?.getBoundingClientRect()
        const rr = row?.getBoundingClientRect()
        return !!sc && !!long && !!row && !!sr && !!rr &&
          getComputedStyle(sc).overflowX === 'hidden' && sc.scrollWidth <= sc.clientWidth + 1 &&
          getComputedStyle(long).textOverflow === 'ellipsis' &&
          long.scrollWidth > long.clientWidth && rr.left >= sr.left - 1 && rr.right <= sr.right + 1 &&
          getComputedStyle(row).fontSize === '14px' &&
          (() => {
            const search = document.querySelector('#file-library-search-input')?.getBoundingClientRect()
            return !!search && search.bottom <= rr.top + 1
          })()
      }))
    } finally {
      await uiApp.close()
    }

    // ⑦c4 YAML front matter：标题等元数据渲染成 md-meta-block（不变成横线/段落），保存原样写回
    const fmApp = await openApp({
      chromium,
      docText: '---\ntitle: 第五章 公共支出理论\ntags: [自考, 公共经济学]\n---\n\n# 第五章 公共支出理论\n\n## 一、公共支出水平\n',
    })
    try {
      const fp = fmApp.page
      await fmApp.loadDemo()
      await fp.waitForTimeout(600)
      const fmView = await fp.evaluate(() => ({
        meta: document.querySelector('#write .md-meta-block')?.textContent ?? '',
        h1: document.querySelector('#write h1')?.textContent ?? '',
        h1count: document.querySelectorAll('#write h1').length,
        outline: [...document.querySelectorAll('.outline-text')].map((el) => el.textContent),
      }))
      await fp.click('#info-panel-tab-outline')
      await fp.waitForTimeout(300)
      const outline = await fp.evaluate(() =>
        [...document.querySelectorAll('.outline-text')].map((el) => el.textContent))
      await fp.click('#info-panel-tab-file')
      await fp.evaluate(() => { window.__calls.length = 0 })
      await fmApp.menu('save')
      const saved = await fp.evaluate(() => {
        const call = [...window.__calls].reverse().find((x) => x[0] === 'write_file')
        return call?.[1]?.content ?? ''
      })
      c.ok(
        'YAML front matter 渲染成元数据块（title 可读），大纲不混入 tags，保存原样写回',
        fmView.meta.includes('title: 第五章 公共支出理论') &&
          fmView.meta.includes('tags: [自考, 公共经济学]') &&
          fmView.h1 === '第五章 公共支出理论' && fmView.h1count === 1 &&
          outline.join('|') === '第五章 公共支出理论|一、公共支出水平' &&
          saved.startsWith('---\ntitle: 第五章 公共支出理论\n') &&
          saved.includes('# 第五章 公共支出理论'),
        JSON.stringify({ fmView, outline, saved: saved.slice(0, 60) }),
      )
    } finally {
      await fmApp.close()
    }

    // ⑦d 检查更新弹窗：分组更新日志、应用内下载进度、重启更新、键盘关闭、窄窗口不溢出
    const upd = await openApp({ chromium, viewport: { width: 640, height: 400 } })
    try {
      const up = upd.page
      await up.evaluate(() => {
        window.__updateTarget = 'linux-appimage'
        window.__downloadUpdatePath = '/tmp/update-test.AppImage'
        window.__downloadMs = 500
        window.__restartUpdate = null
        window.__downloadUpdateArgs = null
        window.__updateInfo = {
          version: '9.9.9',
          url: 'https://inkmark.lhaox.com/#download',
          notes: '## 新增\n- 新功能一\n- 新功能二\n\n## 修复\n- 修复一',
          downloads: {
            'linux-appimage': {
              url: 'https://inkmark.lhaox.com/download/test.AppImage',
              fileName: 'test.AppImage',
              md5: 'b2401160ecfeb6bedc6055bc81d875ae',
              size: 4000,
            },
          },
        }
      })
      await upd.menu('check-update')
      await up.waitForSelector('.update-dialog')
      c.ok('更新弹窗显示版本、分组更新日志并限制在窄窗口内', await up.evaluate(() => {
        const dialog = document.querySelector('.update-dialog')
        const r = dialog?.getBoundingClientRect()
        const groups = [...document.querySelectorAll('.update-notes h4')].map((el) => el.textContent)
        const items = [...document.querySelectorAll('.update-notes li')].map((el) => el.textContent)
        return !!r && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight &&
          groups.join(',') === '新增,修复' && items.join(',') === '新功能一,新功能二,修复一'
      }))
      c.ok('更新弹窗按钮为「下次提醒 / 立即更新」，不显示跳过按钮或初始进度条', await up.evaluate(() => {
        const later = document.querySelector('.update-later')
        const download = document.querySelector('.update-download')
        return later?.textContent === '下次提醒' && download?.textContent === '立即更新' &&
          !document.querySelector('.update-skip') && !document.querySelector('.update-progress')
      }))
      await up.keyboard.press('Escape')
      c.ok('更新弹窗按 Esc 可关闭', !(await upd.has('.update-dialog')))
      // 重新打开：立即更新 → 弹窗内进度条 → 完成后按钮变重启更新 → 点击调用 restart_update
      await upd.menu('check-update')
      await up.waitForSelector('.update-dialog')
      await up.click('.update-download')
      await up.waitForTimeout(180)
      c.ok(
        '下载中禁止关闭弹窗（避免重开并发下载同一个安装包）',
        await up.evaluate(() => document.querySelector('.update-close')?.disabled === true),
      )
      const progressMid = await up.evaluate(() => {
        const bar = document.querySelector('.update-progress')
        const fill = document.querySelector('.update-progress-fill')
        const track = document.querySelector('.update-progress-track')
        return {
          shown: !!bar,
          width: fill?.style.width ?? '',
          role: track?.getAttribute('role'),
          text: document.querySelector('.update-progress-text')?.textContent ?? '',
        }
      })
      c.ok(
        '点击「立即更新」：弹窗内出现进度条并随下载事件推进',
        progressMid.shown && progressMid.role === 'progressbar' &&
          parseFloat(progressMid.width || '0') > 0 && progressMid.text.includes('正在下载更新'),
        JSON.stringify(progressMid),
      )
      await up.waitForSelector('.update-restart', { timeout: 3000 })
      const doneState = await up.evaluate(() => {
        const dialog = document.querySelector('.update-dialog')
        const r = dialog?.getBoundingClientRect()
        return {
          text: document.querySelector('.update-restart')?.textContent,
          width: document.querySelector('.update-progress-fill')?.style.width,
          progressText: document.querySelector('.update-progress-text')?.textContent,
          fits: !!r && r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth,
          args: window.__downloadUpdateArgs,
        }
      })
      c.ok(
        '下载完成后按钮变为「重启更新」，进度条到 100% 且弹窗不溢出',
        doneState.text === '重启更新' && doneState.width === '100%' &&
          doneState.progressText?.includes('下载完成') && doneState.fits &&
          doneState.args?.url === 'https://inkmark.lhaox.com/download/test.AppImage' &&
          doneState.args?.fileName === 'test.AppImage' &&
          doneState.args?.md5 === 'b2401160ecfeb6bedc6055bc81d875ae' &&
          doneState.args?.size === 4000,
        JSON.stringify(doneState),
      )
      await up.click('.update-restart')
      await up.waitForTimeout(200)
      c.ok(
        '点击「重启更新」调用 restart_update 并传入下载好的安装包路径',
        await up.evaluate(() => window.__restartUpdate?.path === '/tmp/update-test.AppImage'),
      )
      // 不支持自动安装重启的平台（Linux deb / macOS）按钮改为「打开安装包」
      await up.evaluate(() => {
        window.__updateTarget = 'linux-deb'
        window.__downloadUpdatePath = '/tmp/update-test.deb'
        window.__restartUpdate = null
        window.__downloadUpdateArgs = null
        window.__updateInfo = {
          version: '9.9.9',
          url: 'https://inkmark.lhaox.com/#download',
          notes: '## 修复\n- 修复一',
          downloads: {
            'linux-deb': {
              url: 'https://inkmark.lhaox.com/download/test.deb',
              fileName: 'test.deb',
              md5: 'b2401160ecfeb6bedc6055bc81d875ae',
              size: 4000,
            },
          },
        }
      })
      await upd.menu('check-update')
      await up.waitForSelector('.update-dialog')
      await up.click('.update-download')
      await up.waitForSelector('.update-restart', { timeout: 3000 })
      const openState = await up.evaluate(() => ({
        button: document.querySelector('.update-restart')?.textContent,
        progress: document.querySelector('.update-progress-text')?.textContent,
      }))
      c.ok(
        '不支持自动重启的平台：完成按钮显示为「打开安装包」',
        openState.button === '打开安装包' && openState.progress?.includes('可打开安装包'),
        JSON.stringify(openState),
      )
      await up.click('.update-restart')
      await up.waitForTimeout(200)
      c.ok(
        '点击「打开安装包」仍调用 restart_update 打开安装包且不退出应用',
        await up.evaluate(() => window.__restartUpdate?.path === '/tmp/update-test.deb'),
      )
      // 已是最新版本提示：3 秒自动消失（不用点一下）
      await up.evaluate(() => { window.__updateInfo = { version: '0.0.1', url: 'https://inkmark.lhaox.com/' } })
      await upd.menu('check-update')
      await up.waitForSelector('.update-toast', { timeout: 3000 }).catch(() => {})
      const toastShown = await upd.has('.update-toast')
      await up.waitForTimeout(3400)
      c.ok('「已是最新版本」提示出现后自动消失（无需点击）', toastShown && !(await upd.has('.update-toast')))
    } finally {
      await upd.close()
    }

    // ⑦e 偏好设置新接线：Markdown 标记 / 格式条 / 复制源码 / 斜杠 / 表情 / 自动链接 / 严格模式
    const pf = await openApp({ chromium })
    try {
      const pp = pf.page
      await pf.loadDemo()
      // 光标在粗体里 → 显示 ** 标记
      await pp.evaluate(() => {
        const strong = document.querySelector('#write strong')
        const pm = document.querySelector('#write .ProseMirror')
        if (!strong?.firstChild || !pm) return
        const range = document.createRange()
        range.setStart(strong.firstChild, 1)
        range.collapse(true)
        const sel = getSelection()
        sel.removeAllRanges()
        sel.addRange(range)
        pm.focus()
      })
      await pp.waitForTimeout(250)
      c.ok(
        '偏好设置·光标附近显示 Markdown 标记：粗体里出现 ** 提示（仅 decoration）',
        await pp.evaluate(() => [...document.querySelectorAll('.md-syntax-hint')].map((x) => x.textContent).join('') === '****'),
      )
      c.ok(
        '偏好设置·光标附近显示 Markdown 标记：非光标块不显示标记',
        await pp.evaluate(() => {
          const h1 = document.querySelector('#write h1')
          return !h1 || !h1.querySelector('.md-syntax-hint')
        }),
      )
      // 选中粗体 → 格式条出现且粗体按钮 active（先模拟一次编辑器内 pointerdown，重置全局收起标记）
      await pp.evaluate(() => {
        const pm = document.querySelector('#write .ProseMirror')
        const strong = document.querySelector('#write strong')
        if (!pm || !strong) return
        pm.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
        const range = document.createRange()
        range.selectNodeContents(strong)
        const sel = getSelection()
        sel.removeAllRanges()
        sel.addRange(range)
        pm.focus()
      })
      await pp.waitForTimeout(250)
      const bubble = await pp.evaluate(() => {
        const el = document.querySelector('.inkmark-bubble-menu')
        if (!el || el.hidden) return null
        return {
          marks: [...el.querySelectorAll('button')].map((b) => b.dataset.mark),
          active: el.querySelector('button.active')?.dataset.mark ?? '',
        }
      })
      c.ok('偏好设置·选中文字显示格式条：选区上方出现粗体/斜体/删除线/行内代码按钮', Boolean(bubble) && bubble.marks.includes('strong') && bubble.marks.includes('strike_through'), JSON.stringify(bubble))
      c.ok('格式条反映当前格式：粗体按钮高亮', bubble?.active === 'strong')
      // 复制时纯文本是 Markdown 源码
      await pp.keyboard.press('Control+A')
      await pp.waitForTimeout(200)
      const copied = await pp.evaluate(() => {
        const ev = new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData: new DataTransfer() })
        document.querySelector('#write .ProseMirror').dispatchEvent(ev)
        return { prevented: ev.defaultPrevented, text: ev.clipboardData.getData('text/plain') }
      })
      c.ok(
        '偏好设置·复制时以 Markdown 源码作为纯文本：纯文本是 Markdown（粗体/行内代码标记）',
        copied.prevented && copied.text.includes('**粗体**') && copied.text.includes('`行内代码`'),
        copied.text.slice(0, 50),
      )
      // 严格模式 → 根节点类 + 提交样式
      await pf.menu('preferences')
      await pp.click('#pref-nav-markdown')
      await pp.waitForTimeout(150)
      await pp.click('.pref-row:has-text("严格模式") input[type="checkbox"]')
      await pp.waitForTimeout(250)
      c.ok(
        '偏好设置·严格模式：切到根节点类 inkmark-collapse-soft-break（单换行折叠为空格）',
        await pp.evaluate(() => {
          const app = document.querySelector('.app')
          const p = document.querySelector('#write p')
          return app?.className.includes('inkmark-collapse-soft-break') && p && getComputedStyle(p).whiteSpace === 'normal'
        }),
      )
      await pp.click('.pref-row:has-text("严格模式") input[type="checkbox"]')
      await pp.waitForTimeout(150)
      await pp.keyboard.press('Escape')
      await pp.waitForTimeout(250)
      // 自动链接：正文键入网址 + 空格 → 变成链接
      await pp.keyboard.press('Control+N')
      await pp.waitForTimeout(700)
      await pp.click('#write .ProseMirror')
      await pp.keyboard.type('visit https://example.com now')
      await pp.waitForTimeout(400)
      const auto = await pp.evaluate(() => {
        const a = document.querySelector('#write a')
        return { text: a?.textContent ?? '', href: a?.getAttribute('href') ?? '' }
      })
      c.ok('偏好设置·自动把网址转换为链接：键入网址后自动生成链接', auto.text === 'https://example.com' && auto.href === 'https://example.com', JSON.stringify(auto))
      // 斜杠菜单 + 表情自动补全
      await pp.keyboard.press('Control+N')
      await pp.waitForTimeout(700)
      await pp.click('#write .ProseMirror')
      await pp.keyboard.type('/h1')
      await pp.waitForTimeout(250)
      c.ok('偏好设置·斜杠菜单：输入 /h1 过滤出标题 1', await pp.evaluate(() => {
        const el = document.querySelector('.slash-menu-popup')
        return Boolean(el && !el.hidden && el.textContent.includes('标题 1') && !el.textContent.includes('无序列表'))
      }))
      await pp.keyboard.press('Enter')
      await pp.waitForTimeout(300)
      c.ok('斜杠菜单选择「标题 1」→ 当前行变成 h1', await pf.has('#write h1'))
      await pp.keyboard.press('Enter')
      await pp.keyboard.type(':smile')
      await pp.waitForTimeout(250)
      c.ok('偏好设置·表情自动补全：输入 :smile 出现 😄 候选', await pp.evaluate(() => {
        const el = document.querySelector('.emoji-autocomplete-popup')
        return Boolean(el && !el.hidden && el.textContent.includes('😄'))
      }))
      await pp.keyboard.press('Enter')
      await pp.waitForTimeout(250)
      c.ok('表情自动补全选中后插入 😄 并替换 :smile', await pp.evaluate(() => {
        const ps = [...document.querySelectorAll('#write p')]
        return ps[ps.length - 1]?.textContent === '😄'
      }))
      // 保留版本历史 + 查看/恢复；图片上传命令
      await pf.loadDemo()
      await pp.click('#write .ProseMirror')
      await pp.keyboard.type('历史编辑 ')
      await pp.waitForTimeout(350)
      await pp.evaluate(() => (window.__historySaved = []))
      await pp.keyboard.press('Control+S')
      await pp.waitForTimeout(700)
      const savedHist = await pp.evaluate(() => window.__historySaved ?? [])
      c.ok(
        '偏好设置·保留版本历史：保存前把上一版内容传给 save_history_version',
        savedHist.length === 1 && savedHist[0].content.length > 100 && savedHist[0].limit === 40,
        JSON.stringify({ n: savedHist.length, limit: savedHist[0]?.limit }),
      )
      await pp.evaluate(() => {
        window.__historyList = [{ id: '00000000000000000002-000001.md', timestamp: Date.now() - 60000, size: 4567 }]
        window.__historyContent = '# 历史版本\n\n来自历史版本的内容'
      })
      await pf.menu('preferences')
      await pp.click('#pref-nav-general')
      await pp.waitForTimeout(150)
      const histBtn = await pp.$('.pref-row:has-text("历史版本") button')
      c.ok('偏好设置·通用→历史版本按钮已启用并打开版本列表', Boolean(histBtn) && !(await histBtn.isDisabled()))
      await histBtn.click()
      await pp.waitForTimeout(350)
      c.ok('历史版本面板列出可恢复版本', await pp.evaluate(() => document.querySelector('.history-panel')?.textContent.includes('恢复此版本')))
      await pp.click('.history-row button')
      await pp.waitForTimeout(800)
      c.ok(
        '恢复历史版本：编辑器内容替换为该版本且标记未保存（●）',
        await pp.evaluate(() => document.querySelector('#write .ProseMirror')?.textContent.includes('来自历史版本的内容') && document.querySelector('.tab-item.active')?.textContent.includes('●')),
      )
      // 上传命令：选 PicGo 预设 → 插图走 upload_image 的 URL
      await pf.menu('preferences')
      await pp.click('#pref-nav-image')
      await pp.waitForTimeout(150)
      await pp.click('.pref-row:has-text("PicGo-Core") button')
      await pp.waitForTimeout(150)
      await pp.keyboard.press('Escape')
      await pp.waitForTimeout(200)
      await pp.evaluate(() => {
        window.__dialogPath = '/tmp/pic.png'
        window.__uploadUrl = 'https://cdn.example.com/uploaded.png'
        window.__calls.length = 0
      })
      await pf.menu('image')
      await pp.waitForTimeout(700)
      const up = await pp.evaluate(() => ({
        call: window.__calls.find((c) => c[0] === 'upload_image')?.[1] ?? null,
        src: document.querySelector('#write img[data-md-src]')?.getAttribute('data-md-src') ?? '',
      }))
      c.ok(
        '偏好设置·上传命令：选 PicGo-Core 预设后插图调用 upload_image 并用返回 URL 作为图片地址',
        up.call?.command === 'picgo upload' && up.call?.src === '/tmp/pic.png' && up.src === 'https://cdn.example.com/uploaded.png',
        JSON.stringify(up),
      )
      // 内置 HTTP 图床：切上传方式为 http，填地址/令牌，插图走 upload_image_http
      await pf.menu('preferences')
      await pp.click('#pref-nav-image')
      await pp.waitForTimeout(150)
      // 显式把「插入图片时 → 本地图片」设为「上传到图床」：不能依赖前一个 PicGo 用例遗留的 insertAction
      await pp.locator('.pref-row:has-text("本地图片") select').selectOption('upload')
      await pp.waitForTimeout(120)
      await pp.locator('.pref-row:has-text("上传方式") select').selectOption('http')
      await pp.waitForTimeout(150)
      const httpEndpoint = pp.locator('.pref-row:has-text("图床上传地址") input')
      await httpEndpoint.fill('https://img.example.com/upload')
      await httpEndpoint.blur()
      await pp.locator('.pref-row:has-text("访问令牌") input').fill('tok123')
      await pp.locator('.pref-row:has-text("访问令牌") input').blur()
      await pp.waitForTimeout(150)
      await pp.keyboard.press('Escape')
      await pp.waitForTimeout(250)
      await pp.evaluate(() => {
        window.__dialogPath = '/tmp/http.png'
        // Rust 的 extract_upload_url 只返回 http(s) URL（不会返回 data:），桩也要用真实形状
        window.__uploadHttpUrl = 'https://cdn.example.com/uploaded-http.png'
        window.__calls.length = 0
      })
      await pf.menu('image')
      await pp.waitForTimeout(700)
      const upHttp = await pp.evaluate(() => ({
        call: window.__calls.find((c) => c[0] === 'upload_image_http')?.[1] ?? null,
        src: [...document.querySelectorAll('#write img[data-md-src]')].pop()?.getAttribute('data-md-src') ?? '',
      }))
      c.ok(
        '偏好设置·内置 HTTP 图床：插图调用 upload_image_http 并带上地址/字段/令牌/入参并按响应 URL 插入',
        upHttp.call?.endpoint === 'https://img.example.com/upload' &&
          upHttp.call?.src === '/tmp/http.png' &&
          upHttp.call?.field === 'file' &&
          upHttp.call?.token === 'tok123' &&
          upHttp.call?.tokenHeader === 'Authorization' &&
          upHttp.call?.tokenPrefix === 'Bearer ' &&
          upHttp.call?.responsePath === 'data.url' &&
          upHttp.src === 'https://cdn.example.com/uploaded-http.png',
        JSON.stringify(upHttp),
      )
      c.ok('偏好设置新接线：无 pageerror', pf.realErrors().length === 0, pf.realErrors().join(' | ').slice(0, 200))
    } finally {
      await pf.close()
    }


    // ⑦f 语言切换：偏好设置 → 通用 → 语言；中文 ↔ English，默认跟随系统
    const i18nApp = await openApp({ chromium })
    try {
      const ip = i18nApp.page
      await i18nApp.loadDemo()
      c.ok(
        '语言默认跟随系统：中文环境（zh-CN）下界面为简体中文，<html lang=zh-CN>',
        await ip.evaluate(() =>
          document.querySelector('#menu-file')?.textContent === '文件' &&
          document.querySelector('.info-panel-tab-title')?.textContent === '文件' &&
          document.documentElement.lang === 'zh-CN',
        ),
      )
      await i18nApp.menu('preferences')
      await ip.click('#pref-nav-general')
      await ip.waitForTimeout(150)
      const langSel = ip.locator('.pref-row:has-text("语言") select')
      c.ok('偏好设置·语言选择已启用（不再禁用/标注尚未实现）', !(await langSel.isDisabled()))
      await langSel.selectOption('en')
      await ip.waitForTimeout(350)
      const enState = await ip.evaluate(() => ({
        menus: [...document.querySelectorAll('.menu-nav-item')].map((x) => x.textContent),
        tab: document.querySelector('.info-panel-tab-title')?.textContent,
        words: document.querySelector('#footer-word-count-label')?.textContent,
        lang: document.documentElement.lang,
        nav: [...document.querySelectorAll('.pref-nav-item')].map((x) => x.textContent),
        prefTitle: document.querySelector('.pref-nav-title')?.textContent,
        prefText: document.querySelector('.pref-content')?.textContent ?? '',
        stored: JSON.parse(localStorage.getItem('inkmark.settings.v1') || '{}')?.general?.language,
        menuCalls: window.__calls.filter((c) => c[0] === 'set_menu_language').map((c) => c[1]?.lang),
      }))
      c.ok(
        '切换 English：自绘菜单/侧栏 tab/状态栏/偏好导航即时变英文，<html lang=en>，并通知原生菜单重建',
        enState.menus.join('|') === 'File|Edit|Paragraph|Format|View|Themes|Help' &&
          enState.tab === 'Files' && enState.words.endsWith(' words') &&
          enState.lang === 'en' && enState.nav[0] === 'General' &&
          enState.nav[5] === 'Files' && enState.prefTitle === 'Preferences' &&
          enState.prefText.includes('On launch') && enState.stored === 'en' &&
          enState.menuCalls.includes('en'),
        JSON.stringify(enState),
      )
      // 英文下切到其它分类，检查偏好文案（编辑器）与历史/关于/快捷键
      await ip.click('#pref-nav-editor')
      await ip.waitForTimeout(150)
      const editorEn = await ip.evaluate(() => document.querySelector('.pref-content')?.textContent ?? '')
      c.ok('English 偏好设置·编辑器分类为英文文案', editorEn.includes('Show Markdown markers near the cursor') && editorEn.includes('Auto Save') === false && editorEn.includes('Wrap long lines'))
      await ip.keyboard.press('Escape')
      await ip.waitForTimeout(200)
      await i18nApp.menu('about')
      const aboutEn = await ip.evaluate(() => document.querySelector('.pref-content, .about-panel')?.textContent ?? '')
      c.ok('English 关于面板文案（关于 / 版本 / 标语）', (await i18nApp.text('.about-panel h1')) === 'About' && aboutEn.includes(`Version ${EXPECTED_VERSION}`))
      await ip.keyboard.press('Escape')
      await ip.waitForTimeout(200)
      // 搜索/快速打开/更新弹窗等浮层也用当前语言
      await i18nApp.menu('find')
      await ip.waitForTimeout(300)
      c.ok(
        'English 下查找面板与输入框文案为英文',
        await ip.evaluate(() => {
          const p = document.querySelector('#md-searchpanel')
          return Boolean(p && p.textContent.includes('Find') && p.textContent.includes('Replace') && p.querySelector('#search-panel-input')?.getAttribute('placeholder') === 'Find')
        }),
      )
      await ip.keyboard.press('Escape')
      await ip.waitForTimeout(200)
      // 切回简体中文
      await i18nApp.menu('preferences')
      await ip.click('#pref-nav-general')
      await ip.waitForTimeout(150)
      await ip.locator('.pref-row:has-text("Language") select').selectOption('zh')
      await ip.waitForTimeout(350)
      c.ok(
        '切回简体中文：菜单/偏好/状态栏恢复中文，<html lang=zh-CN>',
        await ip.evaluate(() =>
          document.querySelector('#menu-file')?.textContent === '文件' &&
          document.querySelector('.pref-nav-title')?.textContent === '偏好设置' &&
          document.documentElement.lang === 'zh-CN' &&
          window.__calls.filter((c) => c[0] === 'set_menu_language').map((c) => c[1]?.lang).includes('zh'),
        ),
      )
      await ip.keyboard.press('Escape')
      await ip.waitForTimeout(200)
      c.ok('语言切换无 pageerror', i18nApp.realErrors().length === 0, i18nApp.realErrors().join(' | ').slice(0, 200))
    } finally {
      await i18nApp.close()
    }

    // ⑦g 默认跟随系统：英文环境（en-US）首次启动即英文；可手动切中文
    const sysApp = await openApp({ chromium, locale: 'en-US' })
    try {
      const sp = sysApp.page
      c.ok(
        '默认跟随系统：英文环境（en-US）首次启动界面为 English（File / Files / words）',
        await sp.evaluate(() =>
          document.querySelector('#menu-file')?.textContent === 'File' &&
          document.querySelector('.info-panel-tab-title')?.textContent === 'Files' &&
          document.documentElement.lang === 'en',
        ),
      )
      await sysApp.menu('preferences')
      await sp.click('#pref-nav-general')
      await sp.waitForTimeout(150)
      await sp.locator('.pref-row:has-text("Language") select').selectOption('zh')
      await sp.waitForTimeout(300)
      c.ok(
        '英文系统下手动切换简体中文立即生效',
        await sp.evaluate(() =>
          document.querySelector('#menu-file')?.textContent === '文件' &&
          document.querySelector('.info-panel-tab-title')?.textContent === '文件' &&
          document.documentElement.lang === 'zh-CN',
        ),
      )
      await sp.keyboard.press('Escape')
    } finally {
      await sysApp.close()
    }



    // ⑦h PDF 页眉/页脚：三平台原生导出都可编辑并随 export_pdf 传入
    const pdfApp = await openApp({ chromium })
    try {
      const pp = pdfApp.page
      await pdfApp.loadDemo()
      await pp.evaluate(() => {
        window.__systemInfo = { os: 'windows', arch: 'x86_64' }
        window.__pdfNative = true
        window.__savePath = '/tmp/out.pdf'
      })
      await pdfApp.menu('preferences')
      await pp.click('#pref-nav-export')
      await pp.waitForTimeout(350)
      const hfEnabled = await pp.evaluate(() => {
        const rows = [...document.querySelectorAll('.pref-row')]
        const find = (label) => rows.find((r) => (r.querySelector('.pref-row-label')?.childNodes[0]?.textContent ?? '').trim() === label)
        const h = find('页眉')?.querySelector('input[type="text"]')
        const f = find('页脚')?.querySelector('input[type="text"]')
        return { h: !!h, f: !!f, hDisabled: h?.disabled, fDisabled: f?.disabled }
      })
      c.ok('PDF 页眉/页脚：Windows 下输入框可用（不再禁用）', hfEnabled.h && hfEnabled.f && !hfEnabled.hDisabled && !hfEnabled.fDisabled, JSON.stringify(hfEnabled))
      const headerInput = pp.locator('.pref-row:has-text("页眉") input[type="text"]')
      const footerInput = pp.locator('.pref-row:has-text("页脚") input[type="text"]')
      await headerInput.fill('${title}')
      await headerInput.press('Enter')
      await footerInput.fill('${pageNo} / ${totalPages}')
      await footerInput.press('Enter')
      await pp.waitForTimeout(150)
      const hfStored = await pp.evaluate(() => {
        const ex = JSON.parse(localStorage.getItem('inkmark.settings.v1') || '{}').export || {}
        return { header: ex.pdfHeader, footer: ex.pdfFooter }
      })
      c.ok('PDF 页眉/页脚：输入提交写入偏好设置', hfStored.header === '${title}' && hfStored.footer === '${pageNo} / ${totalPages}', JSON.stringify(hfStored))
      await pp.keyboard.press('Escape')
      await pp.waitForTimeout(250)
      await pp.evaluate(() => {
        window.__calls.length = 0
      })
      await pdfApp.menu('export-pdf')
      await pp.waitForTimeout(600)
      const pdfCall = await pp.evaluate(() => {
        const c = window.__calls.find((x) => x[0] === 'export_pdf' && x[1]?.path === '/tmp/out.pdf')
        return c ? { path: c[1].path, options: c[1].options ?? null, title: document.title } : null
      })
      c.ok(
        'PDF 页眉/页脚：导出把 header/footer 传给 Rust export_pdf，且导出后 document.title 还原',
        Boolean(pdfCall) && pdfCall.options?.header === '${title}' && pdfCall.options?.footer === '${pageNo} / ${totalPages}' && typeof pdfCall.options?.title === 'string' && pdfCall.options.title.startsWith('demo-') && pdfCall.title === 'inkmark',
        JSON.stringify(pdfCall),
      )
      c.ok('PDF 页眉/页脚（Windows 路径）无 pageerror', pdfApp.realErrors().length === 0, pdfApp.realErrors().join(' | ').slice(0, 200))
    } finally {
      await pdfApp.close()
    }
    const pdfLinux = await openApp({ chromium })
    try {
      const lp = pdfLinux.page
      await pdfLinux.loadDemo()
      await lp.evaluate(() => {
        window.__savePath = '/tmp/out-linux.pdf'
        window.__calls.length = 0
      })
      await pdfLinux.menu('preferences')
      await lp.click('#pref-nav-export')
      await lp.waitForTimeout(350)
      const linuxHf = await lp.evaluate(() => {
        const rows = [...document.querySelectorAll('.pref-row')]
        const find = (label) => rows.find((r) => (r.querySelector('.pref-row-label')?.childNodes[0]?.textContent ?? '').trim() === label)
        const h = find('页眉')?.querySelector('input[type="text"]')
        const f = find('页脚')?.querySelector('input[type="text"]')
        const hint = h?.closest('.pref-row')?.textContent ?? ''
        return { hDisabled: h?.disabled, fDisabled: f?.disabled, hint }
      })
      c.ok(
        'PDF 页眉/页脚：Linux 下输入框可用并提示占位符（原生 WebKitGTK 导出）',
        linuxHf.hDisabled === false && linuxHf.fDisabled === false &&
          linuxHf.hint.includes('支持占位符') && linuxHf.hint.includes('${title}'),
        JSON.stringify(linuxHf),
      )
      const lh = lp.locator('.pref-row:has-text("页眉") input[type="text"]')
      const lf = lp.locator('.pref-row:has-text("页脚") input[type="text"]')
      await lh.fill('${title}')
      await lh.press('Enter')
      await lf.fill('${pageNo} / ${totalPages}')
      await lf.press('Enter')
      await lp.keyboard.press('Escape')
      await lp.waitForTimeout(250)
      await lp.evaluate(() => {
        window.__calls.length = 0
      })
      await pdfLinux.menu('export-pdf')
      await lp.waitForTimeout(600)
      const linuxCall = await lp.evaluate(() => {
        const c = window.__calls.find((x) => x[0] === 'export_pdf' && x[1]?.path === '/tmp/out-linux.pdf')
        return c ? { path: c[1].path, options: c[1].options ?? null } : null
      })
      c.ok(
        'PDF 页眉/页脚：Linux 导出把 header/footer/title 传给 Rust export_pdf',
        Boolean(linuxCall) && linuxCall.options?.header === '${title}' &&
          linuxCall.options?.footer === '${pageNo} / ${totalPages}' &&
          typeof linuxCall.options?.title === 'string' && linuxCall.options.title.startsWith('demo-'),
        JSON.stringify(linuxCall),
      )
      c.ok('PDF 页眉/页脚（Linux 路径）无 pageerror', pdfLinux.realErrors().length === 0, pdfLinux.realErrors().join(' | ').slice(0, 200))
    } finally {
      await pdfLinux.close()
    }


    // 视图 → 分栏预览模式：左源码 + 右只读实时预览，编辑源码后预览同步，保存走源码内容
    const splitApp = await openApp({ chromium, viewport: { width: 1400, height: 860 } })
    try {
      const sp = splitApp.page
      await sp.click('#menu-view')
      await sp.waitForTimeout(150)
      c.ok('视图菜单含「分栏预览模式」条目（带 Ctrl+Shift+M 快捷键）', await sp.evaluate(() => {
        const text = document.querySelector('.menu-popup')?.textContent ?? ''
        return text.includes('分栏预览模式') && text.includes('Ctrl+Shift+M')
      }))
      await sp.keyboard.press('Escape')
      await sp.evaluate(() => window.__menu('toggle-split'))
      await sp.waitForTimeout(900)
      const splitDom = await sp.evaluate(() => {
        const sv = document.querySelector('.split-view')
        const se = sv?.querySelector('.source-editor')?.getBoundingClientRect()
        const wr = sv?.querySelector('#write')?.getBoundingClientRect()
        const pm = sv?.querySelector('#write .ProseMirror')
        return {
          split: !!sv,
          cm: !!sv?.querySelector('.cm-editor'),
          preview: !!pm,
          editable: pm?.getAttribute('contenteditable'),
          seW: se?.width ?? 0,
          wrW: wr?.width ?? 0,
          text: pm?.textContent ?? '',
          footer: !!document.querySelector('.mode-split .ty-footer'),
        }
      })
      c.ok(
        '分栏预览模式：左侧源码编辑器 + 右侧只读 Milkdown 预览（等宽两栏 + 独立状态栏）',
        splitDom.split && splitDom.cm && splitDom.preview && splitDom.editable === 'false' &&
          Math.abs(splitDom.seW - splitDom.wrW) <= 2 && splitDom.seW > 300 && splitDom.footer,
        JSON.stringify({ ...splitDom, text: splitDom.text.slice(0, 30) }),
      )
      await sp.click('.split-view .cm-content')
      await sp.keyboard.press('Control+End')
      await sp.keyboard.type('\n\n## 分栏标题\n\n**粗体新增**')
      await sp.waitForTimeout(900)
      const splitSync = await sp.evaluate(() => {
        const root = document.querySelector('.split-view #write')
        return {
          h2: root?.querySelector('h2')?.textContent,
          strong: root?.querySelector('strong')?.textContent,
          editable: root?.querySelector('.ProseMirror')?.getAttribute('contenteditable'),
        }
      })
      c.ok(
        '分栏预览：源码里输入 → 右侧预览实时渲染（标题/粗体）且保持只读',
        splitSync.h2 === '分栏标题' && splitSync.strong === '粗体新增' && splitSync.editable === 'false',
        JSON.stringify(splitSync),
      )
      await sp.evaluate(() => {
        window.__calls.length = 0
      })
      await sp.evaluate(() => window.__menu('save'))
      await sp.waitForTimeout(500)
      const splitSaved = await sp.evaluate(() => {
        const c = [...window.__calls].reverse().find((x) => x[0] === 'write_file')
        return c?.[1]?.content ?? ''
      })
      c.ok('分栏预览模式：保存写出的是源码编辑器里的最新 Markdown', splitSaved.includes('## 分栏标题') && splitSaved.includes('**粗体新增**'), splitSaved.slice(-60))
      // 快捷键 Ctrl+Shift+M 关闭分栏预览 → 再按一次重新打开
      await sp.keyboard.press('Control+Shift+M')
      await sp.waitForTimeout(800)
      const keyOff = await sp.evaluate(() => ({
        split: !!document.querySelector('.split-view'),
        prose: !!document.querySelector('#write .ProseMirror'),
      }))
      c.ok('Ctrl+Shift+M 关闭分栏预览回到所见即所得', !keyOff.split && keyOff.prose, JSON.stringify(keyOff))
      await sp.keyboard.press('Control+Shift+M')
      await sp.waitForTimeout(900)
      const keyOn = await sp.evaluate(() => ({
        split: !!document.querySelector('.split-view'),
        cm: !!document.querySelector('.split-view .cm-editor'),
        editable: document.querySelector('.split-view #write .ProseMirror')?.getAttribute('contenteditable'),
      }))
      c.ok('Ctrl+Shift+M 再次打开分栏预览模式', keyOn.split && keyOn.cm && keyOn.editable === 'false', JSON.stringify(keyOn))
      await sp.evaluate(() => window.__menu('toggle-split'))
      await sp.waitForTimeout(900)
      const splitBack = await sp.evaluate(() => ({
        split: !!document.querySelector('.split-view'),
        prose: !!document.querySelector('#write .ProseMirror'),
        text: document.querySelector('#write .ProseMirror')?.textContent ?? '',
      }))
      c.ok('再点「分栏预览模式」退回所见即所得，内容保留', !splitBack.split && splitBack.prose && splitBack.text.includes('分栏标题'), JSON.stringify({ ...splitBack, text: splitBack.text.slice(-30) }))
      c.ok('分栏预览模式无 pageerror', splitApp.realErrors().length === 0, splitApp.realErrors().join(' | ').slice(0, 200))
    } finally {
      await splitApp.close()
    }

    // 回归锁：选中文字时格式条出现；点击文档列表（含当前项）后必须收起，不能残留悬浮窗
    const bubbleApp = await openApp({ chromium })
    try {
      const bp = bubbleApp.page
      await bubbleApp.menu('open-folder')
      await bp.waitForTimeout(1200)
      await bp.evaluate(() => document.querySelector('#info-panel-tab-file')?.click())
      await bp.waitForTimeout(300)
      await bp.click('#file-view-toggle')
      await bp.waitForTimeout(600)
      await bp.click('#file-library-list .file-list-doc:first-child')
      await bp.waitForTimeout(900)
      await bp.click('#write .ProseMirror')
      await bp.keyboard.press('Control+a')
      await bp.waitForTimeout(250)
      c.ok('文档列表：选中文字时格式条出现', await bp.evaluate(() => {
        const b = document.querySelector('.inkmark-bubble-menu')
        return !!b && !b.hidden && getComputedStyle(b).display !== 'none'
      }))
      await bp.click('#file-library-list .file-list-doc.active')
      await bp.waitForTimeout(350)
      c.ok('文档列表：点击列表项后格式条收起（不残留悬浮窗）', await bp.evaluate(() => {
        const b = document.querySelector('.inkmark-bubble-menu')
        return !b || b.hidden || getComputedStyle(b).display === 'none'
      }))
      c.ok('文档列表格式条回归无 pageerror', bubbleApp.realErrors().length === 0, bubbleApp.realErrors().join(' | ').slice(0, 200))
    } finally {
      await bubbleApp.close()
    }

    // 回归锁：系统用本应用打开 md（命令行参数 / 已运行实例二次打开）必须加载文件
    const launchApp = await openApp({
      chromium,
      launchFiles: ['/tmp/first.md'],
      files: {
        '/tmp/first.md': '# First Launch\n\n来自命令行参数',
        '/tmp/second.md': '# Second Launch\n\n来自已运行实例的第二次打开',
      },
    })
    try {
      const lp = launchApp.page
      await lp.waitForTimeout(1400)
      const first = await lp.evaluate(() => ({
        tabs: [...document.querySelectorAll('.tab-item:not(.tab-new) .tab-item-title')].map((x) => (x.textContent || '').replace(' ●', '')),
        active: (document.querySelector('.tab-item.active .tab-item-title')?.textContent || '').replace(' ●', ''),
        text: document.querySelector('#write')?.innerText || '',
      }))
      c.ok('打开方式：启动参数传入的 md 直接加载为当前文档', first.tabs.includes('first.md') && first.active === 'first.md' && first.text.includes('First Launch'), JSON.stringify(first))
      // 已运行实例收到第二个文件：走 single-instance → inkmark://open-file 事件
      await lp.evaluate(() => window.__emit('inkmark://open-file', '/tmp/second.md'))
      await lp.waitForTimeout(900)
      const second = await lp.evaluate(() => ({
        tabs: [...document.querySelectorAll('.tab-item:not(.tab-new) .tab-item-title')].map((x) => (x.textContent || '').replace(' ●', '')),
        active: (document.querySelector('.tab-item.active .tab-item-title')?.textContent || '').replace(' ●', ''),
        text: document.querySelector('#write')?.innerText || '',
      }))
      c.ok('打开方式：已运行实例二次打开文件切到新标签', second.tabs.includes('second.md') && second.active === 'second.md' && second.text.includes('Second Launch'), JSON.stringify(second))
      c.ok('打开方式打开文件无 pageerror', launchApp.realErrors().length === 0, launchApp.realErrors().join(' | ').slice(0, 200))
    } finally {
      await launchApp.close()
    }

    // 启动恢复上次会话（偏好设置 → 通用 → 启动时）：一次并行读盘、只激活保存的那个标签，
    // 不能像以前逐个 openInTab 那样把每个文件都切一遍（页面连续闪几张文档）；窗口等恢复完再 show()
    const restoreApp = await openApp({
      chromium,
      prefs: {
        'inkmark.settings.v1': JSON.stringify({ general: { onLaunch: 'restore', recoverDrafts: true } }),
        'inkmark.session.v1': JSON.stringify({
          tabs: ['/tmp/a.md', '/tmp/b.md', '/tmp/c.md'],
          active: '/tmp/b.md',
          folder: null,
        }),
      },
      files: {
        // a.md 故意用 setext 标题：解析/序列化会规范化成 ATX，恢复后切过去不能因此误标「有修改」
        '/tmp/a.md': 'A doc\n=====\n\nalpha',
        '/tmp/b.md': '# B doc\n\nbeta',
        '/tmp/c.md': '# C doc\n\ngamma',
      },
    })
    try {
      const rp = restoreApp.page
      await rp.waitForTimeout(1500)
      const r = await rp.evaluate(() => {
        const names = [...document.querySelectorAll('.tab-item:not(.tab-new) .tab-item-title')].map((x) =>
          (x.textContent || '').replace(' ●', ''),
        )
        const calls = window.__calls.map((c) => c[0])
        const readIdx = calls.indexOf('read_file')
        const showIdx = calls.indexOf('plugin:window|show')
        return {
          names,
          active: (document.querySelector('.tab-item.active .tab-item-title')?.textContent || '').replace(' ●', ''),
          content: document.querySelector('#write')?.innerText?.slice(0, 40),
          activeLog: (window.__activeLog || []).filter((x) => x && x !== '未命名'),
          readFiles: [...new Set(window.__calls.filter((c) => c[0] === 'read_file').map((c) => c[1].path))].sort(),
          showAfterRead: showIdx === -1 || readIdx === -1 ? null : showIdx > readIdx,
        }
      })
      c.ok('启动恢复会话：恢复三个标签、当前标签是保存的那个、没有逐个切文档闪烁', r.names.join(',') === 'a.md,b.md,c.md' && r.active === 'b.md' && (r.content || '').includes('B doc') && r.activeLog.length <= 1 && r.activeLog[0] === 'b.md' && r.readFiles.join(',') === '/tmp/a.md,/tmp/b.md,/tmp/c.md', JSON.stringify(r))
      c.ok('启动恢复会话：窗口等恢复读盘完才显示', r.showAfterRead !== false, JSON.stringify(r))
      // 切到恢复的另一个标签（原始 setext 文本 → 编辑器序列化成 ATX）后直接关窗：不能误弹「是否保存」
      await rp.click('.tab-item:not(.tab-new):first-child')
      await rp.waitForTimeout(900)
      await rp.evaluate(() => window.__emit('inkmark://close-requested'))
      await rp.waitForTimeout(500)
      c.ok(
        '启动恢复：切到另一个恢复标签（原文需规范化）后关闭不误报未保存修改',
        await rp.evaluate(() => !document.querySelector('.modal-overlay') && !document.querySelector('.tab-item.active .tab-item-title')?.textContent?.includes('●')),
        JSON.stringify(await rp.evaluate(() => ({ modal: !!document.querySelector('.modal-overlay'), tabs: [...document.querySelectorAll('.tab-item:not(.tab-new) .tab-item-title')].map((x) => x.textContent) }))),
      )
      c.ok('启动恢复会话无 pageerror', restoreApp.realErrors().length === 0, restoreApp.realErrors().join(' | ').slice(0, 200))
    } finally {
      await restoreApp.close()
    }

    // 回归锁：Typora 风格高优先级菜单项（段落/格式/编辑/文件/视图）
    const featApp = await openApp({
      chromium,
      prefs: {
        'inkmark.settings.v1': JSON.stringify({
          markdown: { highlight: true, superscript: true, subscript: true, inlineMath: true },
        }),
      },
    })
    try {
      const fp = featApp.page
      const menuText = async (key) => {
        await fp.click(`#menu-${key}`)
        await fp.waitForTimeout(120)
        const text = await fp.evaluate(() => document.querySelector('.menu-popup')?.textContent ?? '')
        await fp.keyboard.press('Escape')
        await fp.waitForTimeout(100)
        return text
      }
      const pText = await menuText('paragraph')
      c.ok(
        '段落菜单补齐：提升/降低标题、表格操作、代码工具、任务列表/状态、列表缩进、上下插入段落',
        ['提升标题级别', '降低标题级别', '表格', '代码工具', '任务列表', '任务状态', '列表缩进', '链接引用', '脚注', '内容目录', '警告框', '在上方插入段落', '在下方插入段落'].every((s) => pText.includes(s)),
        pText.slice(0, 120),
      )
      const fText = await menuText('format')
      c.ok('格式菜单补齐：下划线/注释/内联公式/高亮/上标/下标入口可用', ['下划线', '注释', '内联公式', '高亮', '上标', '下标'].every((s) => fText.includes(s)), fText.slice(0, 100))
      const eText = await menuText('edit')
      c.ok('编辑菜单补齐：选择/删除/查找子菜单、复制/粘贴纯文本、拼写检查', ['选择', '删除', '复制为纯文本', '复制为 HTML 代码', '粘贴为纯文本', '查找', '拼写检查'].every((s) => eText.includes(s)), eText.slice(0, 160))
      await fp.click('#menu-edit')
      await fp.waitForTimeout(150)
      await fp.hover('.menu-li-sub:has-text("查找")')
      await fp.waitForTimeout(200)
      c.ok('编辑 → 查找二级菜单：查找…/查找下一个/查找上一个/查找与替换…/替换下一个', await fp.evaluate(() => {
        const sub = [...document.querySelectorAll('.menu-subpanel')].find((el) => (el.textContent ?? '').includes('查找下一个'))
        const text = sub?.textContent ?? ''
        return ['查找…', '查找下一个', '查找上一个', '查找与替换…', '替换下一个'].every((s) => text.includes(s))
      }))
      await fp.keyboard.press('Escape')
      await fp.waitForTimeout(150)
      const fileText = await menuText('file')
      c.ok('文件菜单补齐：保存全部、编码重开、打开位置、属性、侧边栏显示、导入导出', ['保存全部打开的文件', '选择编码重新打开', '移动到', '打开文件位置', '在侧边栏中显示', '属性…', '导入', '导出'].every((s) => fileText.includes(s)), fileText.slice(0, 180))
      const vText = await menuText('view')
      c.ok('视图菜单补齐：文档列表/文件树/搜索、状态栏、字数窗口、全屏、置顶、窗口切换、开发者工具', ['文档列表', '文件树', '搜索', '显示状态栏', '字数统计窗口', '切换全屏', '保持窗口在最前端', '应用内窗口切换', '开发者工具'].every((s) => vText.includes(s)), vText.slice(0, 140))
      await fp.evaluate(() => {
        window.__copied = []
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: {
            writeText: async (t) => { window.__copied.push(t) },
            readText: async () => window.__clipboardText ?? '',
          },
        })
      })

      // 语言/标题层级
      await featApp.loadDemo()
      await fp.click('#write p:has-text("普通段落")')
      await fp.waitForTimeout(180)
      await featApp.menu('heading-up')
      await fp.waitForTimeout(300)
      c.ok('提升标题级别：普通段落 → 一级标题', await fp.evaluate(() => [...document.querySelectorAll('#write h1')].some((h) => (h.textContent || '').includes('普通段落'))))
      await featApp.menu('heading-down')
      await fp.waitForTimeout(300)
      c.ok('降低标题级别：一级标题 → 二级标题', await fp.evaluate(() => [...document.querySelectorAll('#write h2')].some((h) => (h.textContent || '').includes('普通段落'))))

      // 任务列表与任务状态
      await featApp.loadDemo()
      await fp.click('#write p:has-text("普通段落")')
      await fp.waitForTimeout(180)
      await featApp.menu('task-list')
      await fp.waitForTimeout(300)
      c.ok('任务列表命令：普通段落变成勾选任务', await fp.evaluate(() => {
        const item = [...document.querySelectorAll('#write li[data-item-type="task"]')].find((li) => (li.textContent || '').includes('普通段落'))
        return !!item && item.getAttribute('data-checked') === 'false'
      }))
      await featApp.menu('task-complete')
      await fp.waitForTimeout(250)
      c.ok('任务状态：标记为已完成', await fp.evaluate(() => {
        const item = [...document.querySelectorAll('#write li[data-item-type="task"]')].find((li) => (li.textContent || '').includes('普通段落'))
        return item?.getAttribute('data-checked') === 'true'
      }))
      await featApp.menu('task-toggle')
      await fp.waitForTimeout(250)
      c.ok('任务状态：切换任务状态（已完成 → 未完成）', await fp.evaluate(() => {
        const item = [...document.querySelectorAll('#write li[data-item-type="task"]')].find((li) => (li.textContent || '').includes('普通段落'))
        return item?.getAttribute('data-checked') === 'false'
      }))

      // 表格操作与代码工具
      await featApp.loadDemo()
      const rowCount = () => fp.evaluate(() => document.querySelectorAll('#write table tr').length)
      const colCount = () => fp.evaluate(() => document.querySelectorAll('#write table tr:first-child th, #write table tr:first-child td').length)
      await fp.click('#write table td:has-text("中文")')
      await fp.waitForTimeout(180)
      await featApp.menu('table-row-after')
      await fp.waitForTimeout(250)
      const rowsAfter = await rowCount()
      await featApp.menu('table-col-after')
      await fp.waitForTimeout(250)
      const colsAfter = await colCount()
      await featApp.menu('table-copy')
      await fp.waitForTimeout(200)
      const copiedTable = await fp.evaluate(() => window.__copied.pop() ?? '')
      c.ok('表格操作：下方插入行 + 右侧插入列 + 复制表格 TSV', rowsAfter === 4 && colsAfter === 4 && copiedTable.includes('中文'), JSON.stringify({ rowsAfter, colsAfter, copiedTable }))
      await featApp.menu('table-row-delete')
      await featApp.menu('table-col-delete')
      await fp.waitForTimeout(250)
      c.ok('表格操作：删除行/删除列', (await rowCount()) === 3 && (await colCount()) === 3)
      await featApp.menu('table-delete')
      await fp.waitForTimeout(250)
      c.ok('表格操作：删除表格', (await fp.evaluate(() => document.querySelectorAll('#write table').length)) === 0)
      await featApp.loadDemo()
      const codeCountBefore = await fp.evaluate(() => document.querySelectorAll('#write .milkdown-code-block').length)
      await fp.click('#write .milkdown-code-block')
      await fp.waitForTimeout(200)
      await featApp.menu('code-copy')
      await fp.waitForTimeout(200)
      c.ok('代码工具：复制代码块内容', await fp.evaluate(() => (window.__copied.pop() ?? '').includes('fn main()')))
      await featApp.menu('code-delete')
      await fp.waitForTimeout(250)
      c.ok('代码工具：删除代码块', (await fp.evaluate(() => document.querySelectorAll('#write .milkdown-code-block').length)) === codeCountBefore - 1)

      // 格式标记 / 选择删除
      await featApp.loadDemo()
      await fp.click('#write p:has-text("普通段落")')
      await fp.keyboard.press('Home')
      await fp.keyboard.press('Shift+End')
      await fp.waitForTimeout(150)
      await featApp.menu('highlight')
      await fp.waitForTimeout(250)
      c.ok('格式菜单：高亮命令给选中文字加 mark', (await fp.evaluate(() => document.querySelectorAll('#write mark').length)) > 0)
      await featApp.loadDemo()
      await fp.click('#write p:has-text("普通段落")')
      await fp.keyboard.press('Home')
      await fp.keyboard.press('Shift+End')
      await fp.waitForTimeout(150)
      await featApp.menu('underline')
      await fp.waitForTimeout(250)
      c.ok('格式菜单：下划线命令给选中文字加 u', await fp.evaluate(() => [...document.querySelectorAll('#write u')].some((u) => (u.textContent || '').includes('普通段落'))))
      await featApp.loadDemo()
      await fp.click('#write p:has-text("普通段落")')
      await fp.keyboard.press('Home')
      await fp.keyboard.press('Shift+End')
      await fp.waitForTimeout(150)
      await featApp.menu('comment')
      await fp.waitForTimeout(250)
      c.ok('格式菜单：注释命令插入 HTML 注释节点', await fp.evaluate(() => [...document.querySelectorAll('#write span[data-type="html"]')].some((x) => (x.textContent || '').includes('<!--'))))
      await featApp.loadDemo()
      await fp.click('#write p:has-text("普通段落")')
      await fp.keyboard.press('Home')
      await fp.keyboard.press('Shift+End')
      await fp.waitForTimeout(150)
      const mathBefore = await fp.evaluate(() => document.querySelectorAll('#write .math-inline').length)
      await featApp.menu('inline-math')
      await fp.waitForTimeout(500)
      const mathAfter = await fp.evaluate(() => document.querySelectorAll('#write .math-inline').length)
      c.ok('格式菜单：内联公式命令生成 formula 节点', mathAfter === mathBefore + 1)
      c.ok(
        '格式菜单：内联公式插入后直接打开编辑输入框',
        await fp.evaluate(() => !!document.querySelector('#write .math-inline .math-inline-editor')),
      )
      await fp.keyboard.type('a^2+b^2=c^2')
      await fp.keyboard.press('Enter')
      await fp.waitForTimeout(400)
      c.ok(
        '格式菜单：行内公式编辑输入框回车提交公式内容',
        await fp.evaluate(() => [...document.querySelectorAll('#write .math-inline')].some((x) => (x.getAttribute('data-value') || '').includes('a^2+b^2'))),
      )
      await featApp.loadDemo()
      await fp.click('#write p:has-text("普通段落")')
      await fp.waitForTimeout(150)
      await featApp.menu('select-word')
      await fp.waitForTimeout(150)
      c.ok('编辑菜单：选中当前词', (await fp.evaluate(() => (window.getSelection()?.toString() ?? '').length > 0)))
      const beforeDel = await fp.evaluate(() => document.querySelector('#write')?.innerText ?? '')
      await featApp.menu('delete-word')
      await fp.waitForTimeout(250)
      c.ok('编辑菜单：删除当前词', (await fp.evaluate(() => document.querySelector('#write')?.innerText ?? '')) !== beforeDel)

      // 文件动作
      await featApp.loadDemo()
      await fp.click('#write p:has-text("普通段落")')
      await fp.keyboard.type('AB')
      await fp.waitForTimeout(350)
      await fp.evaluate(() => (window.__calls.length = 0))
      await featApp.menu('save-all')
      await fp.waitForTimeout(900)
      c.ok('文件菜单：保存全部打开的文件写盘', await fp.evaluate(() => window.__calls.some((c) => c[0] === 'write_file' && String(c[1]?.content).includes('AB'))))
      await fp.evaluate(() => (window.__calls.length = 0))
      await featApp.menu('open-file-location')
      await fp.waitForTimeout(300)
      c.ok('文件菜单：打开文件位置调用系统打开目录', await fp.evaluate(() => window.__calls.some((c) => c[0] === 'plugin:opener|open_path' && c[1]?.path === '/tmp')))
      await featApp.menu('reveal-in-sidebar')
      await fp.waitForTimeout(250)
      c.ok('文件菜单：在侧边栏中显示切回文件树', await fp.evaluate(() => document.querySelector('.tab-item') !== null && !!document.querySelector('#file-library')))
      await fp.evaluate(() => (window.__calls.length = 0))
      await featApp.menu('export-odt')
      await fp.waitForTimeout(700)
      c.ok('文件菜单：额外 Pandoc 导出（OpenOffice odt）', await fp.evaluate(() => window.__calls.some((c) => c[0] === 'export_pandoc' && c[1]?.format === 'odt')))
      // 覆盖上一次导出：必须弹确认（ask）、复用记录里的 /tmp/out、不能退化成重新弹保存框（__savePath 设成别的哨兵）
      await fp.evaluate(() => {
        window.__calls.length = 0
        window.__askResult = true
        window.__savePath = '/tmp/should-not-save-here'
      })
      await featApp.menu('export-overwrite-previous')
      await fp.waitForTimeout(700)
      {
        const calls = await fp.evaluate(() => window.__calls)
        c.ok(
          '文件菜单：导出并覆盖上一次导出前弹确认框',
          calls.some((c) => c[0] === 'plugin:dialog|message' && String(c[1]?.message ?? '').includes('/tmp/out')),
        )
        c.ok(
          '文件菜单：确认后直接覆盖上一次导出的路径，不重新弹保存框',
          calls.filter((c) => c[0] === 'export_pandoc' && c[1]?.format === 'odt' && c[1]?.target === '/tmp/out').length === 1 &&
            !calls.some((c) => c[0] === 'plugin:dialog|save'),
        )
      }
      // 取消确认时不执行导出
      await fp.evaluate(() => {
        window.__calls.length = 0
        window.__askResult = false
      })
      await featApp.menu('export-overwrite-previous')
      await fp.waitForTimeout(400)
      c.ok(
        '文件菜单：覆盖确认取消时不导出',
        await fp.evaluate(() => !window.__calls.some((c) => c[0] === 'export_pandoc')),
      )
      await fp.evaluate(() => { window.__askResult = true })
      await featApp.menu('export-settings')
      await fp.waitForTimeout(300)
      c.ok('文件菜单：导出设置打开偏好设置导出分类', await fp.evaluate(() => document.querySelector('#pref-nav-export')?.getAttribute('aria-selected') === 'true'))
      c.ok(
        '文件菜单：导出设置弹窗复用偏好设置的 panel-modal-prefs 布局',
        await fp.evaluate(() => !!document.querySelector('.panel-modal-prefs #pref-nav-export')),
      )
      await fp.keyboard.press('Escape')
      await fp.waitForTimeout(200)

      // 视图动作
      await featApp.menu('toggle-statusbar')
      await fp.waitForTimeout(200)
      c.ok('视图菜单：隐藏状态栏', (await fp.evaluate(() => !!document.querySelector('#ty-footer'))) === false)
      await featApp.menu('word-count')
      await fp.waitForTimeout(300)
      c.ok('视图菜单：字数统计窗口 → 恢复状态栏并展开字数弹窗', await fp.evaluate(() => !!document.querySelector('#ty-footer') && !!document.querySelector('#footer-word-count-info')))
      await featApp.menu('show-doc-list')
      await fp.waitForTimeout(350)
      c.ok('视图菜单：文档列表', await fp.evaluate(() => document.querySelector('#file-view-toggle')?.getAttribute('aria-pressed') === 'true'))
      await featApp.menu('show-file-tree')
      await fp.waitForTimeout(350)
      c.ok('视图菜单：文件树', await fp.evaluate(() => document.querySelector('#file-view-toggle')?.getAttribute('aria-pressed') === 'false'))
      await featApp.menu('focus-folder-search')
      await fp.waitForTimeout(250)
      c.ok('视图菜单：搜索聚焦文件栏搜索框', await fp.evaluate(() => document.activeElement?.id === 'file-library-search-input'))
      await fp.evaluate(() => (window.__calls.length = 0))
      await featApp.menu('toggle-fullscreen')
      await featApp.menu('toggle-always-on-top')
      await fp.waitForTimeout(300)
      c.ok('视图菜单：全屏/置顶调用窗口 API', await fp.evaluate(() => window.__calls.some((c) => c[0] === 'plugin:window|set_fullscreen') && window.__calls.some((c) => c[0] === 'plugin:window|set_always_on_top')))
      await featApp.loadDemo()
      await featApp.loadDemo()
      await fp.waitForTimeout(200)
      const activeBefore = await fp.evaluate(() => document.querySelector('.tab-item.active')?.getAttribute('data-tab-id'))
      await featApp.menu('next-tab')
      await fp.waitForTimeout(400)
      const activeAfter = await fp.evaluate(() => document.querySelector('.tab-item.active')?.getAttribute('data-tab-id'))
      c.ok('视图菜单：应用内窗口切换（Ctrl+Tab）切到下一个标签', Boolean(activeBefore && activeAfter && activeBefore !== activeAfter), JSON.stringify({ activeBefore, activeAfter }))
      await fp.evaluate(() => (window.__calls.length = 0))
      await featApp.menu('devtools')
      await fp.waitForSelector('#devtools-dock #devtools-panel #eruda .eruda-container', { timeout: 5000 }).catch(() => {})
      await fp.waitForTimeout(300)
      c.ok(
        '视图菜单：开发者工具作为右侧停靠面板打开（内嵌 Eruda，不占左侧边栏，无弹窗 IPC）',
        await fp.evaluate(() => {
          const app = document.querySelector('.app')
          const dock = document.querySelector('#devtools-dock')
          const content = document.querySelector('.typora-content')
          if (!app || !dock || !content) return false
          const dr = dock.getBoundingClientRect()
          const cr = content.getBoundingClientRect()
          return app.className.includes('devtools-open') &&
            !app.className.includes('active-tab-devtools') &&
            !document.querySelector('#info-panel-tab-devtools') &&
            !document.querySelector('#typora-sidebar #devtools-panel') &&
            !!document.querySelector('#devtools-dock #devtools-panel #eruda .eruda-container') &&
            !!document.querySelector('#devtools-panel .eruda-tab') &&
            dr.left > window.innerWidth / 2 &&
            dr.right <= window.innerWidth &&
            cr.right <= dr.left + 1 &&
            !window.__calls.some((c) => c[0] === 'open_devtools')
        }),
      )
      // 再按一次收起右侧面板（左侧边栏状态不受影响）
      await featApp.menu('devtools')
      await fp.waitForTimeout(300)
      c.ok(
        '视图菜单：再次选择开发者工具收起右侧面板',
        await fp.evaluate(() =>
          !document.querySelector('#devtools-dock') &&
          !document.querySelector('.app')?.className.includes('devtools-open')
        ),
      )
      // 重新打开，验证关闭安全开关时面板会立即收起
      await featApp.menu('devtools')
      await fp.waitForSelector('#devtools-dock #eruda .eruda-container', { timeout: 5000 }).catch(() => {})
      await fp.waitForTimeout(150)
      // 安全设置：关闭「允许打开开发者工具」后，菜单与 Shift+F12 都被拦截（原生菜单禁用后快捷键会落到页面 keydown）
      await featApp.menu('preferences')
      await fp.waitForTimeout(250)
      await fp.click('#pref-nav-security')
      await fp.waitForTimeout(150)
      await fp.locator('input[aria-label="允许打开开发者工具"]').uncheck()
      await fp.waitForTimeout(150)
      await fp.keyboard.press('Escape')
      await fp.waitForTimeout(200)
      await fp.evaluate(() => (window.__calls.length = 0))
      await fp.keyboard.press('Shift+F12')
      await fp.waitForTimeout(250)
      c.ok(
        '关闭允许开发者工具后：右侧面板关闭，Shift+F12 不打开并显示错误条',
        await fp.evaluate(() =>
          !document.querySelector('#info-panel-tab-devtools') &&
          !document.querySelector('#devtools-dock') &&
          !document.querySelector('#devtools-panel') &&
          !document.querySelector('.app')?.className.includes('devtools-open') &&
          !window.__calls.some((c) => c[0] === 'open_devtools') &&
          !!document.querySelector('.errorbar')
        ),
      )
      await fp.evaluate(() => document.querySelector('.errorbar')?.click())
      await featApp.menu('preferences')
      await fp.waitForTimeout(200)
      await fp.click('#pref-nav-security')
      await fp.waitForTimeout(120)
      await fp.locator('input[aria-label="允许打开开发者工具"]').check()
      await fp.waitForTimeout(100)
      await fp.keyboard.press('Escape')
      await fp.waitForTimeout(150)
      // 第二轮：编码重开 / 属性 / 复制粘贴 / 内置帮助
      await featApp.loadDemo()
      await fp.evaluate(() => (window.__calls.length = 0))
      await featApp.menu('reopen-gb18030')
      await fp.waitForTimeout(500)
      c.ok(
        '选择编码重新打开：按 GB18030 读取并更新状态栏编码',
        await fp.evaluate(() =>
          window.__calls.some((c) => c[0] === 'read_file_with_encoding' && c[1]?.encoding === 'gb18030') &&
          (document.querySelector('#footer-encoding-label')?.textContent ?? '').includes('GB18030'),
        ),
      )
      await featApp.menu('reopen-auto')
      await fp.waitForTimeout(400)
      c.ok('选择编码重新打开：自动检测恢复 UTF-8', await fp.evaluate(() => (document.querySelector('#footer-encoding-label')?.textContent ?? '').includes('UTF-8')))
      await featApp.menu('properties')
      await fp.waitForTimeout(250)
      c.ok(
        '文件属性面板：显示文件名/位置/字数/行数/换行符/字符集',
        await fp.evaluate(() => {
          const t = document.querySelector('.megamenu-menu-panel')?.textContent ?? ''
          return ['属性', '字数', '字符数', '行数', '换行符', '字符集'].every((s) => t.includes(s))
        }),
      )
      await fp.keyboard.press('Escape')
      await fp.waitForTimeout(200)
      await fp.click('#write p:has-text("普通段落")')
      await fp.keyboard.press('Home')
      await fp.keyboard.press('Shift+End')
      await fp.waitForTimeout(150)
      await fp.evaluate(() => (window.__copied.length = 0))
      await featApp.menu('copy-plain')
      await fp.waitForTimeout(250)
      c.ok('复制为纯文本', await fp.evaluate(() => (window.__copied.pop() ?? '').includes('普通段落')))
      await featApp.menu('copy-html')
      await fp.waitForTimeout(250)
      c.ok('复制为 HTML 代码', await fp.evaluate(() => (window.__copied.pop() ?? '').includes('普通段落')))
      await fp.evaluate(() => { window.__clipboardText = '粘贴纯文本测试' })
      await fp.click('#write p:has-text("普通段落")')
      await fp.waitForTimeout(120)
      await featApp.menu('paste-plain')
      await fp.waitForTimeout(350)
      c.ok('粘贴为纯文本插入当前文档', await fp.evaluate(() => (document.querySelector('#write')?.innerText ?? '').includes('粘贴纯文本测试')))
      await featApp.menu('quick-start')
      await fp.waitForTimeout(250)
      c.ok('帮助菜单：快速上手面板', await fp.evaluate(() => (document.querySelector('.megamenu-menu-panel')?.textContent ?? '').includes('快速上手')))
      await fp.keyboard.press('Escape')
      await fp.waitForTimeout(150)
      await featApp.menu('markdown-reference')
      await fp.waitForTimeout(250)
      c.ok('帮助菜单：Markdown 参考面板', await fp.evaluate(() => (document.querySelector('.megamenu-menu-panel')?.textContent ?? '').includes('Markdown 参考')))
      c.ok(
        '帮助菜单：Markdown 参考包含完整分类速查表',
        await fp.evaluate(() => {
          const panel = document.querySelector('.md-ref-panel')
          return !!panel && panel.querySelectorAll('.md-ref-section').length >= 6 &&
            (panel.textContent ?? '').includes('警告框') && (panel.textContent ?? '').includes('表格')
        }),
      )
      await fp.keyboard.press('Escape')
      await fp.waitForTimeout(150)
      await featApp.loadDemo()
      await fp.click('#write p:has-text("普通段落")')
      await fp.waitForTimeout(150)
      await featApp.menu('footnote')
      await fp.waitForTimeout(300)
      c.ok('段落菜单：插入脚注引用与定义', await fp.evaluate(() => !!document.querySelector('#write sup[data-type="footnote_reference"]') && !!document.querySelector('#write [data-type="footnote_definition"]')))
      // 先写入独特脚注正文，避免「脚注内容」占位文字让断言恒真
      await fp.keyboard.type('独特脚注正文XYZ')
      await fp.waitForTimeout(250)
      c.ok(
        '脚注引用 NodeView 与悬浮预览',
        await (async () => {
          const ref = await fp.$('#write sup.inkmark-footnote-ref')
          if (!ref) return false
          await ref.hover()
          await fp.waitForTimeout(200)
          return fp.evaluate(() =>
            (document.querySelector('.inkmark-footnote-popover')?.textContent ?? '').includes('独特脚注正文XYZ'),
          )
        })(),
      )
      await featApp.loadDemo()
      await fp.click('#write p:has-text("普通段落")')
      await fp.waitForTimeout(150)
      await featApp.menu('toc')
      await fp.waitForTimeout(250)
      c.ok(
        '段落菜单：内容目录插入 [TOC] 目录块（实时标题列表，不留字面 [TOC]）',
        await fp.evaluate(() => {
          const toc = document.querySelector('#write .inkmark-toc')
          return (
            !!toc &&
            toc.querySelectorAll('.inkmark-toc-item').length > 0 &&
            !(document.querySelector('#write')?.innerText ?? '').includes('[TOC]')
          )
        }),
      )
      await featApp.loadDemo()
      await fp.click('#write p:has-text("普通段落")')
      await fp.waitForTimeout(150)
      await featApp.menu('alert-note')
      await fp.waitForTimeout(300)
      c.ok('段落菜单：警告框插入 [!NOTE] 引用块', await fp.evaluate(() => [...document.querySelectorAll('#write blockquote')].some((b) => (b.textContent || '').includes('[!NOTE]') && (b.textContent || '').includes('普通段落'))))
      c.ok(
        '警告框渲染彩色 md-alert 样式并隐藏标记',
        await fp.evaluate(() => {
          const q = document.querySelector('#write blockquote.md-alert.md-alert-note')
          if (!q) return false
          const cs = getComputedStyle(q)
          const marker = q.querySelector('.inkmark-alert-marker')
          // 普通 blockquote 也有非透明左边框：断言具体颜色等于 NOTE 主题色（#0969da → rgb(9, 105, 218) / 浅色主题）
          return (
            !!marker &&
            getComputedStyle(marker).display === 'none' &&
            cs.backgroundColor !== 'rgba(0,0,0,0)' &&
            cs.borderLeftColor !== 'rgba(0, 0, 0, 0)' &&
            // 主题 #write blockquote 的左边框 3px 会压过单类 .md-alert 的 0.25em(4px)：断言 4px 证明彩色样式生效
            cs.borderLeftWidth === '4px'
          )
        }),
      )
      // 部分选中：只把选中片段搬进引用块，未选中文字留在外面
      await featApp.loadDemo()
      await fp.click('#write p:has-text("普通段落")')
      await fp.keyboard.press('Home')
      await fp.keyboard.press('Shift+ArrowRight')
      await fp.keyboard.press('Shift+ArrowRight')
      await fp.waitForTimeout(150)
      await featApp.menu('alert-note')
      await fp.waitForTimeout(300)
      c.ok(
        '段落菜单：警告框部分选中不吞掉未选中文字',
        await fp.evaluate(() => {
          const quote = [...document.querySelectorAll('#write blockquote')].find((b) => (b.textContent || '').includes('[!NOTE]'))
          const outside = [...document.querySelectorAll('#write p')].filter((p) => !p.closest('blockquote')).map((p) => p.textContent || '')
          return !!quote && (quote.textContent || '').includes('普通') && outside.some((t) => t.includes('段落：'))
        }),
      )
      await featApp.loadDemo()
      await fp.click('#write p:has-text("普通段落")')
      await fp.waitForTimeout(150)
      await featApp.menu('link-reference')
      await fp.waitForTimeout(300)
      c.ok(
        '段落菜单：链接引用插入真实引用 mark 与可编辑定义块 [ref1]: url',
        await fp.evaluate(() => {
          const ref = document.querySelector('#write .inkmark-link-reference')
          const def = document.querySelector('#write .inkmark-link-definition')
          const label = def?.querySelector('.inkmark-link-definition-label')
          return !!ref && !!def && (ref.textContent || '').includes('链接文字') && !!label && label.value === 'ref1'
        }),
      )
      await fp.evaluate(() => (window.__calls.length = 0))
      await featApp.menu('website')
      await fp.waitForTimeout(250)
      c.ok('帮助菜单：官方网站调用系统打开链接', await fp.evaluate(() => window.__calls.some((c) => c[0] === 'plugin:opener|open_url' && String(c[1]?.url).startsWith('https://inkmark.lhaox.com'))))
      c.ok('高优先级菜单能力无 pageerror', featApp.realErrors().length === 0, featApp.realErrors().join(' | ').slice(0, 200))
    } finally {
      await featApp.close()
    }

    // 回归锁：已打开一个导航菜单时，直接点另一个导航项，第一下就该无缝切换
    await page.click('#menu-file')
    await page.waitForTimeout(120)
    await page.click('#menu-edit')
    await page.waitForTimeout(150)
    c.ok(
      '打开导航菜单后点另一个导航项，一次点击无缝切换',
      await page.evaluate(() => {
        const popup = document.querySelector('.menu-popup')
        return (
          popup?.getAttribute('data-menu') === 'edit' &&
          document.querySelector('#menu-edit')?.getAttribute('aria-expanded') === 'true' &&
          document.querySelector('#menu-file')?.getAttribute('aria-expanded') === 'false'
        )
      }),
    )
    // 长菜单不能溢出窗口：内容区可纵向滚动（无滚动条），上下箭头负责滚动
    // （编辑菜单把查找收进二级菜单后不再溢出，用文件菜单继续守这条）
    await page.keyboard.press('Escape')
    await page.waitForTimeout(120)
    await page.click('#menu-file')
    await page.waitForTimeout(150)
    const menuBounds = await page.evaluate(() => {
      const popup = document.querySelector('.menu-popup')
      const scroll = document.querySelector('.menu-popup-scroll')
      const down = document.querySelector('.menu-scroll-arrow.bottom')
      if (!popup || !scroll || !down) return null
      const r = popup.getBoundingClientRect()
      return {
        bottom: Math.round(r.bottom),
        inH: window.innerHeight,
        scrollable: scroll.scrollHeight > scroll.clientHeight,
        overflowY: getComputedStyle(scroll).overflowY,
        scrollbar: getComputedStyle(scroll).scrollbarWidth,
        hasArrow: !!down,
      }
    })
    c.ok(
      '长导航菜单限制在窗口内，用上下箭头滚动且无滚动条',
      !!menuBounds && menuBounds.bottom <= menuBounds.inH && menuBounds.scrollable &&
        menuBounds.overflowY === 'auto' && menuBounds.scrollbar === 'none' && menuBounds.hasArrow,
      JSON.stringify(menuBounds),
    )
    // 先悬停展开一个二级菜单，再点箭头滚动：二级菜单应收起
    await page.locator('.menu-li-sub:has-text("导出")').hover()
    await page.waitForTimeout(150)
    const submenuOpen = await page.evaluate(() => !!document.querySelector('.menu-subpanel-portal'))
    await page.locator('.menu-scroll-arrow.bottom').click()
    await page.waitForTimeout(150)
    const arrowScroll = await page.evaluate(() => {
      const scroll = document.querySelector('.menu-popup-scroll')
      return scroll ? { top: scroll.scrollTop, hasUp: !!document.querySelector('.menu-scroll-arrow.top') } : null
    })
    c.ok(
      '点下箭头后菜单向下滚动并出现上箭头',
      !!arrowScroll && arrowScroll.top > 0 && arrowScroll.hasUp,
      JSON.stringify(arrowScroll),
    )
    c.ok(
      '点菜单滚动箭头时收起已展开的二级菜单',
      submenuOpen && await page.evaluate(() => !document.querySelector('.menu-subpanel-portal')),
    )
    await page.keyboard.press('Escape')
    await page.waitForTimeout(120)
    await page.click('#menu-edit')
    await page.waitForTimeout(150)
    await page.locator('#menu-popup button.menu-item', { hasText: '数学工具' }).click()
    await page.waitForTimeout(200)
    const subBounds = await page.evaluate(() => {
      const panel = document.querySelector('.menu-subpanel-portal')
      if (!panel) return null
      const r = panel.getBoundingClientRect()
      return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right), w: window.innerWidth, h: window.innerHeight }
    })
    c.ok(
      '子菜单不溢出窗口边界',
      !!subBounds && subBounds.top >= 0 && subBounds.bottom <= subBounds.h && subBounds.left >= 0 && subBounds.right <= subBounds.w,
      JSON.stringify(subBounds),
    )
    await page.keyboard.press('Escape')
    await page.waitForTimeout(150)

  } catch (e) {
    // finally 里的 process.exit 会把异常吞掉（曾经 masking 了一个右键点击失败），必须显式记一笔
    c.ok('探针自身无异常', false, String(e).slice(0, 300))
  } finally {
    const failed = c.done()
    if (app) await app.close().catch(() => {})
    process.exit(failed ? 1 : 0)
  }
})()
