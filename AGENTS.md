# AGENTS.md — inkmark 项目记忆

> 给编码智能体的项目记忆：**每次会话开始先读这里**。细节以 `docs/` 为准，本文件只放"先知道这些才不会走错路"的东西。
> 文档索引：产品需求 `docs/PRD.md`｜开发计划 `docs/ROADMAP.md`｜技术选型 `docs/TECH_STACK.md`｜
> **界面唯一权威** `docs/TYPORA_PARITY.md`｜回归清单 `docs/REGRESSION.md`｜构建 `docs/BUILD.md`

## 1. 项目是什么

对标 Typora 的自用桌面 Markdown 编辑器（WYSIWYG）。目标：编辑体验与 Typora 一致，中文 IME 与大文档性能超过 Typora。
个人自用、无云端、无协作。**当前处于「功能补齐完成（含多标签页/快速打开/扩展语法/图表围栏/Pandoc 导出），待人工验收」状态**（2026-10-10）。

- 版本 0.1.1；窗口 1200×800；identifier `com.lianhaoxiong.inkmark`
- **仓库里没有 LICENSE 文件**（自用项目；要开源自己挑一个）
- 远程：`git@gitee.com:lian-haoxiong/inkmark.git`（main）

## 2. 三条不能破的规矩

1. **文档先行**：改了行为就同步 `docs/`（ROADMAP 的勾选、REGRESSION 的清单、TYPORA_PARITY 的对照表）。
2. **界面一律对标 Typora**：改 UI 前先读 `docs/TYPORA_PARITY.md`；文案查 `/mnt/d/Typora/resources/locales/zh-Hans.lproj/*.json`，**不要自己意译**；
   没实现的功能**禁用并标注**，不做点了没反应的假按钮。
3. **许可红线（正在拆除中）**：`src/typora/` 下是本机 Typora（1.12.4，typora.io 官方版；安装目录顶层的 `version` 文件记的 35.6.0 是 **Electron** 版本号，别认错）的专有资源，**此仓库暂不可公开分发**。
   要公开必须逐块替换，进度：
   - ✅ **图表库**：原 `diagram.min.js`（从 Typora 的 `app.asar` 拷出的打包产物）已删除，改用 npm 的
     `flowchart.js` + `@rokt33r/js-sequence-diagrams`（上游 MIT / BSD-2）。注：后者是老式 bundle，
     **要先把 `_`(underscore) 与 `Raphael` 挂到全局再动态 import**（静态 import 会被提升 → `_ is not defined`，
     并且模块图报错会让整个编辑器挂不上）。探针有「三种围栏都渲染出 SVG」的断言守着。
   - ✅ **内容层排版 + 主题**：`src/styles/content.css`（自写排版，替代 base.css）+
     `src/styles/theme-{github,night}.css`（自写浅/深色主题，补齐外壳依赖的那套 CSS 变量）。
     被替代的原文件已删：`base.css`、`themes/`（5 套主题 + 全部 woff2 字体，约 500KB）、
     `codemirror.css`（CM5 时代的，我们的代码块是 CM6 自带主题，早就没用）、
     `megamenu.css` + `cubes.png`（☰ 面板早已删除）—— 一次删掉约 630KB 专有资源。
     主题从 5 套变 2 套（id 保持 github/night，老用户偏好不丢）；menu.rs 的主题列表也要同步。
   - ⏳ **外壳 CSS**：`base-control.css`（76KB）+ `window.css`（28KB）+ 2 个 Raleway woff2 —— 最后一块。
     这一层负责侧栏/状态栏/对话框/文件树的布局与观感，替换时要靠探针 + 截图逐个比。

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
src/styles/content.css      自写的内容层排版（替代 Typora 的 base.css）
src/styles/theme-*.css      自写的内置主题（浅色/深色），负责那套 CSS 变量契约
src/theme.ts                主题：2 套内置（?inline 注入唯一的 <style id="inkmark-theme">）+ 用户主题
src/zoom.ts                 webview setZoom 缩放
src/shortcuts.ts            编辑器快捷键表（和原菜单加速键同一批 id）
src/editor/MarkdownEditor.tsx  Milkdown 装配 + 查找装饰器 + 专注/打字机插件 + 命令分发 exec()
src/editor/SourceEditor.tsx    CodeMirror 源码模式（含 @codemirror/search）
src/editor/syntaxExtensions.ts  Markdown 扩展语法的界面/渲染侧（schema、KaTeX node view、图表 widget）
src/editor/syntaxRemark.ts     同上但只管 remark/mdast 层 —— **刻意浏览器无关**，所以单测能直接跑它
test/parse.test.ts             解析层单测（node 内置 runner，npm test）：语法开关 round-trip + GFM 单波浪线补丁
src/editor/taskCheckbox.ts     任务列表勾选框（widget 装饰器，state field 增量映射）
src/export.ts                  导出 HTML 的装配：把公式/图表渲染进导出文件 + 内联 KaTeX 样式（抄 MarkText 思路）
src/types/                     本地 d.ts 覆盖（micromark-extension-mark / mdast-util-mark 没有可用类型）
src/ipc/index.ts            唯一碰 invoke 的地方，新增后端命令要同步这里
src-tauri/src/menu.rs       系统原生菜单（7 个菜单 + 状态同步命令 update_menu）
src-tauri/src/lib.rs        文件 IO / 快照 / 目录树 / 图片 / 主题目录 / 全文搜索 / Pandoc 导入导出
                            / 外部改动监听（notify）+ 10 个单测
src/typora/                 Typora 的 CSS 与字体资源（**正在替换中，勿公开**；图表库已换成 npm 包）
site/                       官网（静态单页，零依赖）：index.html + 真机截图 + 部署说明（site/README.md）
scripts/ui-probe/shots.cjs  用探针那套生成官网截图（npm run shots）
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
npm test                          # 解析层单测（node 内置 runner，零依赖；锁 GFM 补丁 + 扩展语法 round-trip）
npm run shots                     # 重新生成官网截图（需先 npm run dev）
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
10. **mermaid 的 SVG 不能只按 `image/svg+xml` 解析**：标签里有 `<br>` 时 mermaid 走 htmlLabels，
    输出的是 **HTML 写法**（`<br>` 不闭合），严格 XML 解析报 `Opening and ending tag mismatch: br`，
    于是**所有带换行的流程图都退化成源码**（跟图多大无关，`A["上<br/>下"] --> B` 就能触发）。
    正解在 `syntaxExtensions.ts` 的 `parseDiagramSvg`：XML 失败就按 `text/html` 再解析一次取 `<svg>`，
    并摘掉 `<script>` 再入文档。**另一个连带教训**：那条解析失败的路径当时直接 `return`，没撤 4 秒看门狗，
    结果用户看到的永远是「图表渲染超时」，真因被盖掉——**任何提前 return 的分支都要撤自己的定时器**。
11. **这台机器上 playwright 没了**（`~/.npm/_npx` 和 `~/.cache/ms-playwright` 都被重置，`npm run probe` 跑不起来）。
    临时验 UI 的零依赖办法：`google-chrome --headless=new --remote-debugging-port=9333 --user-data-dir=/tmp/... --proxy-server=direct://`
    + Node 自带 WebSocket 说 CDP（`Target.createTarget` → `Target.attachToTarget{flatten:true}` → `Runtime.evaluate`）。
    **别用 `--dump-dom` 验异步渲染**：它在 load 事件就返回，setTimeout 里的东西全丢；
    也别用 `--virtual-time-budget`：虚拟时间会让 `setTimeout` 提前触发，异步竞态的结论是假的（我就被它骗过一次）。
    另外 `flow-app-test.html` 那种测试页要放在项目根目录（Vite 才认），把 `harness.cjs` 的 `stubScript()` 注进 `<head>`，
    并且**轮询 `window.__evtId` 非空再发 `__menu()`**——桩的 `listen` 注册是 async 的，早发会丢事件。

## 6.5 已知 bug（未修，下次动手从这里挑）

> 2026-10-10 全库通读时逐个定位的，都带出处。分三档：**会错数据 / 会错功能 / 不影响使用**。

**A. 会丢数据或写坏文件（优先）**
1. **侧栏拖拽移动 / 重命名的路径判断只认 `/`**（`src/Sidebar.tsx:126`、`:287` 用 `startsWith(dragging + '/')`；
   `src-tauri/src/lib.rs:311` 的兜底路径硬编码 `/nonexistent`）。Windows 安装包已经在发，
   树里的路径是反斜杠时「不能拖进自己的子目录」这条守卫会失效。`src/paths.ts` 本身两种分隔符都认，问题在这几处手写比较。
2. **`write_file` 的临时文件名是固定的 `{path}.inkmark-tmp`**（`lib.rs:65`）。同一文件并发保存会互相踩；
   Windows 上目标被别的程序锁住时 rename 直接失败。
3. **读进去是 GB18030、写出来永远是 UTF-8**（`lib.rs:51` vs `lib.rs:63`），BOM 也会被吃掉：
   用记事本 ANSI 存的 md 文件，打开再保存就静默转码了。自用可以接受，但要心里有数。

**B. 功能不对/不一致**
4. **`mermaidPlugin` 的增量重扫只补 `mermaid` 块**（`src/editor/syntaxExtensions.ts:519-529`）：
   新敲一个 ` ```flow ` / ` ```sequence ` 围栏、或改动已有 flow/sequence 块的内容，图不会出现，
   要重开文件才显示（只有事务步数 >8 触发全量重扫时才补回来）。顺带：flow/sequence 的 widget 放在
   块尾 `after`，mermaid 的 stale 清理按 `find(pos, pos+nodeSize)` 找，两类放置位置也不一致。
5. **查找面板开着时，WYSIWYG 每键全量重扫全文**（`src/editor/MarkdownEditor.tsx:152-155`）：
   `searchPlugin` 是唯一没用 state-field 增量映射的装饰器插件（taskCheckbox/mermaid 都改了）——大文档上的明显热点。
   同一处还有第二个问题：`SearchState.current` 只由 meta 更新，文档编辑后它可能指向错的匹配。
6. ~~**导出 HTML 丢公式和图表**~~ **已修（2026-10-10）**：原来 `toHTML()` 是裸 `DOMSerializer`，
   math 节点只序列化成带 `data-value` 的空 span、图表是装饰器根本不在 schema 里。
   现在导出前走 `src/export.ts` 的 `renderExportBody()`：就地渲染公式（KaTeX）与图表
   （mermaid/flow/sequence，用编辑器里**同一套**渲染函数），并内联 KaTeX 样式做成单文件。
   注意点：
   - 序列化出来的代码块形状是 `<pre data-language="mermaid"><code>…</code></pre>`
     （语言在 `pre` 的 `data-language` 上，不是 `<code class="language-…">`）—— 两处都兼容；
   - 导出文件里 KaTeX **字体不会跟着走**（内联 CSS 里的 `fonts/…` 相对路径不存在）→ 回退系统字体，
     和 MarkText 同样的限制；
   - 这个改动是抄 MarkText 的 `muya/lib/utils/exportHtml.js` 思路（它是 markdown→marked 重渲一遍，
     我们是直接序列化 PM 文档，所以只做后半段）。
7. **源码模式的 `exec()` 只认 `undo`/`redo`/`select-all`**（`src/editor/SourceEditor.tsx:165-178`）：
   其余命令静默无反应，目前靠 `update_menu` 的 `canEdit` 把菜单灰掉兜住——新增编辑器命令时容易漏这一处。
8. **所见即所得的「替换」插的是纯文本**（`MarkdownEditor.tsx:517`、`:528` 用 `insertText`）：
   替换串里写 `**x**` 不会重新解析成格式，Typora 会。
9. **侧栏全局搜索结果点击：所见即所得只选中第一个匹配**（`src/App.tsx:819-820` 走 `findNext(false)`），
   源码模式才跳到准确行。已在 REGRESSION 里记为「与 Typora 的已知差异」，但定位能力本身是缺的。
10. **模式切换的光标映射是近似的**（`src/caret.ts:6-7` 自己写着 TODO）：重复内容或大量富文本会落到附近位置；
    精确方案要 serializer 级位置表，原计划留到性能/IME 那轮做，没做。

**C. 工程性问题（不影响功能，但会骗人）**
11. **`read_dir_tree_shows_dirs_first_and_filters_unsupported` 少了 `#[test]`**（`lib.rs:447`）：
    11 个测试函数只挂了 10 个，这个**从来没跑过**。所以文档里「10 个单测」的说法要理解成「在跑的有 10 个，还有 1 个是死的」。
12. **`remarkSyntax` 的 GFM 单波浪线补丁依赖 micromark 扩展的内部形状**（`syntaxRemark.ts` 里整体替换
    `text[126]` 数组槽位）：升级 `micromark-extension-gfm` 可能**静默失效**，失效后 `~2~` 会被保存成 `~~2~~`。
    **已有单测兜底**（`npm test` 的两条断言：`~2~` 必须是 text、`~~x~~` 必须仍是 delete）—— 升级依赖后跑 npm test。
    **同一轮实测到的两件事**（别再当 bug 修）：
    - 字面 `~` 保存时**仍会**转义成 `\~`：`~` 在 mdast-util-to-markdown 的**内置默认 unsafe 表**里，
      `options.unsafe` 只能增不能减默认项，所以去不掉。语义无损（重新解析回来还是 `~`），单测按现状锁定。
    - 只启用「上标」时 `^x^` 曾会被误判成 subscript（靠 `m[1] != null` 猜类型），
      App 里会因 subscript schema 未注册而**整篇解析失败**；已改命名捕获组，单测锁住。
13. **搜索/索引的截断是静默的**：`list_markdown_files` 上限 5000（`lib.rs:227`）、
    `search_in_folder` 上限 500 文件 / 200 命中（`lib.rs:648`），都不带「结果不全」标志，用户以为搜过了。
    另外 `search_in_folder` 用 `read_to_string`，非 UTF-8 的文件被静默跳过（`lib.rs:671`）。
14. **Linux 的「导出 PDF」其实还是系统打印对话框**（`lib.rs:765`，GTK FFI 那步当时明确没做）；
    **macOS 连 `print_to_pdf` 分支都没有**，真要上 macOS 得先补。
15. **`PANDOC_MISSING` 是后端和前端的魔法字符串协议**（`lib.rs:161`），且所有错误都是中文展示字符串：
    改文案会把判断一起改坏，没有错误类型。
16. **`App.css` 有两套偏好面板规则**（`.pref-row` 在 `:581` 和 `:877` 各一份），另有 `.mermaid-diagram`、
    `.copy-button`、`[aria-selected]`、`.searchpanel-search-option-btn.select` 四组重复选择器。
    **改样式必须改后面那一份**，改前面那份会被静默覆盖。
17. **菜单 id 要四处手工对齐**：`src-tauri/src/menu.rs` 的 `mod id` ↔ `src/App.tsx` 的 `onMenu()` ↔
    `src/shortcuts.ts` 的 `EDITOR_KEYS` ↔ `src/panels.tsx` 里 `ShortcutsPanel` 的静态快捷键表（第四份是纯文案，最容易被忘）。
18. **探针条数文档过期**：`docs/REGRESSION.md` 和 `scripts/ui-probe/README.md` 写「62 条」，
    `checks.cjs` 实际有 70 处 `c.ok()`。

## 7. 已知未做（别当 bug）

所见即所得下的 Markdown 语法自动配对、安全设置、
专注/打字机之外的更多视图项、
Windows 原生菜单的观感确认（我这边看不到）。
主题菜单已含内置+用户主题（`src-tauri/src/menu.rs` 启动时扫主题目录，运行中新增的 .css 要重开应用或从偏好设置里选）。
**GFM 单波浪线删除线被无条件关掉了**（Typora 的删除线只有 ~~x~~；GFM 默认连 ~x~ 也算，
会把文档里的 ~2~ 保存成 ~~2~~）——补丁在 syntaxExtensions.ts 的 remarkSyntax 里。
代码块的行号/缩进开关改了会重挂编辑器（光标回到开头），同 Typora 的「重启后生效」。
