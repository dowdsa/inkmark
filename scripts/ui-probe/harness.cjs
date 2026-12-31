// UI 探针的公共部分：在无头 Chromium 里加载 Vite 页面，给 Tauri IPC 打桩，
// 这样不启动窗口也能截图、量 computed style、注入原生菜单事件。
//
// 为什么需要它：Tauri 窗口跑在 WSLg 上，x11grab 截不到（截出来全黑），
// 而 UI 改动必须能看见才算验过。详见 README。
const fs = require('fs')
const os = require('os')
const path = require('path')

let demoSeq = 0 // loadDemo 的唯一假路径用

const DEFAULT_SYSTEM_INFO = { os: 'linux', arch: 'x86_64' }
const SETTLE_MS = Number(process.env.INKMARK_PROBE_SETTLE_MS ?? 400)

// 模拟磁盘的固定夹具：文件树按 args.path 返回对应层级的条目，read_file 优先读这些内容
const FIXTURES = {
  root: '/tmp/folder',
  notes: '/tmp/folder/notes',
  demoDir: '/tmp',
  demoPrefix: '/tmp/demo-',
  demoFile: '/tmp/demo.md',
}
const FIXTURE_TREE = {
  [FIXTURES.root]: [
    { name: 'notes', path: FIXTURES.notes, is_dir: true, has_sub: true },
    { name: 'demo.md', path: `${FIXTURES.root}/demo.md`, is_dir: false, has_sub: false },
    { name: 'todo.md', path: `${FIXTURES.root}/todo.md`, is_dir: false, has_sub: false },
    {
      name: 'very-long-markdown-file-name-that-must-be-ellipsized-in-sidebar.md',
      path: `${FIXTURES.root}/very-long-markdown-file-name-that-must-be-ellipsized-in-sidebar.md`,
      is_dir: false,
      has_sub: false,
    },
  ],
  [FIXTURES.notes]: [
    { name: 'journal.md', path: `${FIXTURES.notes}/journal.md`, is_dir: false, has_sub: false },
    { name: 'readme.txt', path: `${FIXTURES.notes}/readme.txt`, is_dir: false, has_sub: false },
  ],
}
const FIXTURE_FILES = {
  [`${FIXTURES.root}/demo.md`]: '# Demo\n\n这是一个用来对照 Typora 排版的中文段落。\n',
  [`${FIXTURES.root}/todo.md`]: '# 待办事项\n\n- 检查搜索结果与滚动条。\n',
  [`${FIXTURES.notes}/journal.md`]: '# 日记\n\n今天的想法记录：把列表做成宽卡片。\n',
  [`${FIXTURES.notes}/readme.txt`]: '说明文件\n',
}
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const DEMO_PATH_RE = `^${escapeRe(FIXTURES.demoDir)}/demo(?:-\\d+)?\\.md$`

/** demo 文档：验排版/大纲/查找时用 */
function demoDoc() {
  return fs.readFileSync(path.join(__dirname, 'demo.md'), 'utf8')
}

/**
 * 打桩脚本。要点（踩过的坑都在这）：
 * - invoke 必须按命令返回**形状正确**的值：read_dir_tree 返回 [] 而不是 null（否则浅拷贝会抛）、
 *   get_recent_files 返回数组（否则菜单渲染会炸）
 * - 回调要按**事件名**分发：所有 listen() 的回调都存在一起，若统一触发，
 *   关窗/拖拽的监听器也会被菜单事件打到（toggle 类动作会互相抵消，看着像功能坏了）
 * - 必须实现 __TAURI_EVENT_PLUGIN_INTERNALS__.unregisterListener，否则 StrictMode 下
 *   effect 跑两遍会留下两个监听器，一个动作触发两次
 */
function stubScript(opts = {}) {
  const prefs = JSON.stringify(opts.prefs ?? {})
  const demo = JSON.stringify(opts.docText ?? demoDoc())
  const recent = JSON.stringify(opts.recentFiles ?? [FIXTURES.demoFile])
  const files = JSON.stringify(opts.files ?? {})
  const launchFiles = JSON.stringify(opts.launchFiles ?? [])
  const hits = JSON.stringify(opts.searchHits ?? [])
  const fixtureTree = JSON.stringify(FIXTURE_TREE)
  const fixtureFiles = JSON.stringify(FIXTURE_FILES)
  const systemInfo = JSON.stringify(DEFAULT_SYSTEM_INFO)
  const fixtureRoot = JSON.stringify(FIXTURES.root)
  const demoFile = JSON.stringify(FIXTURES.demoFile)
  const demoPathRe = JSON.stringify(DEMO_PATH_RE)
  return `
window.__cbs = {}; window.__evt = {}; window.__evtId = {}; window.__evtN = 0; window.__cbN = 0;
{ const prefs = ${prefs}; for (const k of Object.keys(prefs)) localStorage.setItem(k, prefs[k]); }
window.__calls = []; window.__printed = 0;
// 记录标签栏当前激活文件的变化（启动恢复时用来断言没有逐个文件切换造成闪烁）
window.__activeLog = [];
document.addEventListener('DOMContentLoaded', () => {
  let last = null;
  setInterval(() => {
    const el = document.querySelector('.tab-item.active .tab-item-title');
    const cur = el ? (el.textContent || '').replace(' ●', '') : null;
    if (cur !== last) { last = cur; window.__activeLog.push(cur); }
  }, 25);
});
window.__files = ${files};   // 预置/写过的文件：read_file 优先读它（让「写完再打开」的流程可验）
window.__fixtureTree = ${fixtureTree};
window.__fixtureFiles = ${fixtureFiles};
window.print = () => { window.__printed++ };
window.__TAURI_INTERNALS__ = {
  metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
  convertFileSrc: (p) => p,
  transformCallback: (cb) => { const id = ++window.__cbN; window.__cbs[id] = cb; return id },
  unregisterCallback: () => {},
  invoke: async (cmd, args) => {
    window.__calls.push([cmd, args]);
    if (cmd === 'plugin:event|listen') { const eid = ++window.__evtN; window.__evt[args.handler] = args.event; window.__evtId[eid] = args.handler; return eid; }
    if (cmd === 'plugin:dialog|open') return (args && (args.directory || (args.options && args.options.directory))) ? ${fixtureRoot} : (window.__dialogPath ?? ${demoFile});
    if (cmd === 'read_dir_tree') return window.__fixtureTree[args?.path ?? ${fixtureRoot}] || [];
    if (cmd === 'plugin:dialog|save') return window.__savePath ?? '/tmp/out';
    if (cmd === 'plugin:dialog|message') {
      // plugin-dialog 的 ask() 走 message：返回被点的按钮文案（自定义标签在 buttons.OkCancelCustom = [ok, cancel]）
      const custom = args && args.buttons && Array.isArray(args.buttons.OkCancelCustom) ? args.buttons.OkCancelCustom : null;
      if (window.__askResult === false) return custom ? custom[1] : 'No';
      return custom ? custom[0] : 'Yes';
    }
    if (cmd === 'write_file') {
      if (window.__failWritePath === args.path) throw new Error('模拟写入失败');
      window.__files[args.path] = args.content;
      window.__encodings = window.__encodings || {};
      if (args.encoding) window.__encodings[args.path] = args.encoding;
      return { mtime: 1, encoding: window.__encodings[args.path] || 'utf8' };
    }
    if (cmd === 'save_image') {
      if (window.__failSaveImage) throw new Error('模拟图片写入失败');
      return window.__saveImageResult ?? ('assets/' + args.name);
    }
    if (cmd === 'read_file' || cmd === 'read_file_with_encoding') {
      const written = window.__files[args.path];
      const encoding = cmd === 'read_file_with_encoding'
        ? args.encoding
        : ((window.__encodings && window.__encodings[args.path]) || 'utf8');
      if (written !== undefined && written !== null) return { content: written, mtime: 1, encoding };
      const fixture = window.__fixtureFiles[args.path];
      if (fixture !== undefined && fixture !== null) return { content: fixture, mtime: 1, encoding };
      if (new RegExp(${demoPathRe}).test(String(args.path || ''))) return { content: ${demo}, mtime: 1, encoding };
      if (cmd === 'read_file_with_encoding') return { content: ${demo}, mtime: 1, encoding };
      throw new Error('模拟文件不存在：' + args.path);
    }
    if (cmd === 'take_launch_files') return ${launchFiles};
    if (cmd === 'system_info') return window.__systemInfo ?? ${systemInfo};
    if (cmd === 'pandoc_status') return true;
    if (cmd === 'stat_mtime') return window.__mtime ?? null;   // 外部改动检查用，测试里可改
    if (cmd === 'import_pandoc') return '# 导入的文档\\n\\n这是 Pandoc 转换结果。';
    if (cmd === 'get_recent_files') return ${recent};
    if (cmd === 'check_update') return window.__updateInfo ?? null;
    if (cmd === 'update_target') return window.__updateTarget ?? 'linux-deb';
    if (cmd === 'download_update') {
      window.__downloadUpdateArgs = args;
      if (window.__downloadUpdateError) return Promise.reject(new Error(window.__downloadUpdateError));
      const total = args.size || 1000;
      const ms = window.__downloadMs ?? 600;
      const steps = 4;
      for (let i = 1; i <= steps; i++) {
        setTimeout(() => window.__emit('inkmark://update-progress', {
          downloaded: Math.round(total * i / steps),
          total,
          percent: (100 * i) / steps,
          done: i === steps,
        }), Math.round((ms * i) / steps));
      }
      return new Promise((resolve) => {
        setTimeout(() => resolve(window.__downloadUpdatePath ?? ('/tmp/' + (args.fileName || 'update.bin'))), ms + 60);
      });
    }
    if (cmd === 'restart_update') {
      window.__restartUpdate = args;
      return null;
    }
    if (cmd === 'themes_dir') return '/tmp/inkmark-themes';
    if (cmd === 'list_user_themes') return [
      { id: 'user:demo-theme', label: 'DemoTheme', css: '#write { color: #123456; }' },
    ];
    if (cmd === 'search_in_folder') { window.__searchArgs = args; window.__searchCalls = (window.__searchCalls || 0) + 1; return { hits: ${hits}, truncated: false }; }
    if (cmd === 'list_markdown_files') return { files: ['/tmp/folder/demo.md', '/tmp/folder/todo.md', '/tmp/folder/notes/journal.md', '/tmp/folder/notes/readme.txt'], truncated: false };
    if (cmd === 'list_documents') {
      window.__listDocsArgs = args;
      return [
      { path: '/tmp/folder/demo.md', excerpt: '这是一个用来对照 Typora 排版的中文段落。', mtime: Math.floor(Date.now() / 1000) - 86400 },
      { path: '/tmp/folder/notes/journal.md', excerpt: '今天的想法记录：把列表做成宽卡片。', mtime: Math.floor(Date.now() / 1000) - 3 * 86400 },
      { path: '/tmp/folder/notes/readme.txt', excerpt: '', mtime: null },
        { path: '/tmp/folder/todo.md', excerpt: '待办事项：检查搜索结果与滚动条。', mtime: Math.floor(Date.now() / 1000) - 9 * 86400 },
      ];
    }
    if (cmd === 'create_tree_entry') return String(args.parent).replace(/[\\/]+$/, '') + '/' + args.name;
    if (cmd === 'unique_duplicate_path') {
      const p = String(args.path);
      const dot = p.lastIndexOf('.');
      const base = dot > p.lastIndexOf('/') ? p.slice(0, dot) : p;
      const ext = dot > p.lastIndexOf('/') ? p.slice(dot) : '';
      return base + ' 副本' + ext;
    }
    if (cmd === 'copy_image') return 'assets/img.png';
    if (cmd === 'upload_image') return window.__uploadUrl ?? 'https://cdn.example.com/uploaded.png';
    if (cmd === 'upload_image_http') return window.__uploadHttpUrl ?? 'https://cdn.example.com/uploaded-http.png';
    if (cmd === 'save_history_version') {
      window.__historySaved = (window.__historySaved || []).concat([args]);
      return null;
    }
    if (cmd === 'list_history_versions') return window.__historyList ?? [];
    if (cmd === 'read_history_version') return window.__historyContent ?? '# 历史版本\\n\\n来自历史版本的内容';
    if (cmd === 'read_file_base64') return 'aGVsbG8=';
    if (cmd === 'pdf_export_native') return window.__pdfNative ?? true;
    return null;
  },
}
window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {
  unregisterListener: (_event, eventId) => {
    const h = window.__evtId[eventId];
    if (h) { delete window.__cbs[h]; delete window.__evt[h] }
    delete window.__evtId[eventId];
  },
};
// 模拟 Rust 侧 on_menu_event → emit：只触发 inkmark://menu 的监听器
window.__menu = (id) => {
  for (const k of Object.keys(window.__cbs)) {
    if (window.__evt[k] === 'inkmark://menu') window.__cbs[k]({ event: 'inkmark://menu', id: Number(k), payload: id })
  }
};
// 通用事件注入（关窗请求 inkmark://close-requested 等非菜单事件用）
window.__emit = (event, payload) => {
  for (const k of Object.keys(window.__cbs)) {
    if (window.__evt[k] === event) window.__cbs[k]({ event, id: Number(k), payload })
  }
};
`
}

/** 启动浏览器、打开页面、加载 demo 文档，返回一堆现成的断言/取值助手 */
async function openApp({
  chromium,
  url = 'http://localhost:1420/',
  viewport = { width: 1200, height: 800 },
  docText, // 可选：换成自定义文档（性能基线用大文档）
  prefs,   // 可选：预置 localStorage（偏好开关）
  files,   // 可选：预置 window.__files（模拟磁盘上已有的文件）
  launchFiles, // 可选：模拟系统用本应用打开文件时传入的 argv 文件
  recentFiles, // 可选：get_recent_files 的返回值
  searchHits,  // 可选：search_in_folder 的命中结果
  locale = 'zh-CN', // 默认按中文环境启动（语言设置默认跟随系统）
} = {}) {
  const browser = await chromium.launch()
  const errors = []
  let page
  try {
    page = await browser.newPage({ viewport, locale })
    // 上传命令桩返回的 https://cdn.example.com/... 图片会被真实浏览器请求：本地用 1x1 PNG 应答，
    // 避免在无外网环境下变成 requestfailed/console error 噪声（真实错误仍会被 realErrors 捕获）
    const stubPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lY9cAAAAAElFTkSuQmCC',
      'base64',
    )
    await page.route('https://cdn.example.com/**', (route) =>
      route.fulfill({ status: 200, contentType: 'image/png', body: stubPng }),
    )
    page.on('pageerror', (e) => errors.push(`pageerror: ${String(e.message).slice(0, 200)}`))
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console: ${msg.text().slice(0, 200)}`)
    })
    page.on('requestfailed', (req) => {
      const reason = req.failure()?.errorText ?? ''
      if (reason === 'net::ERR_ABORTED') return
      errors.push(`requestfailed: ${req.url().slice(0, 200)} (${reason})`)
    })
    await page.addInitScript(stubScript({ docText, prefs, files, launchFiles, recentFiles, searchHits }))
    await page.goto(url, { waitUntil: 'networkidle' })
    await page.waitForSelector('#write .ProseMirror', { timeout: 10000 })
  } catch (err) {
    // 启动/导航失败时必须关掉浏览器，否则残留进程会让探针挂住
    await browser.close().catch(() => {})
    throw err
  }

  const api = {
    browser,
    page,
    errors,
    /** 页面错误：pageerror + console error + 非主动中止的 requestfailed */
    realErrors: () => errors,
    /** 注入一个原生菜单 id（清单见 src-tauri/src/menu.rs 的 mod id） */
    menu: async (id, settleMs = SETTLE_MS) => {
      await page.evaluate((i) => window.__menu(i), id)
      if (settleMs > 0) await page.waitForTimeout(settleMs)
    },
    /** 注入一个原生事件（如 inkmark://close-requested） */
    emit: async (event, payload = null, settleMs = SETTLE_MS) => {
      await page.evaluate(([e, p]) => window.__emit(e, p), [event, payload])
      if (settleMs > 0) await page.waitForTimeout(settleMs)
    },
    has: (sel) => page.evaluate((s) => !!document.querySelector(s), sel),
    count: (sel) => page.evaluate((s) => document.querySelectorAll(s).length, sel),
    text: (sel) => page.evaluate((s) => document.querySelector(s)?.textContent ?? null, sel),
    box: (sel) =>
      page.evaluate((s) => {
        const el = document.querySelector(s)
        if (!el) return null
        const r = el.getBoundingClientRect()
        return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]
      }, sel),
    style: (sel, prop) =>
      page.evaluate(([s, p]) => {
        const el = document.querySelector(s)
        return el ? getComputedStyle(el)[p] : null
      }, [sel, prop]),
    calls: () => page.evaluate(() => window.__calls.map((c) => c[0])),
    /** 载入 demo 文档（走「文件 → 最近使用的文件」这条路，等价于打开文件）。
        多标签页之后「打开已打开的文件」= 切过去不重载（Typora 行为），所以每次用唯一假路径拿全新文档 */
    loadDemo: async () => {
      demoSeq++
      await page.evaluate((p) => window.__menu(`recent:${p}`), `${FIXTURES.demoPrefix}${demoSeq}.md`)
      // 换文档会重挂 Milkdown，必须等编辑器真的就绪再做后续操作（否则点选 + 菜单命令会落空）
      await page.waitForSelector('#write .ProseMirror', { timeout: 5000 })
      await page.waitForFunction(
        () => (document.querySelector('#write .ProseMirror')?.textContent ?? '').trim().length > 0,
        undefined,
        { timeout: 5000 },
      )
      if (SETTLE_MS > 0) await page.waitForTimeout(SETTLE_MS)
      const unsavedText = locale.startsWith('zh') ? '是否保存' : 'Do you want to save'
      const discardText = locale.startsWith('zh') ? '不保存' : "Don't Save"
      const unsavedModal = page.locator('.modal-overlay', { hasText: unsavedText })
      if (await unsavedModal.count()) {
        await unsavedModal.getByRole('button', { name: discardText }).click()
        if (SETTLE_MS > 0) await page.waitForTimeout(SETTLE_MS)
      }
    },
    shot: async (name) => {
      const file = path.join(os.tmpdir(), `probe-${name}.png`)
      await page.screenshot({ path: file })
      return file
    },
    close: () => browser.close(),
  }
  return api
}

/** 极简断言器：打印 ✓/✗ 并汇总，失败时进程退出码非 0（方便接 CI） */
function checker() {
  let failed = 0
  return {
    ok(label, cond, detail = '') {
      if (!cond) failed++
      console.log(`${cond ? '✓' : '✗'} ${label}${detail ? `　${detail}` : ''}`)
    },
    done() {
      console.log(failed ? `\n${failed} 项未通过` : '\n全部通过')
      return failed
    },
  }
}

module.exports = { openApp, checker, demoDoc, stubScript, DEFAULT_SYSTEM_INFO, FIXTURES }
