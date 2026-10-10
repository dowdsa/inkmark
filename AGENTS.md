# AGENTS.md — inkmark 项目记忆

> 给编码智能体的项目记忆：**每次会话开始先读这里**。细节以 `docs/` 为准，本文件只放"先知道这些才不会走错路"的东西。
> 文档索引：产品需求 `docs/PRD.md`｜开发计划 `docs/ROADMAP.md`｜技术选型 `docs/TECH_STACK.md`｜
> **界面唯一权威** `docs/TYPORA_PARITY.md`｜回归清单 `docs/REGRESSION.md`｜构建 `docs/BUILD.md`

## 1. 项目是什么

对标 Typora 的自用桌面 Markdown 编辑器（WYSIWYG）。目标：编辑体验与 Typora 一致，中文 IME 与大文档性能超过 Typora。
个人自用、无云端、无协作。**当前处于「功能补齐完成（含多标签页/快速打开/扩展语法/Pandoc 导出），待人工验收」状态**（2026-10-10）。

- 版本 0.1.1；窗口 1200×800；identifier `com.lianhaoxiong.inkmark`
- **仓库里没有 LICENSE 文件**（自用项目；要开源自己挑一个）
- 远程：`git@gitee.com:lian-haoxiong/inkmark.git`（main）

## 2. 三条不能破的规矩

1. **文档先行**：改了行为就同步 `docs/`（ROADMAP 的勾选、REGRESSION 的清单、TYPORA_PARITY 的对照表）。
2. **界面一律对标 Typora**：改 UI 前先读 `docs/TYPORA_PARITY.md`；文案查 `/mnt/d/Typora/resources/locales/zh-Hans.lproj/*.json`，**不要自己意译**；
   没实现的功能**禁用并标注**，不做点了没反应的假按钮。
3. **许可红线**：`src/typora/` 下全是本机 Typora（1.12.4，typora.io 官方版；安装目录顶层的 `version` 文件记的 35.6.0 是 **Electron** 版本号，别认错）的专有资源（CSS + 字体 + 图案），**此仓库不可公开分发**。
   要公开就得把这批文件换成自己写的或 OFL 授权的（字体本身是 OFL）。

## 3. 技术栈与文件地图

Tauri 2（Rust 壳）+ React 19 + TS + Vite 8 + Milkdown 7（ProseMirror）+ CodeMirror 6（源码模式）+ html2canvas（导出图片）。

```text
src/App.tsx                 唯一状态中枢：多标签文档/模式/侧栏/树/对话框 + 原生菜单事件分发（onMenu）
src/Menubar.tsx             ← 已删除（HTML 菜单栏是过渡方案，现在用系统原生菜单）
src/panels.tsx              偏好设置 / 关于 / 快捷键 / 许可 四个弹窗面板
src/SearchPanel.tsx         #md-searchpanel（照抄 Typora 的 id/class）
src/QuickOpen.tsx           Ctrl+P 快速打开（模糊匹配 + 键盘导航）
src/Tabbar.tsx              多标签条（多于一个标签才显示，同 Typora）
src/search.ts               查找匹配规则（纯文本层，两种模式共用）
src/theme.ts                主题：5 套内置（?inline 注入唯一的 <style id="inkmark-theme">）+ 用户主题
src/zoom.ts                 webview setZoom 缩放
src/shortcuts.ts            编辑器快捷键表（和原菜单加速键同一批 id）
src/editor/MarkdownEditor.tsx  Milkdown 装配 + 查找装饰器 + 专注/打字机插件 + 命令分发 exec()
src/editor/SourceEditor.tsx    CodeMirror 源码模式（含 @codemirror/search）
src/editor/syntaxExtensions.ts  Markdown 扩展语法（高亮/上下标/公式 KaTeX/mermaid）+ GFM 单波浪线补丁
src/ipc/index.ts            唯一碰 invoke 的地方，新增后端命令要同步这里
src-tauri/src/menu.rs       系统原生菜单（7 个菜单 + 状态同步命令 update_menu）
src-tauri/src/lib.rs        文件 IO / 快照 / 目录树 / 图片 / 主题目录 / 全文搜索 / Pandoc 导出 + 10 个单测
src/typora/                 Typora 的 CSS 与资源（勿公开）
```

**数据流**：`content`（markdown 字符串）是唯一真相，但它现在是**去抖后的**（大文档性能，见坑 2）。
Milkdown 变化 → `changeNotifyPlugin`（O(1) 通知）→ 去抖序列化 → `content`；**等不了去抖的路径
（保存/关窗/切模式/未保存守卫/外部变更检查）一律先 `freshMarkdown()` 立即序列化 flush 再判断**。
任何程序性换文档必须 `setEditorKey(v=>v+1)` 重挂编辑器。跨端调用一律走 `src/ipc/`。
多标签：live 状态永远是「当前 tab」，非当前 tab 收在 `stashRef`（见 App.tsx「多标签页的操作」一节）。

## 4. 开发环境与命令

```bash
npm install                       # 依赖（node_modules 曾被环境重置，装不上先看这个）
npm run dev                       # 只跑 Vite（改 UI 时够用；改完 CSS 记得重启，见坑 6）
npx tsc --noEmit && npm run build # 前端检查
cd src-tauri && cargo test        # 9 个 Rust 单测
npm run tauri dev                 # 完整桌面端（需要 cargo 在 PATH：source ~/.cargo/env）
npm run probe                     # 无头 Chromium 里自查界面（另开一个终端先跑 npm run dev）
npm run build:win                 # 交叉编译 Windows 安装包 → 自动投递到 D:\临时文件
```

系统依赖（Linux/交叉编译，装过；环境重置后要重装）：
`rustup`（1.99）+ `x86_64-pc-windows-msvc` target + `cargo-xwin` + `apt install llvm clang nsis`
+ `ln -sf /usr/bin/makensis /usr/local/bin/makensis.exe`。细节见 `docs/BUILD.md`。
**Windows 安装包未签名**，装的时候要点「更多信息 → 仍要运行」。

## 5. 当前界面方向：**经典模式**（2026-10-09 变更）

用户要求对标 Typora 的**经典窗口样式**（他提供了实测截图）：**系统原生标题栏 + 菜单栏**，不是自绘外壳。

- `tauri.conf.json` 必须保持 `decorations: true` —— 无边框窗口在 Windows 上**不显示菜单栏**
- 菜单栏是 `src-tauri/src/menu.rs` 的**系统原生菜单**：下拉位置/悬停/键盘导航/加速键全归 OS
- **菜单项 id 与 `src/App.tsx` 的 `onMenu()` switch 必须一致**（id 是动作名，不是文案），改一边必须改另一边；
  `src/shortcuts.ts` 的 `EDITOR_KEYS` 也共用同一批 id
- 已删除：自绘标题栏 `Titlebar.tsx`、☰ 菜单 `Megamenu.tsx`、HTML 菜单栏 `Menubar.tsx`
- 无边框模式那套 `#top-titlebar` / `#w-traffic-lights` CSS 也删了，但 `src/typora/` 里的原始 CSS 保留

## 6. 必须注意的坑

1. **中文 IME 只能人工测**（PRD 最高优先级）：`docs/REGRESSION.md` 第 1 节的 500 字连续输入清单，Agent 代不了。
2. **大文档性能：已从 3922ms/键 降到 ~220ms/键（746KB 实测）**。三个根因都修了：
   ① 每键全量序列化 → `changeNotifyPlugin`（view.update + doc.eq，O(1) 通知）+ 去抖序列化（大文档 800ms/小文档 250ms）；
   ② focusPlugin 给每个顶层块挂 node decoration → 专注模式关着时只标当前块（`md-focus` 角标不受影响）；
   ③ taskCheckbox 全量重建装饰集 → state field 增量映射（`DecorationSet.map` + 只重扫变更区间）。
   剩下的 ~200ms 是 ProseMirror 核心每键 O(顶层块数) 的 ViewDesc 更新 + 浏览器大 DOM 布局，结构性解法是 block 级懒加载（TECH_STACK 3.2），未动。
   **教训（别再犯）**：
   - 不要在 `props.decorations` 里每键全量扫文档/重建 DecorationSet（widget key 带位置=文档前部打一字、后面 widget DOM 全毁重建）；
   - 序列化去抖后，**保存/关窗/切模式/未保存守卫/外部变更检查必须先 `freshMarkdown()` flush 再判断**，否则去抖窗口内的输入会被漏判（丢数据）；
   - 文档变化通知要用 `view.update + doc.eq`（Milkdown listener 同机制），用 `appendTransaction` 会多抓挂载期的初始化事务（syncHeadingId 给标题加 id），把刚打开的文档误报成脏。
3. **原生菜单的加速键与编辑器快捷键不会重复触发**：Tauri 会调 `TranslateAcceleratorW`（`tauri-2.12.1/src/app.rs:2471`），
   按键被系统截走、不会传到 webview；截不到的（Linux 下）由 `src/shortcuts.ts` 的前端表兜底。
4. **查找的两点差异**：正则只写一半时会静默不匹配（不报错，这是故意的）；点侧栏全局搜索结果时，
   所见即所得模式选中**第一个**匹配，源码模式跳到**准确行**。
5. **导出图片**走 html2canvas 渲染 DOM，复杂 CSS 可能与屏幕有细微差别；PDF 是走系统打印对话框
   （Windows 选「Microsoft Print to PDF」），Typora 那边是 Pandoc，我们没有。
6. **这台机器上 Vite 的 file watcher 不生效**：改完 CSS/TS 要重启 `npm run dev` 再验，否则你会被旧代码骗。
7. **验证 UI 的办法**：`npm run probe`——在无头 Chromium 里加载 Vite 页面、给 Tauri IPC 打桩，
   可以截图、量 computed style、注入 `inkmark://menu` 事件验菜单。代码在 `scripts/ui-probe/`，
   四个必踩的坑（桩要按事件名分发、要返回形状正确的值、要实现 unregisterListener、改完要重启 Vite）写在那个目录的 README 里。
8. **`src/typora/` 的资源不要"清理"**：主题 CSS 引用的字体/`cubes.png`/`night/*.css` 都要在，
   缺一个 `vite build` 就会因为 `@import` 解析失败而挂掉。
9. **`getRecentFiles()` 返回值当边界数据校验**（已做）：形状不对会让整个菜单渲染崩掉。

## 7. 已知未做（别当 bug）

所见即所得下的 Markdown 语法自动配对、安全设置、
专注/打字机之外的更多视图项、
Windows 原生菜单的观感确认（我这边看不到）。
主题菜单已含内置+用户主题（`src-tauri/src/menu.rs` 启动时扫主题目录，运行中新增的 .css 要重开应用或从偏好设置里选）。
**GFM 单波浪线删除线被无条件关掉了**（Typora 的删除线只有 ~~x~~；GFM 默认连 ~x~ 也算，
会把文档里的 ~2~ 保存成 ~~2~~）——补丁在 syntaxExtensions.ts 的 remarkSyntax 里。
代码块的行号/缩进开关改了会重挂编辑器（光标回到开头），同 Typora 的「重启后生效」。
