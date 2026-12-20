# UI 探针（无头自查界面）

**为什么需要它**：Tauri 窗口跑在 WSLg 上，`x11grab` 截 `:0` 只能截到全黑（那个 X server 上只有 Weston 自己的窗口），
所以「改完 UI 看一眼」这件事在容器里做不了。这里的做法是：**用无头 Chromium 加载同一个 Vite 页面，
给 Tauri 的 IPC 打桩**，于是可以截图、量 `computed style`、注入原生菜单事件。

它是**行为自查**，不是像素对照。尺寸文案那套看 `docs/TYPORA_PARITY.md`。

## 用法

```bash
npm run dev                # 另开一个终端，先把 Vite 起在 1420
npm run probe              # 跑 scripts/ui-probe/checks.cjs
```

`npm run probe` 会把 `✓/✗` 一行行打出来，有失败时退出码非 0。
需要 `playwright`：脚本会先找项目里的，找不到就去 `~/.npm/_npx/*/node_modules` 里找（本机验证时一直这么用）；
都没有就 `npm i -D playwright`（浏览器已经在 `~/.cache/ms-playwright`，不会再下载）。

## 打桩的四个坑（踩过的）

1. **`invoke` 要按命令返回形状正确的值**：`read_dir_tree` 必须返回 `[]` 而不是 `null`
   （App 里会 `...nodes` 展开），`get_recent_files` 必须返回数组（否则菜单渲染直接炸）。
   桩返回 `null` 导致的白屏，看起来像「应用坏了」，其实是桩的问题。
2. **回调要按事件名分发**：所有 `listen()` 的回调都存在一起，如果统一触发，
   关窗/拖拽的监听器也会被菜单事件打到 —— toggle 类动作会互相抵消（侧边栏点了不动、粗体加了又取消），
   看着像功能坏了，实际是桩的问题。`harness.cjs` 里按 `args.event` 记录了每个回调的事件名。
3. **必须实现 `__TAURI_EVENT_PLUGIN_INTERNALS__.unregisterListener`**：否则 React StrictMode 下
   effect 跑两遍会留下两个监听器，一个动作触发两次。
4. **改完 CSS/TS 要重启 `npm run dev`**：这台机器上 Vite 的 file watcher 不生效，
   否则你会被旧代码骗（我就在这上面浪费过一次验证）。

## 文件

| 文件 | 作用 |
| --- | --- |
| `harness.cjs` | 打桩 + 打开页面 + `menu()`/`has()`/`box()`/`style()`/`shot()` 等助手 + 极简断言器 |
| `checks.cjs` | 一套现成的检查（外壳、菜单→动作、视图开关、查找替换、编辑器命令、三条导出路径、pageerror） |
| `demo.md` | 自查用文档：六级标题、列表、任务列表、表格、引用、代码块、中英混排 |

## 加新检查

```js
const { loadPlaywright? } = ... // 见 checks.cjs 顶部
const app = await openApp({ chromium })
await app.loadDemo()
await app.menu('your-menu-id')          // id 清单见 src-tauri/src/menu.rs 的 mod id
c.ok('描述', await app.has('#某选择器'))
console.log(await app.shot('my-case'))  // 截图存 /tmp/probe-my-case.png
```

要看图：`app.shot('x')` 之后直接读 `/tmp/probe-x.png`（Agent 可以用 read 工具看）。
