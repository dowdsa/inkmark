# AGENTS.md — inkmark 项目记忆

> 给编码智能体的项目记忆：**每次会话开始先读这里**。细节以 `docs/` 为准，本文件只放"先知道这些才不会走错路"的东西。
> 文档索引：产品需求 `docs/PRD.md`｜开发计划 `docs/ROADMAP.md`｜技术选型 `docs/TECH_STACK.md`｜
> **界面唯一权威** `docs/TYPORA_PARITY.md`｜回归清单 `docs/REGRESSION.md`｜构建 `docs/BUILD.md`

## 1. 项目是什么

对标 Typora 的自用桌面 Markdown 编辑器（WYSIWYG）。目标：编辑体验与 Typora 一致，中文 IME 与大文档性能超过 Typora。
个人自用、无云端、无协作。**当前处于「功能补齐完成（多标签页/快速打开/分栏预览/文档列表/扩展语法/图表围栏/Pandoc 导入导出/官网/检查更新 + 菜单五轮补齐 + 文件树/文件关联/图片尺寸/内置 HTTP 图床/大文档懒渲染/专注与打字机模式全模式支持）+ 界面按参考界面重做（自绘标题栏/画布卡片/胶囊标签），待人工验收」状态**（2026-12-30）。

- 版本 0.3.0；窗口 1200×800（默认尺寸，可手动缩小；长菜单溢出时用上下箭头滚动）；identifier `com.lianhaoxiong.inkmark`
- **项目公开源码、保留所有权利**（无 LICENSE 文件；2027-01-01 起见下 GitHub 公开仓库以便用免费 macOS Actions 构建 DMG，gitee 仍为镜像）
- 远程：`git@gitee.com:lian-haoxiong/inkmark.git`（main）

## 2. 三条不能破的规矩

1. **文档先行**：改了行为就同步 `docs/`（ROADMAP 的勾选、REGRESSION 的清单、TYPORA_PARITY 的对照表）。
2. **界面一律对标 Typora**：改 UI 前先读 `docs/TYPORA_PARITY.md`；文案查 `/mnt/d/Typora/resources/locales/zh-Hans.lproj/*.json`，**不要自己意译**；
   没实现的功能**禁用并标注**，不做点了没反应的假按钮。
3. **许可红线（已拆除，且有机器检查了）**：原先 `src/typora/` 下的 Typora 专有资源（CSS ~190KB + 字体 ~500KB + 图表库 diagram.min.js ~208KB）
   已经全部替换为自写代码或 npm 合规依赖，目录已删除。**此仓库现在可以公开分发（项目公开源码、保留所有权利）**。
   这条过去只靠人记，现在由 `npm run license:check`（`scripts/license-check.cjs`，零依赖）三处卡住：
   ① 依赖许可（扫两个 lock，分「宽松 / 弱 copyleft / 需登记豁免 / 违规」，并从根 `dependencies` 做可达性分析区分「进安装包」和「只在开发期」；
   判不出许可的运行时依赖也算违规，兜底顺序是 lock → package.json → LICENSE 正文）；
   ② 专有资源路径（`src/typora/`、`diagram.min.js`、`*.asar` 回来就报错）；
   ③ `src/`、`public/` 下源文件里出现 Typora 版权标记/`typora.io`（docs/ 与 AGENTS.md 里提 Typora 是正常的，不扫）。
   非 OSI 依赖必须在脚本顶部的 `EXCEPTIONS` 里**显式登记理由**才放行 —— 宁可加一行，不要静默放过。
   **`npm run hooks:install` 把它装成 pre-push 钩子**（换机器/重装环境后要再跑一次；`.git/hooks` 不进版本库）。
   注意 ②③ 查的是 `git ls-files`（=会分发的东西），**未跟踪的本地文件不在射程内**。
   三条都做过破坏性自测：塞一个 GPL 运行时依赖、`src/typora/probe.css`、未登记的 `SEE LICENSE IN` 都能被拦下且 `git push` 退出码 1。
   拆除过程分三步（详见过往提交记录）：图表库 → npm 包（flowchart.js + js-sequence-diagrams）；
   内容层排版 + 主题 → 自写 `src/styles/content.css` + `theme-{github,night}.css`；
   外壳 → 自写 `src/styles/chrome.css`（侧栏/tab/文件树/状态栏/下拉菜单/搜索输入框）。
   教训：js-sequence 的 dist 是老式 bundle，用全局 `_`(underscore) 与 `Raphael`（包声明了依赖却没 require），
   **要先挂全局再动态 import**（静态 import 会被提升 → `_ is not defined`，模块图报错还会把整个编辑器挂掉）。

## 3. 技术栈与文件地图

Tauri 2（Rust 壳）+ React 19 + TS + Vite 8 + Milkdown 7（ProseMirror）+ CodeMirror 6（源码模式）+ html2canvas-pro（导出图片）。

```text
src/App.tsx                 唯一状态中枢：多标签文档/模式/侧栏/树/对话框 + 原生菜单事件分发（onMenu）
src/Menubar.tsx             ← 已删除（HTML 菜单栏是过渡方案，现在用系统原生菜单）
src/panels.tsx              偏好设置（左分类导航：通用/编辑器/图像/Markdown/导出/文件 + 快捷键）/ 关于 弹窗面板
src/settings.ts             偏好设置 schema + 默认值 + localStorage（inkmark.settings.v1）+ 旧键迁移 + useSettings/getSettings/updateSettings
src/i18n.ts                 界面语言（zh / en，默认跟随系统）：中文 key + EN 字典、useI18n()、localizeError、applyDocumentLang
src/exportOutline.ts        导出 HTML 的 <details> 大纲侧边栏（无脚本）
src/SearchPanel.tsx         #md-searchpanel（照抄 Typora 的 id/class）
src/Statusbar.tsx           状态栏（卡片底部）：左 侧栏开关 + 文件目录（点击打开）；右 字数/LF-CRLF/字符集/齿轮(偏好设置)
src/UpdateDialog.tsx        检查更新弹窗（分组日志、应用内下载进度条、重启更新）
src/QuickOpen.tsx           Ctrl+P 快速打开（模糊匹配 + 键盘导航）
src/Titlebar.tsx            自绘标题栏（decorations:false）：☰ 弹出原生菜单 / 侧栏开关 / 查找 / 标签胶囊(始终显示) / 源代码开关 / 窗口控制
src/ipc/index.ts            唯一碰 invoke 的地方（含 popupAppMenu → Rust popup_app_menu）
src/search.ts               查找匹配规则（纯文本层，两种模式共用）
src/styles/content.css      自写的内容层排版（标题/段落/列表/表格/代码块/公式/图表/打印）
src/styles/chrome.css       自写的外壳层（侧栏/tab/文件树/状态栏/下拉菜单/搜索输入框）
src/styles/theme-*.css      自写的内置主题（浅色/深色），负责那套 CSS 变量契约
src/theme.ts                主题：2 套内置（?inline 注入唯一的 <style id="inkmark-theme">）+ 用户主题
src/zoom.ts                 webview setZoom 缩放
src/lineEndings.ts          行尾检测/归一化（LF/CRLF，读入统一 LF、保存按所选写盘）
src/shortcuts.ts            编辑器快捷键表（和原菜单加速键同一批 id）
src/editor/MarkdownEditor.tsx  Milkdown 装配 + 查找装饰器 + 专注/打字机插件 + 命令分发 exec()
src/editor/SourceEditor.tsx    CodeMirror 源码模式（含 @codemirror/search）
src/editor/syntaxExtensions.ts  Markdown 扩展语法的界面/渲染侧（schema、KaTeX node view、图表 widget）
src/editor/syntaxRemark.ts     同上但只管 remark/mdast 层 —— **刻意浏览器无关**，所以单测能直接跑它
src/editor/structureSchemas.ts 下划线 / 引用链接 / 定义块 / 目录块的 PM schema 与 NodeView（无 CSS/DOM 依赖，Node 单测直接跑真实 schema）
src/editor/assistPlugins.ts   偏好设置交互插件：语法标记/格式条/斜杠菜单/表情补全/复制为 Markdown
src/editor/highlightStyle.ts   代码块/源码模式的语法高亮样式（颜色走 --code-* 主题变量，浅深色自动跟随）
test/*.test.ts               单测（node 内置 runner，npm test）：parse=语法开关 round-trip + 受控 GFM（单波浪线/autoLink）；
                            path-separators=按事故命名的 Windows 分隔符回归锁（6.5.1）
src/editor/taskCheckbox.ts     任务列表勾选框（widget 装饰器，state field 增量映射）
src/export.ts                  导出 HTML 的装配：把公式/图表渲染进导出文件 + 内联 KaTeX 样式（抄 MarkText 思路）
src/types/                     本地 d.ts 覆盖（micromark-extension-mark / mdast-util-mark 没有可用类型）
src/ipc/index.ts            唯一碰 invoke 的地方，新增后端命令要同步这里
src-tauri/src/menu.rs       系统原生菜单（7 个菜单 + 状态同步命令 update_menu）
src-tauri/src/lib.rs        文件 IO / 快照 / 目录树 / 图片 / 主题目录 / 全文搜索 / Pandoc 导入导出
                            / 外部改动监听（notify）/ 检查更新（ureq 拉 latest.json）/ 应用内更新（下载/校验/重启）+ 字符集读写 + 在跑的 43 个单测
site/                       官网（React 19 + TS + Vite Apple 编辑式静态站：首屏 LiveDemo 在线可输入编辑器、Bento 功能、DawnUI 日夜切换滑块、深色性能舞台、平台切换下载；不展示截图/录屏，三平台下载栏目 + Windows x64/ARM64/x86 + macOS arm64/x64 DMG + Linux AppImage/deb + 独立更新日志页 /changelog.html；SEO/GEO 预渲染 + JSON-LD + FAQ + robots/sitemap/llms.txt）：src/ 页面源码（含 LiveDemo.tsx）+ public/ 资源、dawnui/LICENSE.md（PolyForm Noncommercial 1.0.0）与 latest.json + dist/ 构建产物（npm run site:build）
                            + 分享图 + download/ 安装包
                            + 部署说明与待办清单（site/README.md）
scripts/ui-probe/perf.cjs   打字延迟实测（npm run dev 后 node scripts/ui-probe/perf.cjs 30）
server/                     官网反馈后端（Go 1.23 + MySQL + Redis，独立服务）：main.go/api.go/store.go/ratelimit.go +
                            admin.go（Go 托管 React 管理后台 /admin/，embed admin-dist）+ analytics.go（浏览/下载统计）+
                            admin/ 管理后台源码（React+Vite，账号密码登录，响应式概览统计/反馈管理与加载骨架；admin-dist 为构建产物）+
                            migrations/001_feedback.sql + Dockerfile + .env.example + README.md（POST /api/feedback 收反馈，
                            存 MySQL，Redis 按 IP 哈希限流；/api/admin/feedbacks 带 Bearer Token 查/改状态）
site/feedback.html          官网问题反馈独立页入口（/feedback.html）
site/src/FeedbackPage.tsx   官网问题反馈页：POST FEEDBACK_API（默认 /api/feedback）
site/src/analytics.ts       官网埋点：页面浏览与下载点击上报（/api/track/pageview、/api/track/download）
scripts/ui-probe/og-image.cjs 生成官网分享图 site/public/assets/og.png（黑白纯文字卡片，不是截页面）
scripts/site-check.cjs      官网发布数据一致性检查（npm run site:check；-- --deploy 加查部署前必改的三处 + 预渲染/JSON-LD）
scripts/prerender-site.cjs  官网构建时预渲染：把 entry-server 渲染的正文与 JSON-LD 注入 site/dist/index.html
.github/workflows/build-macos.yml  macOS arm64/x64 DMG 的 GitHub Actions 构建（macos-15-intel，workflow_dispatch，artifact 上传）
scripts/license-check.cjs   许可红线机器检查（依赖许可四档 + 可达性分「进安装包/仅开发期」+ 专有资源路径/版权文本）
scripts/install-hooks.cjs   把 git 钩子装进 .git/hooks（npm run hooks:install；已存在且不同则不覆盖，--force 才覆盖）
scripts/git-hooks/pre-push  推送前自动跑 license:check —— .git/hooks 不进版本库，所以钩子本体要提交在这里
```

**数据流**：`content`（markdown 字符串）是唯一真相，但它现在是**去抖后的**（大文档性能，见坑 2）。
Milkdown 变化 → `changeNotifyPlugin`（O(1) 通知）→ 去抖序列化 → `content`；**等不了去抖的路径
（保存/关窗/切模式/未保存守卫/外部变更检查）一律先 `freshMarkdown()` 立即序列化 flush 再判断**。
任何程序性换文档必须 `setEditorKey(v=>v+1)` 重挂编辑器。跨端调用一律走 `src/ipc/`。
多标签：live 状态永远是「当前 tab」，非当前 tab 收在 `stashRef`（见 App.tsx「多标签页的操作」一节）。

## 4. 开发环境与命令

Node 版本固定在仓库根 `.nvmrc`（固定到 minor `26.15`，由 nvm 解析最新补丁；本地当前 `26.15.1`）；用 nvm 时先 `nvm use`，GitHub Actions 也读取 `.nvmrc`。

```bash
npm install                       # 依赖（node_modules 曾被环境重置，装不上先看这个）
npm run dev                       # 只跑 Vite（改 UI 时够用；改完 CSS 记得重启，见坑 6）
npx tsc --noEmit && npm run build # 前端检查
npm test                          # 单测（node 内置 runner，零依赖；解析层 round-trip + GFM 补丁 + 路径分隔符回归）
npm run site:check                # 官网发布数据一致性检查（-- --deploy 加查部署前必须改的三处）
npm run license:check             # 许可红线机器检查（依赖许可 + 专有资源路径/版权文本），pre-push 会自动跑
npm run hooks:install             # 装 git 钩子（环境重置后要重跑一次；--force 才覆盖已有钩子）
cd src-tauri && cargo test        # 23 个在跑的 Rust 单测
cd server && go test ./...       # 官网反馈后端单测（Go 1.23+，MySQL/Redis；联调见 server/README.md）
npm run admin:build              # 构建 Go 托管的管理后台（/admin/，生成 server/admin-dist 后重新 go build）
npm run tauri dev                 # 完整桌面端（需要 cargo 在 PATH：source ~/.cargo/env）
npm run probe                     # 无头 Chromium 里自查界面（另开一个终端先跑 npm run dev）
npm run build:win                 # 交叉编译 Windows 三架构安装包（x64/ARM64/x86）→ 自动投递到 G:\
npm run build:win:x64             # 只构建 x64
npm run build:win:arm64           # 只构建 ARM64（XWIN_CROSS_COMPILER=clang）
npm run build:win:x86             # 只构建 x86 32 位（XWIN_CROSS_COMPILER=clang）
npm run build:linux               # 构建 Linux x64 deb + AppImage（投递 /mnt/g 与 site/public/download）
npm run build:mac                 # 构建 macOS arm64 + x64（必须 macOS 主机）
```

系统依赖（Linux/交叉编译，装过；环境重置后要重装）：
`rustup`（1.99）+ `x86_64-pc-windows-msvc` / `aarch64-pc-windows-msvc` / `i686-pc-windows-msvc` targets + `cargo-xwin` + `apt install llvm clang nsis`；Linux 构建需 WebKitGTK/GTK dev 库 + dpkg-deb/fakeroot（AppImage 由 Tauri 下载 linuxdeploy）
+ `ln -sf /usr/bin/makensis /usr/local/bin/makensis.exe`。细节见 `docs/BUILD.md`。
**Windows 安装包未签名**，装的时候要点「更多信息 → 仍要运行」；支持 Windows 10/11 x64、Windows 11 ARM64、Windows 10 32 位（未验证 Windows 7/8，Tauri 2 / Rust / WebView2 已不支持）。

## 5. 当前界面方向：**参考界面风格**（2026-12-24 变更；此前 2026-10-09 的「经典模式」已废弃）

用户给了一张其他 md 编辑器的截图（`PixPin_2026-12-24_10-08-35.png`，在仓库根，未提交），要求借鉴它的界面：
**自绘标题栏（`decorations: false`）+ 浅蓝灰画布 + 白色圆角卡片 + 胶囊标签/文件树 + 白色状态栏**。
内容排版（标题/段落/表格等）与文案仍对标 Typora（`docs/TYPORA_PARITY.md` 为准）。

- `tauri.conf.json` 现在 `decorations: false`：**原生菜单栏不再显示**，但它仍是 `src-tauri/src/menu.rs` 的同一份原生菜单
  —— setup 里 `app.set_menu(menu.clone())` 后 `win.hide_menu()`（防 Windows 在客户区画菜单栏），
  再用 `popup_app_menu` 命令（`AppMenu(Mutex<Option<Menu<Wry>>>)`）让 ☰ 按钮调 `window.popup_menu(menu)` 在原位弹出。
  加速键走 Tauri 的 `TranslateAcceleratorW`（`manager.menu.menus` 里的 HACCEL，与菜单栏是否显示无关），`update_menu` 照旧改勾选/可用/最近文件。
- **菜单项 id 与 `src/App.tsx` 的 `onMenu()` switch 必须一致**（id 是动作名，不是文案），改一边必须改另一边；
  `src/shortcuts.ts` 的 `EDITOR_KEYS` 也共用同一批 id
- **顶部两行（2026-12-24 三次调整后的最终形态）**：
  - 第一行 `.app-navbar`（高 36px，`--navbar-h`）：**原生菜单的七个顶层项平铺成文字按钮**（文件 编辑 段落 格式 视图 主题 帮助，`#menu-<name>`）。
    **下拉菜单是自绘的**（`src/menus.ts` 镜像 `menu.rs` 的结构/文案/菜单项 id → `Titlebar.tsx` 的 `MenuList`/`.menu-popup` 渲染；
    卡片式圆角/配色跟随主题变量，支持二级子菜单、勾选 ✓、禁用、快捷键文案；点条目仍走 `App.onMenu(id)`，与原生菜单事件同一入口；
    Esc / 点空白 / 失焦关闭；点菜单外走 document pointerdown 监听（不使用铺满全屏的遮罩，否则会先吃掉其他导航项/标签/正文的第一下点击）；已开一个顶层菜单时点另一个顶层项一次点击直接切换）。`menu.rs` 那份原生菜单仍挂着（加速键 `TranslateAcceleratorW` + `update_menu` 同步；菜单栏 `hide_menu()` 不显示）。
    **2026-12-27 补齐 Typora 1.9.5 高优先级菜单**：段落（提升/降低标题、表格操作子菜单、代码工具、任务列表/任务状态、列表缩进、上下插入段落）、格式（高亮/上标/下标，按语法开关禁用）、编辑（选择/删除子菜单、查找下/上一个、替换下一个、拼写检查开关）、文件（保存全部、移动到、打开文件位置、在侧边栏显示、Pandoc odt/rtf/mediawiki/rst/textile/opml 导入导出）、视图（文档列表/文件树/搜索、状态栏开关、字数统计窗口、全屏、窗口置顶、Ctrl+Tab 切换）；窗口能力增加 `allow-set-fullscreen` / `allow-set-always-on-top`。菜单项三处同步（`menu.rs`/`menus.ts`/`App.onMenu`）。
    **改菜单项时 `menu.rs` 与 `src/menus.ts` 两边一起改**（第三处是 `App.tsx` 的 `onMenu()` switch）。
  - 右侧保留查找 `#tb-search`、源代码 `#tb-source`、窗口控制 `#tb-min/#tb-max/#tb-close`；☰、侧栏开关按钮、右侧 `#toc-fab` 三横线都已删。
  - 第二行 `.app-tabbar`（高 40px，`--tabbar-h`）：**打开的文件的标签栏（始终显示）**，位于正文卡片上方（`left: var(--sidebar-width)` 当侧栏展开，
    侧栏收起时从 0 开始）；左侧同一带（y 36~76）是侧栏的「文件/大纲」tab（`#typora-sidebar` top = `--navbar-h`，`.info-panel-tab-wrapper` 高 = `--tabbar-h`）——两者上下齐平。
  - `--chrome-h: 76px`（两行之和）：`.typora-content` / `#md-searchpanel` 的 top 以及搜索面板打开时的偏移都读它
  - `data-tauri-drag-region` 交给 Tauri 注入的 drag.js 处理拖拽/双击最大化（bare 属性只认直接点中的元素，所以按钮天然不拖）；窗口关闭按钮必须先走 `requestClose`（freshMarkdown + 未保存确认）
- **底色统一**：除正文卡片外，导航栏/标签栏/侧栏/画布全部用 `--canvas-bg`（浅色 `#e7ecf4`；深色 `#0c1118`；主题里 `--side-bar-bg-color`、`--titlebar-bg` 与 `--canvas-bg` 同值；
  只有 `#write` 卡片与它底部的 `.ty-footer` 是 `--card-bg` 白/深色卡片色）
- **无侧栏时画布左右间隙对称**：`.typora-content` 的 `padding-left` 用 `var(--canvas-right-gap)`（与右缝相同；侧栏展开时 `.sidebar-open .typora-content { padding-left: 0 }` 贴侧栏）。探针有左右缝相等断言。
- **悬浮卡片 + 卡片底部状态栏**：`.typora-content` 是 flex 列（`top: --chrome-h; bottom: 0; overflow: hidden; padding: 2px var(--canvas-right-gap) 12px var(--canvas-right-gap)`；
  侧栏展开时 `padding-left: 0` → 卡片贴侧栏；`--canvas-right-gap: 10px` 是 `--canvas-pad-x`(14px) 的一半 → **右侧间隙减半**；底部 12px 画布缝；
  **padding-top 2px → 卡片顶边(78px)与侧栏「搜索当前文件夹」输入框顶边齐平**（76+2））
  - **卡片分两层（2026-12-24 五次调整）**：`#write`（`.typora-content #write`）是外壳 —— 圆角 + `overflow: hidden` + 不滚动；
    里面 **`.write-scroll` 才是滚动容器**（`flex:1; min-height:0; overflow-y:auto; margin-top: var(--card-radius); margin-right: 4px`（滚动条与卡片右边框留 4px 缝），`padding: 32px max(32px, calc((100% - 900px) / 2)) 64px`）。
    `margin-top` 让滚动条轨道起点下移到圆角直边段内 → **滚到最上方时滚动条不会从卡片圆角外面探出去**（圆角裁切 + 起点下移双保险）。
    源码模式同构：`.source-editor`（外壳，overflow hidden）> `.source-scroll`（滚动，cm-editor 在内）。
    打字机插件 scroller 是 `closest('.write-scroll')`；探针断言 `#write` overflow hidden + `.write-scroll` overflowY auto + marginTop ≥ radius；
    卡片铺满画布、行宽靠 `.write-scroll` 的左右内边距把正文夹在 ~900px；`max-width: none` 压过主题预览 iframe 的 860px
  - **查找/替换面板（2026-12-25 重做）**：`#md-searchpanel` 改为**右上悬浮卡片**（`top: --chrome-h + 10px`、`right: 20px`、宽 `min(560px, ...)`、卡片底色/圆角/阴影，同参考界面风格），
    不再把 `.typora-content` 往下推（删了 `.on-search-panel-open .typora-content{top:...}` 那两条偏移）；查找/替换两行（行高 30、gap 6、标签列 auto）、
    选项按钮（Aa/全字/.*）和跳转/关闭按钮（↑/↓/✕）各自成组 `.search-panel-options/.search-panel-nav`（带左侧分隔线）；
    顶部搜索图标 `#tb-search` 支持再点一次关闭（`searchOpen` 传给 `Titlebar`，开时为 `.tb-btn.on` + `aria-pressed`，点击走 `onMenu('close-find')`；
    `close-find` 是内部按钮动作不是原生菜单 id）。探针断言面板位置/圆角/不推正文/按钮都在面板内且不重叠/再点关闭。
  - `.ty-footer` 不再是 fixed：在 `.typora-content` flex 列里紧跟 `#write` 下方（`flex: 0 0 var(--statusbar-h)`、`position: relative`），同卡片底色/左右边框/下圆角/阴影、无上边框 → 和卡片是同一张悬浮白卡片的底部一条；
    左 = 侧栏开关 + 文件目录，右 = N 词 / LF-CRLF / 字符集 / ⚙ 齿轮（偏好设置）；**已去掉「已保存/未保存」和「约 N 分钟读完」**；弹出菜单在 `.ty-footer` 内绝对定位（相对 footer）
- **启动恢复标签的“未修改却被判脏”修复（2026-12-25）**：恢复会话时读入的原始磁盘文本（可能含 setext 标题等 Milkdown 序列化会规范化的写法）
  在切到非当前标签时不能直接当已序列化基线 —— `StashEntry.needsNormalize` 标记恢复条目，`switchTabRaw` 首次切入时设 `expectBaselineRef = stash.content`，
  `handleEditorReady` 在「内容仍是加载原文 / 仅被挂载期规范化 onChange 改成同一份序列化结果」时把基线换成序列化文本（有真实用户输入则保留脏）；
  否则恢复后切标签再关窗会误弹「是否保存对文件的修改？」。探针新增回归断言（恢复含 setext 的标签后切过去关窗不弹确认）。
- **分栏预览模式（视图 → 分栏预览模式，2026-12-25）**：快捷键 **Ctrl+Shift+M**（原生菜单加速键 `CmdOrCtrl+Shift+M`、前端 keydown、快捷键面板、自绘菜单提示、探针全同步）；`Mode = 'wysiwyg' | 'source' | 'split'`（`src/App.tsx`）。
  split 时 `.split-view` 并排渲染左侧 `SourceEditor`（真编辑，`sourceRef`）+ 右侧只读 `MarkdownEditor`
  （`readOnly` + `previewSource={content}`：内部用 `parserCtx` 把 content 解析后 `replaceWith` 换文档，
  不挂编辑辅助插件、不触发 onChange/序列化、`editorViewOptionsCtx.editable` 从一开始就是 false）。
  `freshMarkdown`/搜索/光标/大纲/编辑命令在 split 下都走 `sourceRef`（判断用 `mode !== 'wysiwyg'`）；
  进入 wysiwyg/split 时 `editorKey++` 重挂 Milkdown；状态栏在 split 下是独立圆角条（`.mode-split .ty-footer`）；
  菜单项 id `toggle-split` 三处同步（`menu.rs`/`menus.ts`/`App onMenu`），`MenuSync` 多一个 `split_mode`/`splitMode` 勾选位。
  注意：**源码/分栏编辑限制已解除**（2026-12-29）：`canEdit` 恒为 true，`SourceEditor.exec` 实现 Markdown 格式/段落/警告框/脚注/Front Matter/代码块/公式块/表格/链接引用/TOC/图片尺寸与 HTML 互转等命令；仅 WYSIWYG 专属命令（表格行列操作/代码工具/数学复制刷新/图像上传复制移动/链接操作/拼写立即检查）在菜单里按 `wysiwyg` 标志在源码/分栏下禁用。
- **侧栏大纲排版（2026-12-25）**：与文件树同档字号 —— `.outline-item` 13px / 行高 22px / `padding: 3px 8px` / 圆角 7px / 条目间距 1px；
  `.outline-level-1/2` 用正文色 + 500 加粗，更深层级辅助色；层级缩进 12px（`Outline.tsx` 加 `outline-level-N` 类，原 14px 字号 14.5px + 缩进 14px 偏大）；折叠箭头 20px/图标 13px。探针有断言。
- **查找/替换面板嵌在卡片顶部（2026-12-25 再改）**：`SearchPanel` 从 App 顶层移进 `.typora-content` 作为 flex 首项（卡片 Header 条，不再是右上 absolute 悬浮层）：
  `#md-searchpanel` 相对定位、宽 100%、白卡底色 + 上圆角 + 底部细分隔线，占满正文卡片宽度；搜索开着时 `#write` / `.source-editor` 去上圆角与上边框拼成同一张卡片，
  正文自然下移不重叠（`.on-search-panel-open:not(.mode-split)` 控制；分栏模式下搜索条是独立圆角条 + margin-bottom 8px）。查找/替换两行布局满宽拉伸，输入框 flex 占余宽；
  ≤760px 隐藏左侧「查找/替换」标签列、按钮收紧。顶部搜索图标再点一次关闭（按钮高亮 `.tb-btn.on`）。探针断言已改为「与卡片同宽同底色、上圆角拼卡、正文下移、关闭恢复圆角」。
- **文件栏视图切换（2026-12-25）**：文件 tab 顶部 `.file-library-topbar`（sticky）里搜索框右侧 `#file-view-toggle` 在**文件树 ↔ 文档列表**间切换（`settings.files.view: 'tree' | 'list'`，默认 tree，持久化）。
  文档列表 `#file-library-list` / `.file-list-doc`：App 在 view=list 时调新 Rust 命令 `list_documents(root)`（复用 `list_markdown_files` 遍历，返回 `{path, excerpt, mtime}`；摘要 `markdown_excerpt` 只读前 2KB、去 front matter/标记/链接语法、截 ~110 字）递归列出全部 Markdown，**只显示文件、不显示文件夹/目录分组或目录名**，按相对路径自然排序。
  样式照用户参考图 `D:\tmp\PixPin_2026-12-25_16-52-35.png`：**宽卡片条目**（标题=去扩展名文件名 13.5px 粗体、摘要最多两行 12px、日期 11px 中文「12月25日」/英文 `Dec 25`），选中项左侧 3px 蓝色竖条 + 浅蓝渐变底（`.file-list-doc.active::before` / `linear-gradient`）；点击 `openInTab`；重命名/移动/删除后 `docsReload` 刷新列表。
  `#file-library-search-input` 从直接 sticky 改为包在 `.file-library-topbar` 内（顶边仍与正文卡片齐平）。
  `QuickOpen` 路径模糊匹配改用相对 root 的路径（原来用绝对路径，父目录名字符会让一堆文件误命中）。
- 侧栏：默认宽 248px（原 270），「文件/大纲」tab 两个**等分侧栏宽度**（`flex: 1 1 0`，随拖宽伸缩，太窄省略号）、选中白底胶囊；
  文件树选中行是蓝色胶囊（`--active-file-bg-color/--active-file-text-color`）、搜索框带放大镜图标
- **偏好设置（2026-12-24 复刻 Inkora 0.3.1 除「外观」外的全部功能）**：当前分类名 `#pref-cat-title` 放在右侧 `.pref-head`（高 52、`padding: 0 50px 0 28px`、**左对齐靠右侧内容区左边框**），与弹窗右上角关闭按钮同一行（同一高度行，名字在行左端）；滚动区在 header 下面；切分类即时更新，英文跟随 i18n。

  - 结构：左分类导航 `通用 / 编辑器 / 图像 / Markdown / 导出 / 文件 / 安全` + 底部「快捷键」入口（弹窗 `.panel-modal-prefs` 860×min(560px,86vh)，只右侧 `.pref-content` 滚动）。
    数据在 `src/settings.ts`（`inkmark.settings.v1`，结构镜像 Inkora 的 settings.json：general/editor/image/markdown/export/files），
    首次运行从旧版分散键（`inkmark.spellcheck` / `inkmark.codeIndent` / `inkmark.syntax.*` 等）迁移。组件用 `useSettings()` 订阅，非 React 模块用 `getSettings()`。
  - **已接线（真生效）**：
    通用：**语言（system 跟随系统 / zh 简体中文 / en English）**：`src/i18n.ts` 中文文案作 key + EN 字典；`useI18n()` 订阅 settings 让 React 组件即时重渲染；非 React 模块用 `t()` 现读；`<html lang>` 同步；切换时调 Rust `set_menu_language(lang)` 重建原生菜单（menu.rs 全量中英标签），自绘菜单/偏好/状态栏/弹窗/斜杠/表情提示同步切换；Rust 常见错误由 `localizeError` 映射；
    启动时(restore/new/folder)+启动文件夹+选择；自动保存+延迟(0.5–60s，替代旧 autosaveMs)；切换标签页时保存(saveOnSwitch，switchTabRaw 里 saveIfDirtyRef)；
    恢复未保存的草稿(快照读写总开关，关掉会清快照)；记录最近打开的文件和文件夹；恢复默认；
    **保留版本历史**（keepHistory + historyLimit）：保存前把上一版内容经 Rust `save_history_version` 存到 `app_config_dir/history/<路径哈希>/<时间戳>.md`，
    按 limit 只留最近 N 版；`list_history_versions` / `read_history_version` + `HistoryPanel`（偏好设置 → 通用 → 查看历史版本…）可列出并恢复，恢复后内容算未保存。
    编辑器：自动补全括号和引号（源码模式 closeBrackets + 代码块）；用 Markdown 符号包裹选中文字（WYSIWYG `*`→emphasis、`` ` ``→inlineCode、`~`→**strike_through**（Milkdown 实际 mark 名，不是 strikethrough）、`=`→mark、`$`→math_inline）；
    智能引号/智能破折号（MarkdownEditor 的 inputAssistPlugin handleTextInput，跳过代码块/行内代码）；键入时检查拼写；打字机模式下光标保持居中（typewriter 插件开关）；
    **语法标记**（syntaxHints）：`assistPlugins.ts` 的 `syntaxHintsPlugin` 只加 Decoration.widget，光标在粗体/斜体/删除线/行内代码/高亮/上下标/链接/标题时显示淡色 `**` `*` `~~` `` ` `` `==` `~` `^` `[]()` `# `（不进入文档/导出）；
    **格式条**（bubbleMenu）：选中非空文字时在选区上方显示 B/I/S/`</>`/== 按钮，直接 toggle PM mark（点击不丢选区）；
    **斜杠菜单**（slashMenu）：空段落/空白后输入 `/` 弹出 正文/标题1-3/无序/有序/引用/代码块/表格/分割线，过滤后回车/点击走 `runExec` 同一套菜单命令；
    **表情自动补全**（emojiAutocomplete）：WYSIWYG 自绘候选框 + 源码模式 CodeMirror `autocompletion` source，输入 `:smile` 候选中回车插入 😄（源码模式 exact match 排最前）；
    **复制时以 Markdown 源码作为纯文本**（copyAsMarkdown）：WYSIWYG copy 事件用临时 ProseMirror doc 走 serializer 得到 Markdown 写 `text/plain`，HTML 仍保留给富文本粘贴。
    代码块：显示行号 / 长行自动换行（代码块+源码模式）/ 默认语言+沿用上次语言（applyCodeLang）/ 缩进宽度 2/3/4；新文件的换行符（newDoc 用 settings.editor.lineEnding）；
    保存时在文末添加空行（saveToPath 写盘时补尾换行）；段落首行缩进（根节点类 `inkmark-indent-first-line`，CSS text-indent:2em）。
    图像：插入图片时（none 保持原位 / copyCurrent 文档目录 / copyAssets / copyNamedAssets `${文档名}.assets` / custom `${filename}` 支持）→ Rust `copy_image`/`save_image` 新增 `subdir` 参数；
    优先使用相对路径（沿用旧行为：在文档目录内直接引用不复制）；相对路径以 ./ 开头 / 空格转义为 %20（imageFormatSrc；`paths.ts` 的 resolveImagePath 会 decode %20）；
    **上传命令 / PicGo 预设**：`upload` 选项调用 Rust `upload_image(command, src|data/name)`（shell 执行用户配置命令并把图片路径追加为最后一个参数，stdout 提取第一个 http(s) URL，粘贴图片先写临时文件后清理），PicGo-Core/PicList 按钮填入 `picgo upload` / `piclist upload` 并切到上传。
    Markdown：内联公式/下标/上标/高亮/图表（旧 5 个开关迁到 settings.markdown）；表情短代码 `:smile:`→😄（`emojiShortcodes.ts` 提取自 Inkora 的 1903 条 gemoji 映射，`transformEmoji`；
    **syntaxRemark 的 remarkSyntax 现在跑完整 syntaxTransformer —— 之前只 normalizeImageTitles，emoji 不生效）；公式块自动编号（CSS counter，根节点类 `inkmark-math-numbering`）；
    **自动把网址转换为链接**（autoLink）：开启时 GFM autolink + `transformAutoLink`（清理中文标点尾巴）+ 输入空格时给 URL 加 link mark；关闭时从 micromark `text`、fromMarkdown transforms、toMarkdown unsafe 规则里移除 autolink 部分，裸网址保持原文且不被转义；
    **严格模式 / 保留单换行符**：任一关闭单换行时根节点加 `inkmark-collapse-soft-break`（CSS 对段落/标题/列表/引用/表格 white-space:normal，把单换行折成空格；源码仍保留原换行；strict 优先于 preserveLineBreaks）。
    写入文件的 Markdown 风格：标题样式 atx/setext + 无序列表符号 -/*/+（toMarkdownExtensions 里塞 `bullet` / `setext`）；
    **注意**：mdast-util-to-markdown 校验 `bullet` 与 `bulletOther` 必须不同，不能两个都传同一个字符（会抛 “Expected bullet and bulletOther to be different”，当时搞得打开文件全失败）。
    导出：导出使用的主题（themeCss(exportThemeId)）；导出完成后 reveal/open/none（afterExportAction，HTML/图片/PDF/Pandoc 导出后都调）；在 HTML 中内嵌本地图片开关；
    保留大纲侧边栏 + 初始状态（`exportOutline.ts` 用原生 `<details>/<summary>` 生成，无脚本；twoLevels/expanded/collapsed）；图片分辨率 1×/2×/3×（html2canvas-pro scale）；
    Pandoc 路径 + 状态徽章（Rust `pandoc_status`、import/export_pandoc 的 `pandoc` 参数）；PDF 纸张/方向/页边距（`export_pdf` 的 `PdfOptions` → Windows 用 `ICoreWebView2Environment6::CreatePrintSettings` 设 PageWidth/Height/Margin/Orientation）；
    每个一级标题另起一页（根节点类 `inkmark-pdf-pagebreak-h1` + @media print h1 break-before）。
    文件：默认扩展名（新建文件保存过滤器首选项 defaultSaveFilters）；文件侧边栏 显示(仅 Markdown/全部/Glob) + Glob 表达式 + 显示隐藏文件 + 文件夹优先 + 排序方式(自然/名称/修改/创建) + 升序降序
    → Rust `read_dir_tree(path, opts: Option<TreeOptions>)`（glob 匹配 + 元数据时间排序）；设置改了重读文件树。
  - **偏好设置版式（2026-12-24 用户反馈）**：右侧行控件 `justify-content:flex-end` 贴右对齐；`.pref-content` / `.pref-nav` 滚动条复用 6px 无箭头规则，`.pref-content` 用上下 `margin: var(--card-radius)` + 右 `4px` 让开卡片圆角（滚动条顶部不再溢出）。
  - **三平台原生导出 PDF（无对话框）**：`pdf_export_native` 桌面三平台为 true，偏好设置页眉/页脚输入框全平台可用（`PdfOptions{header,footer,title,pageSize,landscape,marginMm}`，支持 `${title}/${pageNo}/${totalPages}/${date}/${url}`）。
    - Windows：`print_to_pdf` 无页眉页脚用 `ICoreWebView2_7::PrintToPdf`；有页眉页脚走 WebView2 CDP `CallDevToolsProtocolMethod("Page.printToPDF")`（`pdf_header_footer_template` 把占位符转 header/footerTemplate 的 class），CDP 失败回退原生 PrintToPdf 默认页眉页脚；导出前把 `document.title` 暂设为文件名让 `${title}` 正确、导出后还原。
    - Linux：WebKitGTK `PrintOperation` + GTK「Print to File」虚拟打印机（`output-uri` + `pdf`，`gtk::PaperSize::new_custom`、margin 用 PageSetup Mm，不弹 GTK 对话框）。
    - macOS：`WKWebView.printOperationWithPrintInfo` + `NSPrintInfo` 的 `NSPrintSaveJob` / `NSPrintJobSavingURL`（`showsPrintPanel/ProgressPanel=false`，`runOperation` 直接保存）。
    - Linux/macOS 页眉页脚：WebKit 没有 Chromium header/footerTemplate，统一用 `printpdf`(text_layout) 生成 N 页 overlay（系统字体找 CJK 字体，`${pageNo}` 展开），再用 `lopdf` 把每页做成 Form XObject 叠到 WebKit 输出的每页上（`merge_pdf_overlay`，`title` 由前端传入）。
  - 原「外观（主题网格）」分类按用户要求（除外观）移除；主题切换仍在「主题」菜单。
- **弹窗（2026-12-24）**：菜单「帮助」只有 快捷键 / 关于… / 检查更新…（**「许可与出处」已取消**）；
  关于面板 `.about-panel` 居中布局（图标 84px、名称、标语、**一行元信息 `.about-meta-row`：平台（当前系统：Rust `system_info` 命令 → `std::env::consts::OS/ARCH`，显示如 `Windows · x64`；拿不到退回 UA 判断）+ 版本胶囊 `.about-version`（`版本 0.3.0`，恢复之前胶囊样式）**，
  底部 `© 2026 inkmark`；**已去掉 许可/框架/编辑器 行和「界面与主题为自写…」说明行**），弹窗用 `.panel-modal.panel-modal-about`（宽 440px）；
  「已是最新版本」右下角 `update-toast` 3 秒自动消失（`useEffect` 里 `setTimeout(setUpdateStatus('idle'), 3000)`，仍可点击立即关闭）
- **启动性能（2026-12-24）**：
  - 入口只留外壳：`MarkdownEditor` / `SourceEditor` 用 `React.lazy` 拆异步 chunk（Suspense fallback 是**空白** `#write.write-loading` 卡片，不放骨架条/闪动）；
    `export.ts`、katex/mermaid/flowchart.js 按需 `import()`。首屏初始 JS 2.6MB → 0.36MB
  - **窗口隐藏启动**（`tauri.conf.json` `"visible": false` + `"backgroundColor": "#e7ecf4"`）：App 挂载后的 `useEffect` 调 `getCurrentWindow().show()` 再 `setFocus()`
    （capabilities 里要 `core:window:allow-show` / `allow-set-focus`）；`index.html` 末尾内联了 1.5s 兜底 `plugin:window|show`。
    这样 Windows 上 WebView2 初始化的那 ~1s 不会再露出一个空白窗口 —— 窗口一出现就是已画好的界面（`index.html` 还有极简占位：底色 + 空白卡片，内联脚本按 localStorage 切深色）
  - 为什么还觉得慢：WebView2 冷启动初始化（msedgewebview2 进程/环境创建）在窗口显示之前完成，是 Tauri/WebView2 的固有成本；Rust 侧 setup（建菜单）不是瓶颈
- 侧栏：默认宽 248px（原 270），「文件/大纲」tab 两个**等分侧栏宽度**（`flex: 1 1 0`，随拖宽伸缩，太窄省略号）、选中白底胶囊；
  文件树选中行是蓝色胶囊（`--active-file-bg-color/--active-file-text-color`）、搜索框带放大镜图标
- **启动性能（2026-12-24 一并处理「窗口开得快但界面明显要加载」）**：
  - `index.html` 内联了启动骨架（画布底色 + 顶部两行占位 + 白色圆角卡片 + 3 条骨架条；内联脚本按 localStorage 切深色），WebView 一有像素就不白屏；
    Tauri 窗口 `backgroundColor: "#e7ecf4"`（WebView 首帧前也是底色）
  - `src/App.tsx`：`MarkdownEditor` / `SourceEditor` 用 `React.lazy` 拆成异步 chunk（`Suspense` fallback 是 `#write.write-loading` 卡片骨架）；`export.ts` 改在 `doExport` 里动态 `import`
  - `src/editor/syntaxExtensions.ts`：katex / mermaid / flowchart.js 改成按需 `import()`（`loadKatex/loadMermaid/loadFlowchartLib`，js-sequence 本来就是动态的）
  - 结果：首屏初始 JS 2.6MB → **0.36MB**（index 334KB + CSS 46KB + runtime）；FCP 248ms → 112ms（本机）
- 主题新增变量：`--canvas-bg / --card-bg / --card-border / --card-shadow / --titlebar-bg / --titlebar-border / --chrome-fg / --chrome-hover-bg /
  --chrome-active-bg / --chrome-active-fg / --tab-active-bg / --tab-active-fg / --tab-hover-bg / --sidebar-input-bg`
  （`theme-github.css` 与 `theme-night.css` 都要定义；用户主题没定义的会退回 App.css/chrome.css 里的 fallback）
- 已删除：`src/Tabbar.tsx`（并入 `src/Titlebar.tsx`）、`#top-titlebar`/`#w-traffic-lights` 旧样式（2026-10-09 那批）、
  `Megamenu.tsx`、`Menubar.tsx`
- `src/typora/` 目录**已经不存在了**（三步拆除见第 2 节）：排版/主题/外壳全是自写的
  `src/styles/*.css`。现在对照 Typora 只有两个**仓库外的只读参照物**：本机 `/mnt/d/Typora/resources/`
  （文案 `locales/zh-Hans.lproj/*.json` + 度量）和实测截图。**文档里凡是写「用 `src/typora/` 的原版 CSS」的都是旧话**
- 改 UI 后记得跑 `npm run probe`（先用 `npm run dev` 起 1420）。探针里对旧设计（单标签不显示标签条、字符集是最右项等）的断言已随新设计更新；
  截图验证可用 Playwright 的 `openApp`（`scripts/ui-probe/harness.cjs`）再 `page.screenshot`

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
5. **导出图片**走 html2canvas-pro 渲染 DOM，复杂 CSS 可能与屏幕有细微差别；用 html2canvas-pro（不是旧 html2canvas：后者解析不了 `color-mix()` 产生的 `color(srgb …)` 计算值，含删除线/引用/表格的文档会直接报错）；**导出 PDF 三平台都是原生的**
   （Windows WebView2 `PrintToPdf`/CDP `Page.printToPDF`，Linux WebKitGTK `PrintOperation`→GTK Print to File，
   macOS `WKWebView.printOperationWithPrintInfo`+`NSPrintSaveJob`；后两者页眉页脚用 printpdf+lopdf overlay），
   不弹系统打印对话框（见 6.5.14）。菜单里「打印」那一项才走 `window.print()`。
6. **这台机器上 Vite 的 file watcher 不生效**：改完 CSS/TS 要重启 `npm run dev` 再验，否则你会被旧代码骗。
7. **验证 UI 的办法**：`npm run probe`——在无头 Chromium 里加载 Vite 页面、给 Tauri IPC 打桩，
   可以截图、量 computed style、注入 `inkmark://menu` 事件验菜单。代码在 `scripts/ui-probe/`，
   四个必踩的坑（桩要按事件名分发、要返回形状正确的值、要实现 unregisterListener、改完要重启 Vite）写在那个目录的 README 里。
8. **`src/typora/` 目录已经不存在，别再照旧文档去找它**（见第 5 节末条）。现在 `src/styles/*.css` 全部自写，
   而且**里面没有任何 `url()` / `@import`**（2026-10-11 grep 核实），所以过去那条「缺一个资源 `vite build` 就因 `@import` 解析失败挂掉」
   的坑已经不存在了。唯一带外部资源的是 KaTeX 自己的字体（来自 `node_modules/katex`），它在导出 HTML 里不跟着走（6.5.6）。
9. **`getRecentFiles()` 返回值当边界数据校验**（已做）：形状不对会让整个菜单渲染崩掉。
10. **mermaid 的 SVG 不能只按 `image/svg+xml` 解析**：标签里有 `<br>` 时 mermaid 走 htmlLabels，
    输出的是 **HTML 写法**（`<br>` 不闭合），严格 XML 解析报 `Opening and ending tag mismatch: br`，
    于是**所有带换行的流程图都退化成源码**（跟图多大无关，`A["上<br/>下"] --> B` 就能触发）。
    正解在 `syntaxExtensions.ts` 的 `parseDiagramSvg`：XML 失败就按 `text/html` 再解析一次取 `<svg>`，
    并摘掉 `<script>` 再入文档。**另一个连带教训**：那条解析失败的路径当时直接 `return`，没撤 4 秒看门狗，
    结果用户看到的永远是「图表渲染超时」，真因被盖掉——**任何提前 return 的分支都要撤自己的定时器**。
11. **路径一律走 `src/paths.ts`，别手写比较或拼接**（2026-10-12 立的规矩，起因见 6.5.1）：
    比较用 `samePath(a,b)`、判后代用 `isSameOrInside(child,parent)`、接一段名字用 `joinPath(dir,name)`。
    `basename`/`dirname` 两种分隔符都认，但**后端返回的是原生分隔符**（Windows 是 `\`），
    所以 `a === b`、`a + '/' + name`、`startsWith(x + '/')` 这三种写法在 Windows 上一定会错（本地测不出来）。
12. **这台机器上 playwright 没了**（`~/.npm/_npx` 和 `~/.cache/ms-playwright` 都被重置，`npm run probe` 跑不起来）。
    临时验 UI 的零依赖办法：`google-chrome --headless=new --remote-debugging-port=9333 --user-data-dir=/tmp/... --proxy-server=direct://`
    + Node 自带 WebSocket 说 CDP（`Target.createTarget` → `Target.attachToTarget{flatten:true}` → `Runtime.evaluate`）。
    **别用 `--dump-dom` 验异步渲染**：它在 load 事件就返回，setTimeout 里的东西全丢；
    也别用 `--virtual-time-budget`：虚拟时间会让 `setTimeout` 提前触发，异步竞态的结论是假的（我就被它骗过一次）。
    另外 `flow-app-test.html` 那种测试页要放在项目根目录（Vite 才认），把 `harness.cjs` 的 `stubScript()` 注进 `<head>`，
    并且**轮询 `window.__evtId` 非空再发 `__menu()`**——桩的 `listen` 注册是 async 的，早发会丢事件。

13. **Tauri 同步 command 跑在主线程上**（改命令时必看）：磁盘 IO / 网络 / 子进程类命令必须标 `#[tauri::command(async)]`（函数保持同步签名也照样单测，macro 会丢线程池）。否则会卡主线程：启动 2 秒后的静默 `check_update`（同步 ureq）曾经堵住主线程，导致此时点「打开文件」调起系统选择器明显卡顿；`export_pandoc`/`import_pandoc`/搜索/目录遍历同理。`update_menu` 这类菜单操作保留同步（需要在主线程语义下操作原生菜单）。
14. **侧栏收起后正文没铺满**：根节点 class 一直带 `pin-outline`（Typora 的 sticky 类），而 App.css 里曾写 `.pin-outline .typora-content { left: var(--sidebar-width) }` —— 它不判断侧栏是否显示，收起后正文右侧留 270px 空白（`.tab-strip` 同样）。左侧偏移必须由 `.sidebar-open` 控制（`chrome.css` 已有 `.sidebar-open .typora-content`，App.css 别再用 `.pin-outline` 覆盖它）；探针有「侧栏收起 left=0 / 展开=侧栏宽」两条断言。
15. **侧栏底部 footer 已移除（2026-12-23）**：`.sidebar-footer` / `#sidebar-new-file-btn`（新建 +）与底部菜单都不再渲染，侧栏内容直接铺到底；打开文件夹入口在文件栏空态 `打开文件夹…` 与原生菜单「文件 → 打开文件夹」；状态栏 `.ty-footer` 展开时仍 `left: var(--sidebar-width)`。
16. **侧栏开关图标要对标 Typora #outline-btn**：展开时显示左箭头 `<`（别 rotate 180 变成向右）；收起时显示空心圆，悬停才变实心；按钮最小宽 30px 居中。
17. **侧栏 tab 必须真的可见可点**：`.info-panel-tab-wrapper` 高 54px（对齐 Typora native-window 的 `.sidebar-content{top:54px}`），`.info-panel-tab` margin-top 12px；之前 wrapper 只有 12px 高、子项高度被压成 0 又被 `.sidebar-content` 盖住，导致「文件/大纲」看不见也点不到。探针用 elementFromPoint + 真实 click 守着。侧栏只有文件/大纲 tab，原「查找」tab 已并入文件栏。
    **文件树 `folder` 是树根，不是当前文档目录**：打开树内文件只展开并加载祖先目录（`revealInTree`），不能把 `folder` 改成文件父目录，否则顶层过滤只剩当前目录。

19. **无边框窗口（`decorations: false`）+ 自绘菜单的两件配套**（2026-12-24）：
    ① setup 里 `app.set_menu(menu)` 后要 `win.hide_menu()` —— 否则 Windows 可能在客户区画原生菜单栏盖住自绘顶部导航；
    ② 导航栏的下拉菜单已改为前端自绘（`src/menus.ts` 镜像 `menu.rs`，点条目 → `App.onMenu(id)`）；原生菜单仍挂着是为了**键盘加速键**
    （`TranslateAcceleratorW` 读 `manager.menu.menus` 的 HACCEL，不看菜单栏是否可见）和 `update_menu` 同步，所以 `menu.rs` 与 `src/menus.ts` 要同步改。
    Tauri 的 `drag.js` 仍是默认注入的（`data-tauri-drag-region`），别自己在 mousedown 里重复 `startDragging`。
20. **探针的 `#write` 宽度/卡片断言依赖 `.typora-content` 这个祖先**：主题里的 `#write` 规则是给主题预览 iframe 用的（860px/30px），
    应用里的卡片样式写在 App.css 的 `.typora-content #write`（特异性更高）；改宽度时别把两处搞混。

21. **首屏要快：重库一律动态 import，别再往 App/入口静态 import 编辑器或图表库**（2026-12-24）：`MarkdownEditor`/`SourceEditor` 是 `lazy`，
    `export.ts`、katex/mermaid/flowchart 是动态 `import()`；入口只应留 React + 外壳 UI + 小工具。往入口静态引一个 mermaid/katex 就会让首屏回到 2MB+。
    `index.html` 内有启动骨架（`.boot`），React `createRoot(...).render` 会整块替换它；`main.tsx` 负责移除 `html.boot-dark`。
    卡片的 `#write` 在 Suspense fallback 和真实编辑器里是同一个 id（`.typora-content #write` 卡片样式对两者都生效）。

## 6.5 已知 bug（未修，下次动手从这里挑）

> 2026-10-10 全库通读时逐个定位的，都带出处。分三档：**会错数据 / 会错功能 / 不影响使用**。
> **2026-10-11 复核过全部行号**（此后 lib.rs 因加了 `check_update`/`watch_file` 等命令，行号比旧记录偏了 40~90 行；改代码时以当前文件为准）。

**A. 会丢数据或写坏文件（优先）**
1. ~~**侧栏拖拽移动 / 重命名的路径判断只认 `/`**~~ **已修（2026-10-12）**，而且**比记录的严重得多**：
   根因不在那几处 `startsWith`，在 `src/paths.ts` 的 `dirname()` —— 它把返回值统一成 `/` 风格，
   而 Rust 的 `read_dir_tree` 用 `to_string_lossy()` 返回**原生** `\`。于是 Windows 上
   `dirname(树里的项) === 目录本身` 永远为假，连带：
   **① 侧栏文件树顶层直接是空的**（`childrenOf` 一条都匹配不上，比"守卫失效"严重）、
   ② `loadTree` 去掉旧一层的过滤失效 → 节点重复累加、
   ③ 拖拽的「不能拖进自己/后代」守卫形同没有、
   ④ 重命名/移动后 `pathRef` 是 `/` 风格而树里还是 `\` 风格 → 同一个文件能开成两个标签。
   修法按 MarkText 的路子（#5689 比较侧、#5691 源头侧）：`dirname` 改成**保持输入自己的分隔符风格**，
   新增 `sep / samePath / isSameOrInside / joinPath`，所有比较走 `samePath`、所有拼一段名字走 `joinPath`；
   `lib.rs` 的 `get_recent_files` 也不再兜底成硬编码 `/nonexistent`（拿不到配置目录就返回空列表）。
   **回归锁在 `test/path-separators.test.ts`（按事故命名，含 ①② 三个现场）**——POSIX 路径的行为逐条与旧实现等价。
2. ~~**`write_file` 的临时文件名是固定的 `{path}.inkmark-tmp`**~~ **已修（2026-10-12）**：
   临时文件名现在带进程号 + 序号（并发保存不互相踩），rename 失败会短暂重试（Windows 目标短暂被锁不再立刻失败），出错时清理临时文件。
3. ~~**读进去是 GB18030、写出来永远是 UTF-8，BOM 也会被吃掉**~~ **已修（2026-10-12）**：
   `read_file` 记住每个路径的编码（UTF-8 / 带 BOM / GB18030），`write_file` 按同一编码写回（BOM 保留）；
   如果 GB18030 表达不了新加的字符才退回 UTF-8。缓存只在当前进程有效，重启后重新读盘确定。

**B. 功能不对/不一致**
4. ~~**`mermaidPlugin` 的增量重扫只补 `mermaid` 块**~~ **已修（2026-10-12）**：
   增量分支现在同时处理 mermaid / flow / sequence，清理范围多带一位以覆盖挂在块尾的 widget。
5. ~~**查找面板开着时，WYSIWYG 每键全量重扫全文**~~ **已修（2026-10-12）**：
   `searchPlugin` 改成 state field，文档变化时只重扫被改到的文本块、其余匹配跟着 mapping 平移；
   selection 事务不重算；`current` 越界会被夹到有效范围。App 侧去抖后的 content 变化仍会调一次 setSearch 刷新计数（每 250ms 至多一次，不是每键）。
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
7. ~~**源码模式的 `exec()` 只认 `undo`/`redo`/`select-all`**~~ **已修（2026-12-29）**：`SourceEditor.exec` 已实现 Markdown 格式/段落/警告框/脚注/Front Matter/代码块/公式块/表格插入/链接引用/TOC/图片尺寸与 HTML 互转/选择删除/缩进等（见第 76、80 条）；WYSIWYG 专属命令在菜单里按 `wysiwyg` 标志禁用。
8. ~~**所见即所得的「替换」插的是纯文本**~~ **已修（2026-12-29）**：`insertMarkdownReplacement` 把替换串按 Markdown 解析成行内内容（纯文本仍走 `insertText` 以保留原位置 marks）。
9. ~~**侧栏全局搜索结果点击：所见即所得只选中第一个匹配**~~ **已修（2026-12-29）**：Rust `SearchHit.occurrence`（按渲染可见文本计数）+ `MarkdownEditor.findNth` 精确选中对应匹配（见第 76、80 条）。
10. ~~**模式切换的光标映射是近似的**~~ **已修（2026-12-29）**：哨兵法精确映射（WYSIWYG→源码临时插哨兵序列化取下标；源码→WYSIWYG 把哨兵插入解析取 PM 位置，失败回退词查找；见第 78 条）。

**C. 工程性问题（不影响功能，但会骗人）**
11. ~~**`read_dir_tree_shows_dirs_first_and_filters_unsupported` 少了 `#[test]`**~~ **已修（2026-10-12）**：
    补上 `#[test]` 后它在跑（现在共 23 个 Rust 单测），目录树排序/过滤真正被验证了。
12. ~~**`remarkSyntax` 的 GFM 单波浪线补丁依赖 micromark 扩展的内部形状**~~ **已改（2026-12-26，high 修复）**：
    GFM 基础语法改在 `syntaxRemark.ts` 的 `registerSyntaxExtensions` 里用 `micromark-extension-gfm-*` / `mdast-util-gfm-*`
    显式注册（删除线直接 `gfmStrikethrough({ singleTilde: false })`；`autoLink` 关闭时根本不注册 autolink 的
    tokenizer/transform/unsafe），不再依赖 remark-gfm 的内部槽位或函数名匹配做后处理。
    **`MarkdownEditor.tsx` 必须从 `gfm` preset 里过滤掉 `remarkGFMPlugin`，调用方也不要再单独 `.use(remarkGFM)`。**
    **已有单测兜底**（`npm test`：`~2~` 必须是 text、`~~x~~` 必须仍是 delete、autoLink 覆盖 http(s)/www/email）。
    **同一轮实测到的两件事**（别再当 bug 修）：
    - 字面 `~` 保存时**仍会**转义成 `\~`：`~` 在 mdast-util-to-markdown 的**内置默认 unsafe 表**里，
      `options.unsafe` 只能增不能减默认项，所以去不掉。语义无损（重新解析回来还是 `~`），单测按现状锁定。
    - 只启用「上标」时 `^x^` 曾会被误判成 subscript（靠 `m[1] != null` 猜类型），
      App 里会因 subscript schema 未注册而**整篇解析失败**；已改命名捕获组，单测锁住。
13. ~~**搜索/索引的截断是静默的**~~ **已修（2026-10-12）**：
    两个命令都返回 `truncated` 标志，侧栏搜索/快速打开会显示「结果不全」；搜索跳过 `node_modules` 并在循环内卡上限；
    目录遍历记录已访问的真实路径，符号链接环不会再卡死。`search_in_folder` 仍用 `read_to_string`，非 UTF-8 文件仍会跳过（未改）。
14. ~~**Linux / macOS 的「导出 PDF」回退系统打印对话框**~~ **已修（2026-12-24）**：
    Linux 用 `webkit2gtk::PrintOperation` + GTK「Print to File」（`gtk` 0.18 `PrintSettings::set` + `output-uri`/`pdf`），
    macOS 用 `WKWebView.printOperationWithPrintInfo` + `NSPrintInfo`（`NSPrintSaveJob`/`NSPrintJobSavingURL`，不弹面板）；
    两端自定义页眉页脚用 `printpdf` 生成 overlay、`lopdf` 作为 Form XObject 合并进每页（需系统有可嵌入字体，优先 CJK 字体）。
15. **`PANDOC_MISSING` 是后端和前端的魔法字符串协议**（`lib.rs:203`、`lib.rs:238` 两处产出，前端 `App.tsx` 用 `msg.includes('PANDOC_MISSING')` 判断），
    且所有错误都是中文展示字符串：改文案会把判断一起改坏，没有错误类型。
16. **`App.css` 有两套偏好面板规则**（`.pref-row` 在 `:582` 和 `:878` 各一份），另有 `.mermaid-diagram`（`:53`/`:826`）、
    `.copy-button`（`:368`/`:383`，后者是刻意的 opacity 叠加）、`[aria-selected]`（`:461`/`:465`）、
    `.searchpanel-search-option-btn.select`（`:671`/`:675`）四组重复选择器。
    **改样式必须改后面那一份**，改前面那份会被静默覆盖。
17. **菜单 id 要手工对齐**：三处必须同步的是 `src-tauri/src/menu.rs` 的 `mod id` ↔ `src/menus.ts`（自绘菜单结构/文案/禁用态）↔ `src/App.tsx` 的 `onMenu()`；带快捷键的项还要进 `src/shortcuts.ts` 的 `EDITOR_KEYS`，`src/panels.tsx` 里 `ShortcutsPanel` 的静态快捷键文案是纯展示（最容易被忘）。
18. **探针覆盖要现查、别抄文档里的条数**：`checks.cjs` 现在实测 **304 处 `c.ok()`**（旧记录写 62/70/83/85/107/187/211/214/217/249/257/267/272/287/291/297/298/299/300/303/305 都过期了；
    文档（`docs/REGRESSION.md`、`docs/ROADMAP.md`）里写的条数要与 `grep -c "c.ok(" scripts/ui-probe/checks.cjs` 现查结果一致，改探针后同步更新）。
    **探针没覆盖到的功能**（改这些时只能靠 `npm run tauri dev` 或人工）：缩放、自动保存计时、
    撤销/重做、大纲折叠交互、快捷键面板、PDF 的实际内容（只验了调用没炸）。
19. **官网域名为 `https://inkmark.lhaox.com`**：`src/App.tsx` 的 `UPDATE_URL` 与 `site/public/latest.json` 的 `url` 已指向该域名，
    `site/index.html` 的 `og:image` / `canonical` / `og:url` 也已是该域名的绝对地址；剩余动作只是把 `site/dist/` 部署上去。
    每次出包仍须同步 `site/src/config.ts` 的 `RELEASE` 与各平台 variants 的 `size/md5`，以及 `site/public/latest.json` 的版本
    （2026-12-24 0.1.4 出包后按 `site/public/download/` 核对：x64 5,741,773 字节 / md5 `b2401160ecfeb6bedc6055bc81d875ae`；
    arm64 5,493,428 / `c7d36b1ff3393e41f229501c1a31cadb`；x86 5,516,851 / `9e586a4944097938ad0309865c980c51`；
    mac arm64 6,201,434 / `7822e0e9242344235cd383af2a08202a`；mac x64 6,401,449 / `f605d3d10d133306905aef1874c29f59`；
    AppImage 85,621,240 / `012e240a93d69e45fcfee6e2cc54c181`；deb 6,942,644 / `dc936437ab6dbab73cafec9ede03551e`）。

**B（续）2026-10-12 注释清扫时发现并修掉的**
20. ~~**专注模式（F8）没有压暗效果**~~ **已修（2026-10-12）**：那组 `.on-focus-mode .md-end-block:not(.md-focus)…{color:var(--blur-text-color)}`
    规则原先在 `src/typora/` 的主题 CSS 里，许可拆除第二步（70a5641）删文件时**漏搬**，
    当时仓库里只剩「恢复当前块正文色」的反向规则，而 `--blur-text-color` 在两套主题里都定义了却没人用——这就是漏搬的证据。
    `focusPlugin` 该打的类都打对了、探针也只断言类名，所以自动化检查看不出来。
    **教训：删「来源不明的 CSS」时，凡是变量还在、规则没了，就是漏搬**（`grep` 一下变量有没有人用即可）。
    现在规则在 `App.css` 的「专注模式（F8）」一段（块本身 + 后代都压暗、图片/SVG 用 `opacity:.3`、
    代码块按我们的 `.cm-activeLine` 压暗非当前行），探针加了**两条**断言：压暗必须真的量得出 `--blur-text-color`、关掉必须恢复。
    两点没跟着做的（当时确认过）：
    - 打字机模式**不受影响**——它靠 `typewriterPlugin` 的 JS 滚动居中；原版 `.ty-on-typewriter-mode #write>[cid]{margin-top/bottom:0}`
      只是去首尾块边距，而我们根本不给块挂 `cid` 属性（`grep "'cid'" src/` 为空），所以那两条没搬不算缺失；
    - 不要给整块设 `opacity` 来压暗——那会把伪元素一起弄淡（角标就是这种伪元素），Typora 原版也只动 `color`。
21. ~~**`md-focus` 的标题角标从来没实现**~~ **已补（2026-10-12）**：同一条清扫里查到的——
    `MarkdownEditor.tsx` 的注释写着「标题角标依赖 md-focus，所以这个类一直要打」，但当时全库**没有任何 `.md-focus` 的排版规则**
    （`grep -rn "md-focus" src/ --include=*.css` 只剩专注模式那几条），也就是类一直打、样式从来没有，注释是空头承诺。
    现在规则在 `src/styles/content.css` 的「标题层级角标」一段：`h3~h6.md-focus::before` 在左边距写 `h3`/`h4`/`h5`/`h6`
    （原版 `base-control.css` 的度量：`left:-1.642857143rem`、9px、1px 边框、圆角 3px；h5/h6 的 `top:0`；列表里的标题 `opacity:0`）。
    **h1/h2 故意不标**（字号差一眼认得出，标了是噪声），别"顺手补齐"。
    两处配套才成立、下次改样式别拆掉：① `h1~h6` 必须有 `position:relative`，否则角标去钉 `#write` 的左边距；
    ② 颜色走 `--heading-char-color`，该变量在两套主题里都给了值、`content.css:root` 留了回退（用户自写主题不给色也能看）。
    探针有两条断言守着：光标进 h4 时 `::before` 的 `content` 必须是 `h4`、没在光标下的 h3 必须不出角标。

**C（续）2026-10-12 记下的工程性缺口**
22. ~~**版本号有 5 处、没有任何一致性校验**~~ **已加检查（2026-10-12）**：`package.json`、`src-tauri/tauri.conf.json`、
    `src-tauri/Cargo.toml`、`site/public/latest.json`、`site/src/config.ts` 的 `RELEASE.version`。
    现在 `npm run site:check`（`scripts/site-check.cjs`，零依赖）一次比对：五处版本、真实包的 MD5 与 MiB、
    App/配置是否从 `RELEASE` 读取、下载栏目是否覆盖 Windows/macOS/Linux、页面引用的本站资源在不在。
    部署前另跑 `npm run site:check -- --deploy`，它专门盯三处「部署时才能定、没改就上线一定坏」的：
    `og:image` 绝对地址、`latest.json` 的绝对 url、`src/App.tsx` 的 `UPDATE_URL` 指向真实域名。
    （2026-10-12 核对：五处当时都是 `0.1.1`，没漂 —— 现在不用靠人记了）
23. **仍然没有 CI**：`.github` / `.gitee` 都没有，`tsc`、`npm run build`、`npm test`、`cargo test`、`npm run probe`、
    `site:check` 全靠手动 —— 也就是第 4 节那张命令表其实是「每次要自己想起来」的清单。
   Gitee 有 Go 流水线，或者退一步用本地 pre-push 钩子；关键是**探针那 305 条是防漂移的主力，却不常跑**。
    **2026-10-12 进展**：许可红线那一条已经落成 `npm run license:check` + `npm run hooks:install` 装的 pre-push 钩子
    （见第 2 节规矩 3），这是本项目第一个机器检查；其余各项仍靠手动，同样的钩子还能继续加。
24. **官网的待办清单在 `site/README.md` 末尾**（已修/有意不做的都标着），动官网之前先看它，别重新找。
25. ~~**深色主题下，代码块的头部工具条还是白底**~~ **已修（2026-12-21）**：真正绘制者是 App.css 里
    `#write .milkdown-code-block { background-color: #f8f8f8 }` 和 `#write .milkdown-code-block .cm-editor`
    这两条硬编码浅色底，盖过了主题的 `var(--pre-bg)`；现已改成主题变量并去掉 CodeMirror 的浅色默认高亮
    （新增 `src/editor/highlightStyle.ts`，源码模式也共用，颜色走 `--code-*` 变量）。
26. ~~**编辑器获焦后，正文外面会围一圈黑色 focus ring**~~ **已修（2026-10-12）**：浏览器 UA 样式给
    `.ProseMirror[contenteditable]` 画 `outline: 1px auto` 黑框。**注意这里 `:focus:not(:focus-visible)` 不管用**——
    contenteditable 鼠标点击也匹配 `:focus-visible`（实测确认，旧记录里的建议是错的）；
    正解是直接压编辑器自身：`App.css` 的 `.milkdown .ProseMirror:focus { outline: none }`，
    其他控件的键盘焦点指示（`:focus:not(:focus-visible)` 那条）保持原样；探针有断言守着。
    **顺带一条限制**：全站现在 `grep -c tabindex site/src/App.tsx` = 0，也就是除了链接、按钮和 `<input>` 之外
    没有任何东西进得了 Tab 顺序 —— 功能卡标题（`<h3>`）、安装三步骤这些**本来就不该聚焦**，
    所以这条 focus ring 只在编辑器自己身上；别为了"让 Tab 走完全站"去给装饰性元素加 tabindex。

**2026-10-12 审计后修掉的行为问题（都已验证/测试）**
27. **关窗不再靠过期脏位决定**：删掉 `DirtyState` / `set_dirty` IPC，Rust 收到 CloseRequested 一律
    `prevent_close()` 并通知前端；前端 `requestClose()` 先 `freshMarkdown()` 再决定是否弹确认。
    修的是「序列化去抖窗口内按 Alt+F4 直接关窗丢最后几个字」。
28. **快照在成功保存/干净关闭时立即清除**：修的是「旧快照留到下次启动，恢复时用旧内容盖掉已保存内容」。
29. **源码模式 `SourceEditor` 补了 `key={editorKey}`**：修源码模式切标签仍显示旧文档、保存写错文件。
30. **用户主题重启不再被重置成 github**：`applyTheme(id, persist)` 启动时不写 localStorage；
    用户主题加载完再按存的 id 重应用。探针有断言。
31. **图片重名不再覆盖**：`copy_image`/`save_image` 同名自动加 `-2` 后缀；未保存文档的内存图片也去重。
    「优先相对路径」只在图片位于文档目录内时生效（`../` 开头仍复制进 assets/）。
32. **其它审计修复**：侧栏顶层过滤用 `samePath`；文件夹搜索 250ms 去抖 + 丢弃过期结果；Windows 大小写改名允许；
    PDF 导出在源码模式禁用并提示；导出 HTML 图表渲染失败保留源码；删掉死代码（printDoc/zoomLevel/matchLine/未用 SVG）。
33. **测试**：Rust 33 个单测（含 PDF 页眉页脚模板转换、overlay 合并、占位符/日期、编码写回与非法 GB18030 拒绝、显式字符集与缓存迁移、图片重名/并发、符号链接环、搜索跳过 node_modules/超大文件、更新 JSON 校验、更新流校验/失败清理、快照多标签图片）；npm test 40 条（含 YAML front matter round-trip、headings 跳过 frontmatter、路径 UNC/大小写、NSIS、capabilities scope、图片引用转义/重名改写）；探针 187 条（含 frontmatter 元数据块+保存回写、图表/更新弹窗应用内进度与重启/打开安装包、待落盘图片改名校验、状态栏/字符集/侧栏拖宽/空栏入口）。

**2026-10-12 二次审计修复（pre-push / 探针 / cargo test 覆盖）**
34. **本地图片真正能显示**：Markdown 图片保留相对 src，编辑器里经 `resolveImagePath` + `convertFileSrc` 按当前文档目录转 asset URL；启用 `assetProtocol`（scope `**`）。同时修了 remark 把无 title 图片解析成 `null`、Milkdown imageSchema 只收 string 导致整张图被丢掉的原生 bug（`normalizeImageTitles`）。
35. **多标签状态不丢**：`pendingImages` 随 tab stash 保存；切回 tab 不再把 `expectBaselineRef` 设成 stash 内容（否则 `handleEditorReady` 把当前内容回写成 `savedContent`，未保存标签被误标干净、快照不写）；重命名/移动会同步 `tabs`/`stashRef` 并重挂 watcher；崩溃快照保存所有标签页 + 每个 tab 的 pending 图片（Rust `Snapshot{path,content,tabs,active}` 兼容旧单页）。图片并发写入用 `ASSET_LOCK` + `create_new` 原子占名。
36. **写入/导入可靠性**：重命名/删除迁移/清理编码缓存；UTF-8 BOM 非法尾字节直接报错不静默替换；`write_file` 写后 `sync_all` 再 rename；Pandoc 导入覆盖已打开文件会重载该 tab；搜索跳过 >5MB 文件并标 truncated。
37. **跨平台/交互修正**：Linux/macOS 导出 PDF 不再先选无效路径（`pdf_export_native` 返回平台能力）；更新接口在 Rust 校验形状、前端校验并清 checking 状态；导出的 HTML 尊重图表开关；路径函数保留 UNC 双反斜杠、Windows 相对路径不区分大小写；空文件夹显示「空文件夹」而非永久加载中；搜索结果打开新文件后由新编辑器定位。
38. **官网清理**：官网已无截图/视频，删除了 `site/movie` Remotion 工程、`shots.cjs`/`record-demo.cjs` 与旧媒体素材，性能数据迁到 `site/src/perfData.ts`；`esbuild` 保留为 devDependency（Vite 的 cssMinify=esbuild 需要）。

**2026-12-21 交互补齐**

39. **字数统计面板**：点右下角「N 词」展开，点击空白处或按 Esc 自动收起（判断 `wordCountRef`/`panelRef`，避免点按钮自己先被 document mousedown 关掉）；右下角字数按钮旁新增换行符切换按钮（Unix 换行符 LF / Windows 换行符 CRLF，文案同 Typora Menu.json），不在字数弹窗里；两个按钮间距 10px，悬浮提示用 `data-tip` 自定义向上弹出（不依赖原生 title 的下方气泡）。内部编辑器始终用 LF，读入时 `detectLineEnding` 记住原文件行尾并 `normalizeLineEndings`，保存/另存时 `applyLineEnding` 转换后写盘；切换行尾算脏（`savedLineEnding` 不同），多标签 stash 与崩溃快照都记录 `lineEnding`/`savedLineEnding`。

40. **检查更新**：当前 `site/public/latest.json` 是 `0.3.0`，与桌面端版本一致，所以手动检查只会提示「已是最新版本（0.3.0）」，这是正常结果而非功能失效；真出新版时把清单版本/notes/url/downloads 改高即可弹更新弹窗。`checkUpdate` 现在不再把请求失败或格式错误静默吞成「已是最新」：Rust 报错/形状不对会走 errorbar；请求带时间戳绕过缓存；`showError` 对 Error 取 message 去掉 `Error: ` 前缀。
    弹窗在 `src/UpdateDialog.tsx`（CSS 在 App.css「更新弹窗」段）：显示新/当前版本与分组更新日志（notes 按 `## 标题` 分组、`- ` 条目成列表，无 notes 显示空状态）；宽 `min(520px, 100%)`、高 `min(680px, 100dvh - 48px)`，只有日志区滚动、标题和按钮固定；初始焦点在关闭按钮、Esc 关闭、Tab 循环。
    **应用内更新（2026-12-25；审计后更新）**：按钮为「下次提醒 / 立即更新」；弹窗清单入口必须在 `downloads` 里提供 `https://` url + 32 位 `md5` + 正数 `size`（前端 `isUpdateDownload` 与 Rust `parse_update_info`/`validate_update_download` 双重校验；缺字段/非 HTTPS 直接拒绝）。`download_update` 用 ureq 下到 `app_config_dir/updates/<fileName>` 的唯一 `<pid>.<seq>.part`，下载完成强制校验大小与 MD5 后原子改名（失败清 part），缓存命中也重新校验；按 80ms 节流 emit `inkmark://update-progress`。下载中弹窗禁止关闭/遮罩/Esc，并用 ref 防止并发重复下载；`doCheckUpdate` 在下载中不重置进度。完成后 Windows / Linux AppImage 按钮为「重启更新」（`restart_update` 启动安装包并 `app.exit(0)`：Windows `/S /UPDATE /R`，AppImage 自替换重启）；Linux deb / macOS 显示「打开安装包」，只交系统安装器打开、应用不退出（`canRestart` 由 `update_target()` 得出）。重启前检查所有文档未保存改动，有脏文档则提示先保存。

**2026-12-21 全仓审计修复**

41. **后端安全/校验**：限流改用 Redis Lua 原子 `INCR+EXPIRE`（脚本同时修复旧版无 TTL key）；`TRUST_PROXY=true` 优先 `X-Real-IP`、其次取 `X-Forwarded-For` 最右合法 IP（README Nginx 改为 `$remote_addr` 覆盖）；新增 `TRACK_RATE_LIMIT`（默认 120/窗口）给浏览/下载统计限流，`variant` 改为内置安装包白名单；`pageUrl` 去掉按字节截断，改为按 rune 校验 ≤512（不再 500）；MySQL 连接强制 `time_zone='+00:00'`，统计日切分用 `STATS_TIMEZONE`（默认 Asia/Shanghai）；管理员登录对未知用户也跑一次 bcrypt 防时序枚举；`ADMIN_PASSWORD` 真正变化时 `DeleteAll` 撤销旧 Redis 会话。
42. **桌面保存可靠性**：合并 `doSave`/`saveAs` 为 `saveToPath`，写盘成功后才更新路径/基线；待落盘图片先写并确认成功，失败不算保存成功且保留 pending，实际重名路径通过 `remapPendingImagePaths` 改写；冲突弹窗/保存确认期间暂停自动保存；Pandoc 导入到已打开脏文件直接拒绝覆盖；HTML 导出内嵌本地/待落盘图片 data URL，Pandoc 导出带 `--resource-path` 并把待落盘图片落到导出目录旁。
43. **多标签/文件/快照**：所有标签操作经 `tabQueueRef` 串行化，`stashCurrent` 在 await 前捕获 live 状态；`Ctrl+W` 与菜单一致关当前标签；文件夹重命名/移动通过 `replacePathPrefix` 同步后代标签/stash/当前路径（Rust 编码缓存同步后代 key）；快照改为 3 秒空闲 + 连续编辑最多 8 秒节流写、写前 flush 最新正文；Rust `write_file` 解析符号链接并保留原权限，`write_snapshot_file` 改临时文件+rename，`export_pandoc` 写 stdin 失败也 `wait_with_output` 回收子进程。
44. **输入法与界面细节**：QuickOpen/重命名/查找/链接/全局快捷键检测 `isComposing`（含 `keyCode===229`），输入法确认候选不再误触发动作；大纲 `parseHeadings` 拆到 `src/headings.ts` 并支持 setext 标题、0–3 前导空格与更严格围栏；`MarkdownEditor.getMarkdown` 序列化失败不再降级成旧 `contentRef`，由调用方报错；`samePath`/`isSameOrInside` 在 Windows 风格路径下不区分大小写。
45. **部署与测试**：server README 补齐 `CREATE` 授权提示、`TRACK_RATE_LIMIT`/`STATS_TIMEZONE`、Nginx `/admin/` 反代与覆盖 XFF；Docker 镜像改为非 root；新增 Redis 限流/会话测试、MySQL 集成测试（环境变量门控）、`pageUrl` 多字节与 IP 伪造测试，以及 Node 的 outline/IME/图片路径单测；探针新增另存为失败路径不变、脏导入拒绝覆盖、待落盘图片失败不写盘与 HTML 图片内嵌断言（111 条）。

**2026-12-22 管理后台界面优化**
46. **保留黑白柔和风格的后台整改**：登录页垂直居中，桌面左侧导航补统一 SVG 图标，页头/卡片圆角与阴影收敛；统计与反馈加载改骨架屏，下载折线的颜色图例与平台分布合并去重；移动端统计卡保持双列、图表用紧凑 viewBox 防文字缩没、反馈筛选五等分单行、退出收起为图标；反馈状态保存期间所有操作禁用。已实测 320/390/768/1024/1920px、浅/深色、键盘 Tab 和完整登录/筛选/改状态/退出流程，无溢出或浏览器错误。

**2026-12-22 概览页主视觉重做（finesse · product）**
47. **概览页改「上二下一」平铺布局**：后台整体换成独立色板（在 `.admin-frame` 作用域内改写官网变量，不动官网；最初为纸墨色，后续改为果摊撞色见第 48 条）；去掉原来最大的「应用总下载量」主视觉大卡；上排左 2/3 为应用下载量曲线图（按系统分色，图例在卡片头部），右 1/3 为官网浏览量曲线图；下排平铺三张指标卡：今日下载量、今日浏览量、待处理反馈（点进去直接跳到反馈页并筛成「待处理」，为此多取一次 `status=new&limit=1`）。曲线用单调三次样条（极值处切线归零、控制点限制在段内纵向区间以防冲过基线），不画数据圆点；纵轴取 2 段整数步长（最大值向上取到偶数刻度）避免刻度线在半格、标签却四舍五入成整数；viewBox 宽度用 ResizeObserver 跟随卡片实际像素宽，1/3 宽图表文字不被缩小；动效全用 CSS（进场、曲线描绘、数字滚动），都配了 `prefers-reduced-motion` 终态。**注意两条**：① 今日是未结束的当天，所以不做「较昨日涨跌」这类会误导的对比；② finesse 检测器对 `admin.css` 报的 `dual-sticky-top0` 是误报（桌面侧栏与移动顶栏是同一选择器的互斥断点，实测各宽度都只有一个 sticky）。`.finesse/log.json` 已加进 `.gitignore`，CSS 首行留了 finesse 戳。
48. **界面改为「果摊撞色」鲜艳风格（finesse · 重设计配色）**：奶油底 `#f7efe2` + 顶部淡黄/薄荷径向氛围渐变；三张指标卡固定语义色：今日下载量=芒果黄 `#ffc233`、今日浏览量=薄荷绿 `#7fe3c4`、待处理反馈=珊瑚粉 `#ff9db5`，全部配深色字（对比度 8.5–10.3），暗色主题下同样保留亮色卡；两张图表卡分别铺浅黄 `#fff2d1` / 浅绿 `#e5f7f0`，暗色主题下换为深黄褐/深墨绿；图表系列色：Windows 钴蓝、macOS 覆盆子、Linux 橙、浏览量为祖母绿；导航选中、版本胶囊、登录按钮、筛选与状态选中均用亮黄 `#ffb703` + 深字；反馈卡徽章按类型（bug/suggestion/other）与状态（new/triaged/resolved/closed）分色。布局、数据接口与交互不变；已验 320–1920px、浅/深色、骨架与反馈页，对比度均过关。
49. **配色回收为「果摊淡彩」（finesse quieter）**：保留果摊色相但降低彩度与面积——三张指标卡由整块高饱和改为浅芒果黄 `#ffe6ad` / 浅薄荷绿 `#d6f2e8` / 浅珊瑚粉 `#ffe0e7` 深字（暗色主题改为深色淡彩卡 `#3b2f16`/`#16332b`/`#3a1e27` 配浅字）；图表卡底色收成近白暖/近白绿 `#fff8ea` / `#f1faf6`（暗色 `#262217` / `#172620`）；导航选中、版本胶囊、筛选/状态选中从满色亮黄改为浅黄底深字（暗色 `#4a3a17` + `#ffe6ad`）；曲线略细（2.2px）且色值降饱和（Windows `#2563eb`、macOS `#c2255c`、Linux `#d9480f`、浏览 `#0f8b7d`）；登录按钮保留柔和芒果黄 `#f0b429` 并减弱阴影；页面氛围渐隐、骨架上色跟着淡彩；布局、数据、交互与圆点/整数刻度等均未变。
50. **0.1.3 发布**：七平台安装包已出并接入官网（Windows x64/ARM64/x86、macOS arm64/x64、Linux AppImage/deb），MD5/大小见第 19 条，`site/public/download/` 只保留当前版。macOS workflow 改用 `macos-15-intel`（`macos-15` 现指向 arm64 runner，容量紧张时排队 15 分钟会被取消；x64 runner 交叉编译两个 target）。**macOS 大小写坑**：`src/outline.ts` 与 `src/Outline.tsx` 只差大小写，Linux 区分大小写能过，macOS 大小写不敏感文件系统直接 TS 编译报 TS1149，已把解析器改名 `src/headings.ts`；以后新增文件名别只靠大小写区分。
51. **Windows 安装包支持原地升级（2026-12-22）**：Tauri 默认 NSIS 模板在检测到旧版本时会弹出卸载/重装页面（默认选项是卸载旧版）。现用自定义模板 `src-tauri/nsis/installer.nsi`（`bundle.windows.nsis.template` 指向它）：`PageReinstall` 在 `$R0 = 1` 且非 WiX 时直接 `Abort` 跳过页面，安装段直接覆盖旧版并更新注册表/卸载器，不调用旧卸载器；同版本维护页与降级逻辑保留，WiX 迁移仍走卸载。**升级 Tauri CLI 时要同步这个模板**（基于 Tauri CLI 2.12.1），`test/nsis-upgrade.test.ts` 锁住该行为。
52. **更新弹窗改版（2026-12-23）**：从原来一行 `p` 放 notes 改成 `src/UpdateDialog.tsx` 结构化弹窗：日志按 `##` 分组、`- ` 列表渲染，notes 区域独立滚动，标题/按钮固定；宽度 `min(520px, 100%)`、最大高度 `min(680px, 100dvh - 48px)`（小视口 `@media (max-width: 520px)` 收紧内边距），按钮在 2026-12-25 改为次操作「下次提醒」+ 主操作「立即更新」（下载中变为禁用态，完成后变「重启更新」或「打开安装包」）；下载中关闭按钮/遮罩/Esc 均不响应，非下载中可 Esc/遮罩关闭；初始焦点在关闭按钮、Tab 焦点循环。`App.css` 里 `.modal button:first-child` 会误伤弹窗内按钮，弹窗按钮样式必须用 `.modal.update-dialog ...` 的更高优先级（注意 `.update-dialog` 与 `.modal` 是同一元素，不能写成 `.modal .update-dialog`）。探针新增窄窗口与分组日志断言。
53. **状态栏当前文件路径（2026-12-23）**：`Statusbar.tsx` 左下角紧挨侧栏开关显示「目录 + 文件名」（`#footer-folder-location`，无路径的未保存文档隐藏；目录与文件名分 span，目录过长省略、文件名保留，`direction:ltr` 防路径被 RTL 反转）；点击或 Enter/Space 调 `openPath(dir)` 在系统文件管理器打开目录（**ACL：`opener:default` 不含 open_path，capabilities 必须写成带 scope 的对象权限 `{"identifier":"opener:allow-open-path","allow":[{"path":"**"}]}`，只加字符串权限会报 `Not allowed to open path`；`tauri.conf.json` 插件配置 `requireLiteralLeadingDot:false` 才能匹配 `.` 开头路径段**；`test/capabilities.test.ts` 锁住）；悬停 `data-tip` 显示完整目录；源码模式 = 目录 + 退出按钮 + 右侧统计，窄屏随侧栏宽度限制宽度（极端窄时只留文件夹图标）。容器与左侧栏按钮贴着正文左边界（状态栏 left = 侧栏宽）。
54. **状态栏右下角顺序与字符集切换（2026-12-23）**：float right 先出现的在右，DOM 顺序是「字符集 → 换行符 → 字数」，视觉从左到右为 `N 词`、`LF/CRLF`、`UTF-8/UTF-8 BOM/GB18030`。字符集按钮最右，点击或 Enter 展开 `#footer-encoding-info` 菜单（当前项打勾，点空白/Esc 收起；展开时隐藏按钮 tooltip 防遮挡菜单）。切换字符集只改当前 tab 的 `encoding`，保存时算脏并随 `writeFile(path, content, encoding)` 显式传给 Rust（返回 `{mtime, encoding}` 实际结果，GB18030 回退时同步实际值）；`read_file` 返回识别到的 `encoding`。`encoding/savedEncoding` 已进 stash、崩溃快照、dirty 判定与快照恢复；Rust `write_file` 可带 encoding（缺省沿用缓存），23 个单测；探针新增 5 条断言（顺序/菜单/切换保存/键盘）。
55. **侧栏拖宽卡顿与文件树横向滚动（2026-12-23）**：`Sidebar` 拖拽不再每个 mousemove setState 重渲染整个 App，而是 rAF 节流直接写 `document.documentElement` 的 `--sidebar-width`（侧栏/正文/状态栏/tab 条共用），松手才 `onResizeWidth` 提交并持久化；拖拽中 `html.sidebar-resizing` 关掉宽度过渡并统一 `col-resize` 光标，`App` 用 `useLayoutEffect` 初始/持久化变量。文件树去掉 `allow-file-tree-scroll`，`.sidebar-content {overflow-x:hidden}`；`.file-node-content` 改 flex + min-width:0，`.file-node-title` 省略号，长文件名悬停 `title` 看全名；探针断言拖拽中 CSS 变量/正文/状态栏同步且 transition 0s，以及长文件名不产生横向滚动。
56. **侧栏空态与文件树字号（2026-12-23）**：不再显示「没有打开的文件夹 / 没有文件 / 空文件夹 / 大纲内容为空 / 先打开一个文件夹 / 输入关键字 / 没有匹配的文件」这些空提示；文件栏未打开文件夹时改为显示 `.sidebar-open-folder` 按钮（文件夹图标 + 「打开文件夹…」，点它走 `onOpenFolder`）；加载中与搜索截断提示保留。文件树条目字号从 15px 降到 14px（`.file-node-content`），搜索输入与 footer 不变。
57. **YAML front matter 渲染（2026-12-23）**：引入 `micromark-extension-frontmatter` + `mdast-util-frontmatter`（MIT）在 `syntaxRemark.ts` 无条件注册（frontmatter() unshift 进 micromarkExtensions，`frontmatterFromMarkdown()`/`frontmatterToMarkdown()` 要**调用**工厂再入数组）；Milkdown schema `meta_block`（`parseMarkdown` 匹配 mdast `yaml`，`toMarkdown` 写回 `yaml`，node view 渲染 `<pre class="md-meta-block">`，选中去掉 ProseMirror 蓝框）；CSS 在 content.css。`headings.ts` 跳过开头 frontmatter 防 tags 行被当 setext 标题。源码模式可编辑，所见即所得只读（点选不破坏保存）。`format@0.2.2` 用旧 `licenses: [{type:'MIT'}]` 字段，`scripts/license-check.cjs` 已兼容读取。
58. **查找并入文件栏（2026-12-23）**：`SidebarTab` 去掉 `search`，侧栏只剩「文件/大纲」；文件夹搜索框 `#file-library-search-input` 只放在文件 tab 且 `folder != null` 时显示（位于文件树上方 sticky），输入关键字时结果 `#file-library-search-result` 替换树显示（空结果不显示占位，截断提示保留）。原 `#file-library-search` 查找 tab 已删除。
59. **滚动条收窄+去箭头（2026-12-23；2026-12-24 扩到偏好设置）**：`.sidebar-content` / `.write-scroll` / `.source-scroll` / `.outline-content` / `.pref-content` / `.pref-nav` 的 `::-webkit-scrollbar` 宽高 6px；偏好设置 `.pref-content` 同 `.write-scroll` 用 `margin: var(--card-radius) 4px` 让开卡片上下圆角与右侧留 4px 缝（顶部不溢出圆角），padding 同步改成 `6px 24px 12px 28px` 保持文本位置不变，`::-webkit-scrollbar-button { display:none; width:0; height:0 }` 去掉上下箭头，thumb 走 `--control-text-color` 38%（悬停 62%）圆角，track 透明。

60. **0.1.4 发布（2026-12-24）**：版本号 0.1.4 同步五处（package/lock、Cargo.toml/lock、tauri.conf、latest.json、site config）；七平台安装包已出并更新 `site/public/download/`（旧 0.1.3 包已清）：Windows x64 5,741,773 字节 / `b2401160ecfeb6bedc6055bc81d875ae`、arm64 5,493,428 / `c7d36b1ff3393e41f229501c1a31cadb`、x86 5,516,851 / `9e586a4944097938ad0309865c980c51`；macOS arm64 6,201,434 / `7822e0e9242344235cd383af2a08202a`、x64 6,401,449 / `f605d3d10d133306905aef1874c29f59`（Actions run 51395245237）；Linux AppImage 85,621,240 / `012e240a93d69e45fcfee6e2cc54c181`、deb 6,942,644 / `dc936437ab6dbab73cafec9ede03551e`。`site:build` 与 `site:check -- --deploy` 全通过；本版含更新弹窗、状态栏路径/字符集、侧栏拖宽与查找内嵌、YAML front matter、无 footer/+、细滚动条、opener ACL 与 NSIS 原地升级。

61. **应用内更新（2026-12-25）**：更新弹窗内的进度下载与重启链路见第 40 条；新增依赖 `md-5 = "0.11"`（MIT/Apache-2.0）；`download_update`/`update_target`/`restart_update` 均标 `#[tauri::command(async)]`；`scripts/site-check.cjs` 新增 `downloads` 七平台清单与本地包 MD5/大小一致性校验；探针新增进度条推进、下载中禁止关闭、完成后按钮变「重启更新」/「打开安装包」及点击传路径断言（187 条）。

## 7. 已知未做（别当 bug）

- 内联 HTML 按源码文本显示（不渲染为 DOM，原 `security.allowInlineHtml` 假开关已于 2026-12-30 移除）；`security` 面板只剩 `confirmExternalLinks`（打开外部链接前确认）。**开发者工具功能已按用户要求整体移除（2027-01-01）**：菜单项 `devtools` / Shift+F12 / 右侧 Eruda 面板 `DevToolsPanel.tsx` / `allowDevTools` 设置与 `allow_dev_tools` 菜单同步字段全部删除，`eruda` 依赖已卸载。
- 拼写仅用浏览器原生拼写检查（不读自定义词典；原「学习/忘记当前词、自定义词典」假入口已于 2026-12-30 移除）；`spellCheckGrammar` 只是所见即所得下的英文重复词提示（源码模式无），`autoCorrectSpelling` 只设 DOM `autocorrect` 属性（Chromium/WebKitGTK 不生效）。
- 专注/打字机之外的更多视图项、
Windows 原生菜单的观感确认（我这边看不到）。
- 普通顶层段落/标题的完整 DOM 虚拟化未做（仅重内容块懒渲染 + >120k 字符 `content-visibility`）。
- 主题菜单已含内置+用户主题（`src-tauri/src/menu.rs` 启动时扫主题目录；运行中新增/修改的 .css 由 App 每 2 秒比对用户主题目录自动热加载）。
**GFM 单波浪线删除线被无条件关掉了**（Typora 的删除线只有 ~~x~~；GFM 默认连 ~x~ 也算，
会把文档里的 ~2~ 保存成 ~~2~~）——在 syntaxRemark.ts 的 registerSyntaxExtensions 里用
`gfmStrikethrough({ singleTilde: false })` 显式注册；MarkdownEditor 已过滤掉 remark-gfm 预设插件。
代码块的行号/缩进开关改了会重挂编辑器（光标回到开头），同 Typora 的「重启后生效」。

62. **审计修复（2026-12-25）**：①外部改动监听不再 1.5s 忽略所有事件：延迟 200ms 后按 `mtimeRef` 比对，紧跟自己保存的外部写入会弹冲突/跟进；②`read_file` 对含 NUL 或 `GB18030.decode` 出错的文件直接报错，不再缓存 GB18030 后写坏；③pending 图片用 `pendingImageName` 归一 `./`/`%20`，重名落盘后 `remapPendingImagePaths` 同时改写转义引用；`saveToPath` 在路径改写时 `setEditorKey` 重挂编辑器同步实际路径；④更新清单强制 HTTPS + 32 位 MD5 + 正数大小，下载核心抽 `write_and_verify_update` 并用 Rust 单测覆盖校验失败清理；⑤下载期间弹窗禁止关闭并用 ref 防重复下载，Rust part 文件名带 pid+序号；⑥deb/macOS 不再伪装重启：按钮显示「打开安装包」，`restart_update` 打开安装包且不退出应用；⑦admin 反馈列表 effect 仅在 `section==='feedback'` 运行并把 `section` 加入依赖；⑧删除未使用的 `themePreviewDoc`、`subSupTransformer`。

63. **Lens 清理（2026-12-25）**：devDependency 加 `@types/node`（MIT）并新增 `test/tsconfig.json` 让测试文件进 TS 项目；lens 工作区 error/warn 清零（原 23 个测试类型警告 + 18 个 ast-grep 警告）。`keyCode` 统一走 `isImeComposing`；`settings.ts` 用 `structuredClone`；被报的相对导入补 `.ts`；`menus.ts` switch 加 default；`syntaxRemark.ts` 去掉嵌套三元/条件空展开；`vite*.ts` 删除已多余的 `@ts-expect-error`。

64. **0.2.0 发布（2026-12-25）**：版本号 0.2.0 同步五处（package/lock、Cargo.toml/lock、tauri.conf、latest.json、site config）；七平台安装包已出并更新 `site/public/download/`（旧 0.1.4 包已清）：Windows x64 5,853,656 / `9666c6fd352c326255bfaccb00056949`、arm64 5,595,896 / `cd94fa12aa80abc1aa7b03fc6cee9d68`、x86 5,627,470 / `33e2ff2c99b9a0f7dfc2763985389fa3`；macOS arm64 7,101,823 / `0c684c7e5d3256fcd1557cae6696c462`、x64 7,420,064 / `7c2915314fd2cc4308a5292e6dda957c`（Actions run 51649350559）；Linux AppImage 86,632,952 / `f81dd1e7d460c019a104a0a88da25fae`、deb 8,065,054 / `3b15c0d53579cfd8f6d0c6d4b25677ce`。本版含参考界面重做、偏好设置完整补齐（语言切换/版本历史/语法提示/格式条/斜杠/表情/复制源码/自动链接/严格模式/图片上传）、应用内更新与三平台原生 PDF 页眉页脚、审计修复与 lens error/warning 清零；`site:build` 与 `site:check -- --deploy` 全通过。

65. **0.2.1 发布（2026-12-25）**：版本号 0.2.1 同步五处；七平台安装包已出并更新 `site/public/download/`（旧 0.2.0 包已清）：Windows x64 5,862,687 / `1ceaedcdfc4526c50e36ce9db9f0a457`、arm64 5,603,251 / `a5195330cbeba0ac126724d2b8d2bbd9`、x86 5,635,197 / `b27af376e6f4ca510a5ac553c5965001`；macOS arm64 7,112,403 / `4c7252f233f7d3bd0184d5cf6fba574c`、x64 7,430,280 / `d9e6d72f1413d3024fe88af9e272b161`（Actions run 51780752265）；Linux AppImage 86,657,528 / `3cd9c97073cb7e580583bc6785ec096f`、deb 8,076,448 / `945801ad0c812504b615e921da58452a`。本版含分栏预览（Ctrl+Shift+M）、文件栏文档列表切换、查找/替换栏嵌入卡片顶部、偏好分类标题、大纲紧凑排版、二级菜单悬停修复与启动恢复误判脏修复；官网更新日志与 latest notes 改为通俗说明；`site:build` 与 `site:check -- --deploy` 全通过。

66. **文档列表点击后格式条残留修复（2026-12-25）**：选中文字出现 `.inkmark-bubble-menu` 后点击侧栏文档列表（尤其是当前项）时，格式条因失焦不触发 ProseMirror update 而一直留在页面上。`bubbleMenuPlugin` 现在监听编辑器 blur、外部 `pointerdown`（捕获阶段）并设置全局 `bubbleSuppressed`；点击外部/失焦/销毁编辑器立即隐藏并跨新挂载的编辑器生效，只有用户再次在编辑器内 pointerdown/keydown 才恢复，避免换文档后凭程序性选区弹出；探针新增 3 条回归断言（选中出现 / 点击列表收起 / 无 pageerror，现共 219 处 `c.ok()`）。
67. **系统「打开方式」打开 .md 加载修复（2026-12-26）**：Windows/Linux 首次启动解析 argv（跳过可执行名与 `-` 开关，支持绝对/相对路径，仅接受存在的 md/markdown/txt）存入 `LaunchFiles`；已运行实例由 `tauri-plugin-single-instance = "2"`（必须第一个插件注册）回调解析新 argv 并入队 + emit `inkmark://open-file` + `unminimize/show/set_focus`；macOS 另走 `RunEvent::Opened` 的 file URL。前端 `takeLaunchFiles` 在 `listen` 注册后取初始队列，等 bootDone 且非崩溃恢复/恢复中才经 `openInTab` 打开（事件与队列去重）。Rust 单测 35，探针 217。
68. **导航栏菜单无缝切换（2026-12-27）**：旧实现渲染 `.menu-popup-overlay`（fixed inset:0 z-index 60）盖住整个窗口，点另一个顶层导航项时第一下被遮罩吃掉（先关菜单），第二下才打开目标。改为 `openNav` 时在 document 捕获阶段监听 `pointerdown`：点在 `.menu-popup` 或 `.menu-nav-item` 外才 `closeMenu`，点菜单外不再拦截其后的 click（标签/正文/右侧按钮一次点击生效）；顶层菜单项点击仍交 `toggleNav` 处理（同一项关闭、另一项无缝切换）。探针新增回归断言（`checks.cjs` 共 219 处 `c.ok()`）。
69. **按 Typora 1.9.5 菜单补齐高优先级功能（2026-12-27）**：编辑器命令新增标题升降/表格行列插入删除移动复制删表/代码块复制删除/任务列表与状态/上下插入段落/高亮上下标/选择词句块与删除词句；控制器新增另存全部（逐个标签通过队列保存并切回原标签）、移动到/打开文件位置/在侧边栏显示、Pandoc 六种额外导入导出、文档列表/文件树独立切换、搜索聚焦、状态栏开关、字数弹窗、全屏、窗口置顶、Ctrl+Tab 切标签、拼写检查开关；自绘菜单与原生菜单镜像同步，`MenuSync` 增 `highlight/superscript/subscript/has_path`；窗口能力加 `allow-set-fullscreen` / `allow-set-always-on-top`。
70. **Typora 菜单二轮补齐（2026-12-27）**：文件增加「选择编码重新打开」（`read_file_with_encoding` 强制解码 UTF-8/UTF-8 BOM/GB18030 并写编码缓存；脏文档拒绝重开）与「属性…」面板（文件名/位置/字数/字符数/行数/换行符/字符集）；编辑增加复制为纯文本、复制为 HTML 代码、粘贴为纯文本（MarkdownEditor/SourceEditor 新增 `insertText`）；帮助增加快速上手与 Markdown 参考面板；探针补齐对应回归。
71. **Typora 菜单三轮补齐（2026-12-27；评审修复后）**：格式增加下划线（`transformUnderline` 深度计数支持嵌套 `<u>`、首尾空格拆到 mark 外并用 `&#x20;` 保证两次 round-trip 相等；`underlineSchema` 移到 `structureSchemas.ts`，Milkdown 层单测锁定）、注释（HTML 注释 inline atom）、内联公式（插入真实 `math_inline` 节点后直接打开行内编辑框，双击也可编辑，`data-value` 同步）；文件导出子菜单增加使用上一次设置导出（Ctrl+Shift+E，源码/分栏模式禁用）/导出并覆盖上一次导出（先 `plugin-dialog ask` 确认要覆盖的路径；没有导出记录时原生+自绘菜单都禁用）/打开导出设置分类（弹窗带 `panel-modal-prefs` 并 `key={dialog}` 重挂；`inkmark.lastExport.v1` 读取逐字段校验，`hasLastExport` 经 `MenuSync` 同步）；段落增加链接引用（真实 `link_reference` mark + 可编辑 `link_definition` 定义块 `[refN]: url`，点击引用跳到定义；`fromMarkdown` 先把 CommonMark `definition` 转 `link_definition`，避免被 `remarkInlineLinks` 吞掉）、脚注（`footnote_reference` + `footnote_definition`，插入后选中「脚注内容」占位，直接打字替换）、内容目录（真实 `toc` 块 NodeView 实时标题列表，`[TOC]` 原样往返、不再转义成 `\[TOC]`）、警告框（部分选中只把选中文字搬进引用块，未选中文字保留在原段落；光标落在正文段尾）子菜单；视图加开发者工具（`open_devtools` 优先当前获焦窗口；macOS/Linux 真正开关、Windows 仅打开；`devtools` feature 默认开启进发布包，偏好设置 → 安全 可关闭）；帮助加官网/更新日志/反馈外链。`menu.rs` 的 `apply_sync` 递归禁用段落/格式子菜单全部子项（macOS NSMenu / GTK 不随父项禁用）。Rust 36 / npm test 52（含 `test/milkdown-syntax.test.ts` 7 条 Milkdown 层往返）/ 探针 274 c.ok()。**未做**：4 套内置主题（用户明确不需要）；下划线/注释/内联公式在源码模式仍禁用（`canEdit` 门控），警告框仍为普通引用渲染（`[!KIND]` 文本）。
72. **Typora 菜单四轮收尾（2026-12-27）**：编辑菜单增加复制为 Markdown（`getSelectionMarkdown`）、复制内容并简化格式、数学工具（刷新所有公式通过 `inkmark:refresh-math` 事件让 KaTeX node view 重渲；复制公式 TeX）、智能标点/换行符/空格与换行子菜单（智能引号/破折号、LF/CRLF、首行缩进、保留单换行符切换）；文件菜单增加删除当前文件（`plugin-dialog ask` 确认 + 侧栏删除同一路径）与清除最近文件（`clear_recent_files`）；帮助菜单增加安装与使用 Pandoc/自定义主题/使用图片/数据恢复与版本控制面板。未新增探针断言，现有 `npm test 52` / `cargo test 36` / 探针 274 c.ok（273 通过）/ `tsc` / `npm run build` 全部通过。
73. **Typora 菜单五轮收尾（2026-12-27）**：警告框块引用通过装饰器加 `.md-alert/.md-alert-{kind}` 彩色样式并隐藏 `[!KIND]` 标记；脚注引用/定义 NodeView（`footnoteReferenceView`/`footnoteDefinitionView`，悬浮预览定义、点击跳转并高亮）；拼写检查子菜单（立即检查文稿、键入时检查、拼写和语法、自动纠正、语言 auto/en-US/zh-CN）与简单重复词语法提示；空格与换行加「显示 `<br/>`」硬换行标记；智能标点支持输入/渲染两种模式与「解析 Markdown 时允许并转化 Unicode 标点」（`preprocessUnicodePunctuation` 作用于加载与分栏预览）；数学工具加「复制为 MathML」；图像子菜单补齐插入本地图片/上传本地图片/全局图像设置/复制或移动图片到文件夹/设置图片根目录/打开图片位置/删除图片/删除图片文件/重新加载所有图片（`image.rootPath` 设置供相对图片解析）；编辑加剪切/复制/粘贴/拷贝图片/复制到 MS Word（富文本 HTML+纯文本）与表情符号面板，段落补公式块/YAML Front Matter/删除块/代码自动缩进，文件加新建窗口（`new_window`，window-N 与 capability `window-*`）/最近使用的目录（原生+自绘）/清除最近目录，格式补链接操作；视图状态栏/全屏/置顶勾选态同步到原生 `MenuSync`。Rust 36 / `npm test` 53 / 探针 276 处 `c.ok()` 全部通过。**未做**：内置主题（用户明确不需要）。
74. **导航菜单溢出修复 + Markdown 参考扩展（2026-12-27）**：`.menu-popup` 限制 `max-height: calc(100vh - var(--navbar-h) - 8px)` 并纵向滚动；子菜单改为 `SubmenuPanel` portal 到 `body`（`position: fixed`、按视口边界夹住 left/top、按 6px 滚动条与 `max-height` 滚动），主菜单滚动时跟随触发项重算位置，键盘←→/Home/End 与点外关闭兼容 portal；`src/MarkdownReference.tsx` 用双语 8 类速查表替换帮助里原来 6 行简单列表（标题/行内样式/列表/链接图片/代码公式/引用警告框目录脚注/表格/元数据快捷键），弹窗宽 900px 且 2 列响应式。主/子菜单滚动条隐藏（`scrollbar-width:none` / `::-webkit-scrollbar display:none`），窗口缩小时仍可用滚轮滚动；`new_window` 同步 1200×800。菜单溢出时显示上下箭头（点击/长按滚动，仿 Typora；滚动时收起已展开的二级菜单），不显示滚动条；探针补长菜单/子菜单边界、箭头滚动收起二级菜单与参考表断言，`checks.cjs` 281 处 `c.ok()`。

75. **评审修复轮（2026-12-29）**：`new_window` 改 `#[tauri::command(async)]`（Windows 同步 build 会死锁）并 `hide_menu()`；`on_menu_event`/`CloseRequested` 用 `emit_to` 只发焦点/被关窗口（多窗口不再串扰），`watch_file`/快照按窗口 label 隔离；`preprocessUnicodePunctuation` 跳过围栏/缩进/行内代码并把含撇号标题改用双引号；删除当前文件清理标签/stash/watcher；图片根目录下 `/` 开头路径拼 root；`math_block` 与 inlineMath 解耦、`hardbreak` 节点名修正；front matter 双击可编辑、警告框标记键盘/输入保护、脚注预览多段落换行/翻转/跟随滚动/高亮重触发；装饰器插件（警告框/<br/>/智能标点/语法）改 state field 增量；NodeSelection 删除图片/块、代码缩进保光标；`copy-simple`/`cut`/多行纯文本粘贴、`Ctrl+Shift+C`、全屏/置顶状态同步、最近目录校验；菜单镜像对齐（new-window/delete-block/禁用条件）与原生 CheckMenuItem 勾选同步；Titlebar 长按滚动停止/键盘分区/滚轮收子菜单；警告框 CSS 特异性、智能标点字号、夜间 alert 色；`SourceEditor` 拼写语言按设置解析；`src/MarkdownReference.tsx` 已纳入版本库。

76. **菜单/功能补齐轮（2026-12-29，除帮助/更多主题外的未实现项并解除限制）**：
    - 文件树：`Sidebar` 顶部新增 `#file-new-file` / `#file-new-folder`（按当前文档目录或根目录创建），右键菜单也可新建；Rust 新增 `create_tree_entry`（拒绝路径分隔符/空名/已存在，2026-12-29 评审后补拒 `:` 与多组件名）。`File → 创建副本`（`unique_duplicate_path` + 写入当前缓冲区，保留当前行尾/文末空行设置）、`文件 → 重命名…`（弹窗复用 `renameTreePath`，校验非法名）、`文件 → 恢复 → 重新载入已保存版本 / 历史版本…`。最近文件/目录支持固定 Pin（`inkmark.pinnedFiles.v1` / `inkmark.pinnedFolders.v1`，菜单顶部 `📌` 项；`pin-file`/`pin-folder` 切换；`MenuSync` 带 `has_folder`/`pinned_files`/`pinned_folders`，原生菜单最近子菜单同样前置 📌）。重命名/移动/删除同步固定路径。
    - 新顶级菜单「窗口」（`menu.rs` / `menus.ts` / `MenuKey` 三处）含 最小化 / 缩放 / 前置全部窗口（Rust `focus_all_windows`），自绘导航 8 项，快捷键面板文案同步。（2026-12-30 按用户要求已移除该顶层菜单与 `focus_all_windows` 命令，回到七个顶层菜单；新建窗口仍在文件菜单/Ctrl+Shift+N）
    - 系统文件关联：`tauri.conf.json` 增加 `bundle.fileAssociations`（md/markdown），NSIS 模板安装时写入 `.md/.markdown` 的 `ShellNew\NullFile`（资源管理器「新建」；路径用单反斜杠），卸载清理。
    - 源码/分栏编辑限制解除：`canEdit` 改为始终可编辑；`SourceEditor.exec` 实现 Markdown 格式/段落/警告框/脚注/Front Matter/代码块/公式块/表格插入/链接引用/TOC/图片尺寸与 HTML 互转/选择删除/缩进等命令与 `insertLink`/`insertImage`/`getWordAtCaret`；仅 WYSIWYG 专属命令（表格行列操作/代码工具/数学复制刷新/图像上传复制移动/打开位置/删除/重载/链接操作/拼写立即检查）按 `MenuSync.wysiwyg` 在源码/分栏下禁用。HTML/PDF/图片导出在源码模式下通过 `ensurePreviewForExport()` 临时挂载所见即所得渲染再恢复（10 秒超时、导出互斥、导出前 `flushLazyRenders`）。
    - WYSIWYG 替换串按 Markdown 重新解析（`insertMarkdownReplacement` 取单段落行内内容；纯文本仍 `insertText` 保留 marks）。
    - 侧栏全局搜索精确命中：Rust `SearchHit.occurrence` 按渲染可见文本计数（`markdown_visible_text`），`MarkdownEditor.findNth` 选中对应项（含 occurrence 0）。
    - 拼写扩展：自定义词典（`editor.spellDictionary` 存 localStorage/设置，加载时过滤非字符串元素）、`学习当前词` / `忘记当前词` / `编辑自定义词典…`；语法检查重复词提示原有。（2026-12-30 自定义词典/学习/忘记入口因未接入检查已移除）
    - 导出高级配置：`export.pandocExtraArgs`（状态机解析引号/转义）与 `export.pandocStandalone` 传给 Rust `export_pandoc`；偏好设置导出分类可编辑。
    - 偏好设置新增「安全」分类（`security.confirmExternalLinks` 打开外部链接前确认、`allowDevTools` 控制视图菜单开发者工具禁用并在 Shift+F12 也拦截；原 `allowInlineHtml` 假开关 2026-12-30 移除）；主题目录每 2 秒比对一次用户主题 CSS 自动热加载（新增/修改无需重启）。
   - 测试：Rust 45、npm test 71、探针 304（分类导航/英文菜单列表断言随安全分类、七菜单更新；图片缩放/HTML 图片互转/保存尺寸语法断言；行内粗体精确光标正反映射；专注/打字机在所见即所得、源码与分栏模式的生效断言；PNG 导出、文档列表选项、Linux 快捷键兜底；编辑 → 查找二级菜单；搜索原始命中/可见 occurrence、图片尺寸反引号预处理、Pandoc 参数 Windows 路径解析）。

77. **图片缩放、HTML 图片互转与大文档绘制优化（2026-12-29 续）**：图片节点扩展 `sizedImageSchema`（`src/editor/syntaxExtensions.ts`）增加 `width`/`height`（只接受正整数，非法值归 null），Markdown 使用 Typora 尺寸语法 `![alt](src =300x200)` / `=300` / `=x200`（`syntaxRemark.ts` 的 `preprocessImageSizeSyntax`/`postprocessImageSizeSyntax` 负责解析前转合法 title、序列化后还原，**跳过围栏/缩进/行内代码区**）；`MarkdownEditor` 的图片 view 写入 width/height，菜单“图像 → 调整图片大小…”弹窗同时支持 WYSIWYG 与源码模式（源码按选中/当前行图片语法改写，同行多图按光标定位）；新增“图像 → 转换为 HTML 图片 / 转换为 Markdown 图片”菜单项（只接受恰好单个 `<img>`）。`content-visibility` 在大文档（ProseMirror doc >120k 字符）给顶层块加 `content-visibility:auto`。

78. **智能标点导出、所见即所得自动配对与精确光标映射（2026-12-29 续二）**：新增纯模块 `src/smartPunctuation.ts`（导出 HTML 时把“渲染时转换”模式的引号/破折号落成真字符，跳过 code/pre 与 `data-type="html"` 原始 HTML atom、脚注 label，`<br>` 重置上下文）；新增 `src/editor/autoPair.ts`，`MarkdownEditor` 的 `inputAssistPlugin` 在 WYSIWYG 下也自动配对 `()`/`[]`/`{}`/引号（引号在智能引号或 render 模式不配对；IME 组合期不介入；插入后选区基于 `tr.doc`；源码/代码块仍走原实现）。模式切换光标映射改为哨兵法：WYSIWYG→源码通过临时事务插入哨兵再序列化取下标；源码→WYSIWYG 把哨兵插入 Markdown 偏移后解析取 PM 位置（需 `inlineContent` 且失败回退旧词查找）；`SourceEditor` 的 `initialCaret` 做范围夹取；只读分栏预览跳过反向定位。

79. **内置 HTTP 图床 + 大文档重块懒渲染（2026-12-29 续三）**：偏好设置 → 图像 → 上传方式新增「内置 HTTP 图床」：配置 endpoint、表单字段名（默认 `file`，空值保持空、调用时回退默认）、响应 URL JSON 路径（默认 `data.url`，留空则从响应文本提取首个 http(s) URL，按出现位置取最早）、访问令牌/请求头/前缀、额外请求头（多行 textarea，每行 `Key: Value`）；Rust 新增 `upload_image_http`（`#[tauri::command(async)]`，multipart/form-data、校验 http(s) 地址/请求头无换行/文件名清洗、4xx/5xx 走 `OrAnyStatus` 带回错误体、响应解析；单测覆盖 multipart 构造、JSON 路径、header 校验、首 URL 顺序、base64/路径读取）；`upload_image` 命令行上传保留，App 统一经 `uploadToImageHost` 按 `image.uploadMode` 分发（插图/粘贴/批量上传）。性能侧新增 `src/editor/lazyRender.ts` 共享 IntersectionObserver（无 IO 环境立即回调、`flushLazyBlocks` 供导出/打印前强制触发、单测覆盖），大文档（ProseMirror doc.content.size > 50,000）的块级公式与 mermaid/flow/sequence 图表只在靠近视口时渲染 DOM（`inkmark-lazy-block` 占位；widget spec.destroy 清理观察器/定时器/延迟渲染，`flushLazyRenders` 等全部渲染完成）；本地图片 `<img>` 加 `loading=lazy`/`decoding=async`；小文档保持同步渲染；导出 HTML/PDF/图片/打印前调用 `flushLazyRenders`。

80. **评审修复轮（2026-12-29）**：`new_window` 改 `#[tauri::command(async)]`（Windows 同步 build 会死锁）并 `hide_menu()`；`on_menu_event`/`CloseRequested` 用 `emit_to` 只发焦点/被关窗口，`watch_file`/快照按窗口 label 隔离，启动文件只主窗口消费；`preprocessUnicodePunctuation` 跳过代码区并安全处理含撇号标题；删除当前文件清理标签/stash/watcher；图片根目录下 `/` 开头路径拼 root；`math_block` 与 inlineMath 解耦、`hardbreak` 节点名修正；front matter 双击可编辑、警告框标记键盘/输入保护、脚注预览多段落/翻转/跟随滚动/高亮重触发；装饰器插件（警告框/<br/>/智能标点/语法）改 state field 增量；NodeSelection 删图片/块、代码缩进保光标；`copy-simple`/`cut`/多行纯文本粘贴、`Ctrl+Shift+C`、全屏/置顶状态同步、最近目录校验；菜单镜像对齐（new-window、`delete-block` 在段落、WYSIWYG-only 禁用、`pin-folder` 用 `has_folder`）与原生 `CheckMenuItem`/新增 `MenuSync` 字段/原生最近子菜单含 📌；Titlebar 长按滚动停止/键盘分区/滚轮收子菜单/动画后重定位；警告框 CSS 特异性、智能标点字号、夜间 alert 色；`SourceEditor` 拼写语言按设置解析、块级命令重写（hr/alert/footnote/link-ref/table/toc/front-matter/delete-block/insert-paragraph/clear-format/indent/图片互转）；导出互斥/超时/懒渲染 flush；搜索 occurrence 按渲染文本；`create_tree_entry`/重命名校验与副本行尾；i18n 补键与 `localizeError`，面板 textarea/默认值/外链确认；探针补安全/窗口/加粗光标/HTTP 图床与桩；`.aoci` 基线与认知条目同步（`src/MarkdownReference.tsx` 已跟踪）。

81. **专注模式 / 打字机模式真生效（2026-12-30）**：原先只做了一半 —— ① F8/F9 只在原生菜单加速键里，Linux 下不保证派发且 `shortcuts.ts` 没兜底；② 打字机模式只在选区/文档变化时把 `scrollTop` 滚到卡片中心，但 `.write-scroll` 没有上下留白，文档开头/末尾（日常输入位置）和短文档根本滚不动；③ 源码/分栏只挂根类，CodeMirror 里没有沿用这两种模式。现在：`shortcuts.ts` 加 F8/F9（`menus.ts` 用 `editorAccel`），`App.tsx` keydown 兜底切换（原生截走不重复）；`.ty-on-typewriter-mode` 给 `.write-scroll`（仅所见即所得，` :not(.mode-split):not(.typora-sourceview-on)`）与 `.source-scroll .cm-editor` 加 `max(原 padding, calc(50vh - Npx))` 上下留白，开关打开时立即居中；`SourceEditor` 新增 `typewriter`/`focusMode` 属性：专注用 `StateField` 给光标行挂 `.inkmark-focus-line`（CSS 把其余行连同语法高亮压暗到 `--blur-text-color`），打字机在 ViewPlugin update 里用 rAF 延后 `coordsAtPos`（CodeMirror 禁止 update 中 `readMeasured`）；分栏只作用于左侧源码编辑区（右侧只读预览不加留白）；根类 `ty-on-typewriter-mode` 跟随 `typewriterMode && settings.editor.typewriterCenter`。探针新增 6 条（F8/F9 键盘兜底、中部/末尾打字机居中、源码打字机居中、源码专注压暗、无 pageerror），共 297 处 `c.ok()`。

82. **去抖窗口内 freshMarkdown 误吞脏位（2026-12-30）**：`freshMarkdown()` 里有一段「状态干净且序列化结果 ≠ 已保存基线 → 当作解析规范化顺手换基」的兜底，但 `stateClean` 用的是滞后的 `contentRef`（250ms 后才由 `handleChange` 更新）——输入后去抖窗口内任何 `freshMarkdown` 调用（崩溃快照的 1s interval、窗口聚焦触发的 `checkExternalChange`、关窗守卫、切模式）都会把刚打的字当成「规范化」写进 `savedRef/savedContent`，导致标题不脏、关窗不弹确认（真丢字）。修法：编辑器新增**同步通知** `onDocChanged`（MarkdownEditor 的 `notifyDocChanged`、SourceEditor 的 updateListener `docChanged`，只改 ref 不触发渲染）→ App `markPendingEdit` 置 `pendingEditRef` 并自增 `pendingEditSeqRef`；`freshMarkdown` 取 `pendingSeq`，`stateClean` 追加 `!pendingEditRef.current && pendingEditSeqRef.current === pendingSeq`，flush 完成后仅在 seq 未变时清 `pendingEditRef`；`loadDoc`/`newDoc`/切 tab/快照恢复/历史恢复重置它。探针 ⑤c 的脏位断言 + 手测「输入后立即 Ctrl+/ 切源码模式标题仍带 `*`」锁住。

83. **审计修复轮（2026-12-30）**：① **PNG 导出实锤修复**——`html2canvas@1.4` 解析不了现代 CSS 颜色函数，`content.css` 的 `color-mix()` 让 `~~删除线~~`/引用/表格等元素的计算值变成 `color(srgb …)`，导出图片直接抛 `unsupported color function "color"`；换 `html2canvas-pro@2.8.0`（MIT，同 API）后导出正常。② **原生菜单与自绘菜单同步**——`menu.rs` 补 `copy-image`/`copy-to-word`/`delete-range` 与系统角色 剪切/复制/粘贴（macOS `hide_menu` 是空操作，原生菜单栏可见）；`MenuSync` 加 `wysiwyg` 字段并把 31 个仅 WYSIWYG 项（表格操作/代码工具/数学复制刷新/立即检查/图像上传复制移动删除重载/链接操作/拷贝图片）存入 `wysiwyg_items`，源码/分栏下禁用；自绘「最近使用的文件」补 `clear-recent`（原生有、自绘缺）。③ **Linux 快捷键兜底**——keydown 补 `Ctrl+F`（源码模式 CodeMirror 已 preventDefault 时不重复开）、`Ctrl+H`、`Ctrl+Shift+O`、`Ctrl+Shift+V`、`F11`（与菜单共用 `toggleFullscreenWindow`）、缩放 `Ctrl+Shift+= / - / 0`；修正 `Ctrl+Shift+O/N` 被 `k==='o'/'n'` 分支抢先（之前 O 打开文件、N 新建标签）的顺序错误；快捷键面板重写（删掉不存在的 `Alt+F 等`，列全实际快捷键）。④ **杂项**——`list_documents(root, opts)` 接入偏好设置 → 文件的过滤（markdown/all/custom glob）/显示隐藏/排序方式与升降序（前端 `Sidebar` 不再二次排序；Rust 单测 `list_documents_honors_tree_options`，Rust 41 个单测）；移除无消费的 `security.allowInlineHtml` 开关与 `editor.spellDictionary` + 学习/忘记/自定义词典入口（按「没实现的功能禁用并标注，不做假按钮」；已知未做里注明）；`freshMarkdown` 去抖吞脏修法见 82。⑤ **去掉导航栏「窗口」菜单**——`menus.ts`（`MenuKey`/`MENU_KEYS`/`MENU_LABELS`/case）、`menu.rs`（窗口子菜单与 id）、App 的 `minimize-window`/`zoom-window`/`focus-all-windows`、ipc `focusAllWindows`、Rust `focus_all_windows` 命令与探针窗口菜单断言全部移除；顶层菜单回到七个（文件/编辑/段落/格式/视图/主题/帮助），新建窗口仍在文件菜单与 Ctrl+Shift+N。探针新增 PNG 导出、文档列表选项、快捷键兜底断言（另修正安全分类/英文菜单断言），共 298 处 `c.ok()`。

84. **编辑 → 查找改为二级菜单（2026-12-30）**：自绘 `menus.ts` 与原生 `menu.rs` 同步把 `find` / `find-next` / `find-prev` / `find-replace` / `replace-next` 五项收进「查找」子菜单（`replace` 组前加分隔线），ID 与快捷键不变（Ctrl+F / F3 / Shift+F3 / Ctrl+H）；探针在 featApp 编辑菜单用例里改为断言「查找」子菜单标签并悬停展开校验 5 项（现共 304 处 `c.ok()`）。

85. **[已移除] 开发者工具（2026-12-30 改右侧 Eruda；2027-01-01 按用户要求整体删除）**：原生 WebView DevTools 只能弹独立窗口（WebView2 `OpenDevToolsWindow` 不支持停靠、WebKitGTK inspector 也是独立窗），所以「视图 → 开发者工具 / Shift+F12」打开/收起右侧独立停靠面板（`#devtools-dock`，`App.tsx` 的 `devToolsOpen`；不再占左侧栏 tab，`Sidebar.tsx` 只剩「文件 / 大纲」）；面板 `src/DevToolsPanel.tsx` 动态 import `eruda@3.4.3`（MIT，约 150KB gzip，不影响首屏），`container` 挂到面板容器、`inline: true`、`useShadowDom: false`；`chrome.css` 把 Eruda 的 `position:fixed`/80% 高/320px `min-width` 压回 `.inkmark-devtools-host` 内铺满并隐藏拖拽条/悬浮球；面板宽 `--devtools-width`（`clamp(280px, 32vw, 400px)`），根节点 `.devtools-open` 时 `.typora-content` / `.app-tabbar` 右侧让位；`allowDevTools=false` 时关闭面板、菜单禁用、Shift+F12 显示错误条；`.inkmark-devtools-host` 内的键盘事件不触发编辑器快捷键；删除了原生 `open_devtools` 命令与 `Cargo.toml` 的 `devtools` feature，`menu.rs` 的 `DEVTOOLS` 项只按 `allow_dev_tools` 启用；探针断言右侧面板内嵌 `#devtools-panel #eruda .eruda-container`、正文右缘让位、再次选择可收起、关闭安全开关面板立即关闭且不调 `open_devtools`。

86. **代码评审修复轮（2026-12-31）**：① `syntaxRemark.ts` 的 `mapMarkdownOutsideCode` 未闭合/转义反引号会 `i = next` 原地死循环（`preprocessImageSizeSyntax` 每次挂载/序列化都调）；改为按 CommonMark 匹配等长闭合反引号串、未闭合按普通文本前进并跳过 `\`` 转义；② `parseShellArgs` 抽到 `src/shellArgs.ts`，反斜杠仅在 `\"`/`\\`/空白等真正的转义场合生效，Windows 路径 `C:\docs\tpl.docx` 不再被吃；③ `search_in_folder` 恢复按**原始行**匹配（链接 URL/HTML 属性/引用定义仍可搜到），可见 occurrence 用 `markdown_visible_text` 新投影（图片/公式/脚注引用/HTML 占 `\uFFFC`、链接留文字、行内代码去反引号、去引用/标题/列表/任务前缀、强调成对去标记、表格行/缩进代码/围栏处理），只在可见文本没有匹配时返回 `occurrence: null`（前端不选错位）；④ 源码模式图片转换支持光标所在行定位并派发 `inkmark:image-convert-failed` 提示，WYSIWYG `selectedImageNode` 补 `nodeBefore`，图片尺寸弹窗/源码 handle 取整；⑤ `upload_image_http` 严格校验 header 名 token 字符；⑥ 打字机模式菜单勾选/根类/编辑器 prop 统一用 `typewriterMode && key.typewriterCenter`，关闭设置时按 F9/菜单开启会顺手恢复该设置；⑦ `MarkdownEditor` 序列化快照先捕获 `doc`、异步返回时文档已变则丢弃，`handleChange` 清 `pendingEditRef`，`onReady` 的 `pristine` 在 `.then` 时现读 `userInputRef`。测试 Rust 43 / npm test 62 / 探针 300。

87. **查找/替换第 4 点补齐（2027-01-01）**：① `src/search.ts` 正则加 `u` 标志（与 CodeMirror `RegExpQuery` 一致，`\p{...}` 等 Unicode 正则两模式同义），全字边界按 Unicode 字母/数字/下划线判定（与 CodeMirror `charCategorizer` 一致，中文按词字符）；② `findMatchesInText` 正则模式记录 `raw`/`groups`，新增 `expandReplacement` 支持 `$1`/`$2`/`$&`/`$$`（`$n` 取最长有效组号），WYSIWYG 的 `replaceCurrent`/`replaceAllMatches` 改用它，源码模式仍走 CodeMirror 原生展开（并设 `literal: true` 对齐字面查询语义）；③ 侧栏全局搜索里 `occurrence: null`（只在链接 URL/HTML 等源码语法命中）的项不再被静默丢弃：`MarkdownEditor` 新增 `jumpToLine`（按 Markdown 源行偏移用哨兵解析映射到 PM 位置，文档在异步序列化期间变化则丢弃），`openFolderHit` 同步把查找选项重置为不区分大小写字面量（与 `search_in_folder` 一致）；④ `search_in_folder` 改按字节读取，UTF-8 失败按 GB18030 兜底解码（与 `read_file` 同口径），两者都解不出（含 NUL/非法字节）时跳过并置 `truncated=true`，侧栏截断提示补「无法解码的文件已跳过」；新增 `test/search.test.ts` 6 条 + Rust `search_in_folder_decodes_gb18030_and_flags_undecodable_files` + 探针 3 条（WYSIWYG/源码正则捕获替换、occurrence=null 按行定位）。测试 Rust 45 / npm test 71 / 探针 304。

88. **源码模式/拼写语法/文件夹搜索补齐（2027-01-01，第 4 点后续）**：① 源码模式（`SourceEditor`）补齐原先仅 WYSIWYG 的能力：图片粘贴/拖入走 `onImage` 落盘并插入 Markdown 引用、`autoPairMarkdown`（选区按 `*`/`` ` ``/`~`/`=`/`$` 包裹）、表格单元格操作（增删行列/上移/下移/复制/删除，基于 Markdown 文本重建）、代码块复制/自动缩进/删除、数学 TeX/MathML 复制与刷新、`spellcheck-now`、图片删除节点、`getSelectedImageSrc`/`getLocalImages`/`replaceImageSrcs`/`removeImageNodes`/`getLinkUrl`；`App` 的链接打开/复制、图片上传/复制移动/打开位置/删除/删除文件、复制图片按模式分派；菜单 `!s.wysiwyg` 禁用移除（`wysiwyg_items` 仅按 `can_edit` 启用，`MenuSync.wysiwyg` 保留兼容）。② 语法提示抽到 `src/grammar.ts`（WYSIWYG 与源码模式共用，规则：英文重复词、中文标点连用、中文标点前多余空格），源码模式用 ViewPlugin 只扫可见范围装饰 `.inkmark-grammar-mark`；`autoCorrectSpelling` 只在支持 `autocorrect` 的 WebKit 写属性，其余平台写 `data-autocorrect`。③ `search_in_folder` 支持 `caseSensitive`/`wholeWord`/`regex` 选项（`FolderSearchOptions`，字面全字用 Unicode 字母数字下划线边界，正则用 `regex` crate 并加 `(?i)`；非法正则返回空结果），侧栏搜索框旁新增 `Aa`/`全字`/`.*` 三个开关（`#folder-search-case-btn` 等，选中态 `.on` + `aria-pressed`），切换选项用当前查询立即重搜；`openFolderHit` 把选项同步给查找面板；Rust 单测新增 `search_in_folder_supports_case_whole_word_and_regex`；新增 `test/grammar.test.ts` 3 条；探针新增文件夹搜索选项与源码模式 autoPairMarkdown 断言（共 304 处 `c.ok`）。

<!-- aoci:begin -->
## AOCI 仓库认知

AOCI 为本仓库维护一个稳定、可版本化、可增量更新的仓库级认知层，供模型跨任务复用对系统的理解。

`aoci.txt` 是面向模型的结构化认知索引。它以每个受管理文件、数据库表或其他受管理对象一条独立 Entry 的方式，用符号标签与 F/R/A/S 语义表达对象的核心职责、重要关系、对外契约，以及理解或修改系统时必须知道的非显然约束和设计决策。

Header、目录段和全部 Entry 共同组成完整仓库索引，可以覆盖前端、后端、配置、数据库结构及其他受管理内容。受管理内容发生变化时，通常只需维护受影响的认知条目，不需要重新生成整个索引。

AOCI 提供系统架构、对象职责、重要关系、对外契约和关键约束的高密度视图。

### 工作原理

AOCI 采用“模型生成、模型读取”的认知闭环。

Header、Entry 和 Curation 语义的创作只按当前机器签发的 Plan 与实时 Guide 执行；由 Host 模型基于当前绑定证据独立完成。

Entry 的语义必须来自模型对真实证据的理解。不得仅依据路径、文件名、扩展名、AST、符号列表、依赖扫描、正则、固定模板或规则引擎推导、预填、拼接或改写索引语义。

对 Fresh Bootstrap，只按当前机器签发的 Plan 和实时 Guide 执行。当它们要求创作时，Host 模型创作 Root、Meta、Tag 和 F/R/A/S，提供 authoring-run 声明，并把它绑定到 Plan、Evidence 与完整 Candidate。不得要求 AOCI 填写 `origin=host_model`、制造 Receipt 或把程序生成的 Framework 当作语义。本文件不自行重建 Onboarding 流程。内部批次不是用户决策；只有遇到既有批准边界或真实的安全、漂移、CAS、Recovery 条件才停止。

### 最小使用入口

- `aoci_rules`：取得当前AOCI版本的会话运行合同。
- `aoci_overview`：建立或恢复本仓库的完整认知。
- `aoci_maintain`：受管理对象达到最终稳定状态后检查认知是否需要维护。
- `aoci_update_entry`：提交与当前证据和源码摘要绑定的完整语义更新批次。

其他MCP工具、CLI命令、参数和专项流程，以当前工具说明、Guide和 `--help` 返回内容为准，不在本文件中重复完整手册。

本区块只规定仓库接入、认知使用和收尾原则。`aoci_rules` 承载当前会话合同，Guide实时输出承载当前Plan的执行顺序与停点，工具Schema、Spec和Validator承载机器结构与判据；Prompt、Description、README和静态文档不能覆盖这些机器事实。

### 建立、生成和恢复认知

1. 每个新的 Agent Run 开始时，应先判断：

   - 本仓库是否已经存在可用的完整AOCI索引；
   - 当前上下文中是否已有与本仓库根、当前索引版本和当前AOCI服务相匹配，并且模型仍可可靠使用的完整仓库认知。

2. 仓库已经存在可用的完整索引，但当前Run没有可靠完整认知时，先调用 `aoci_rules`，再调用 `aoci_overview`。

   完整认知仍可靠时直接复用。局部不确定本身不要求机械重读系统全貌。可靠认知建立后，默认以它作为仓库级系统上下文，只读取当前任务直接需要的源码、测试、配置与契约，只有某个缺失的具体事实可能改变回答或验证结论时才扩大证据范围；AOCI不能替代修改对象与验证行为所需的直接源码证据。

   本Run从已知Host上下文压缩恢复时（包括宿主注入的压缩摘要），必须把此前模型认知视为不可靠。压缩handoff不得保留或摘要正式Whole-Index，也不得保留或摘要任何Overview Header、Entry、Chunk、Challenge或Attestation正文；只能保留安全续接所需的receipt身份、未完成write或Recovery状态，以及立即重载指令。复制进handoff的Whole-Index语义或receipt不能证明恢复后模型的当前认知可靠。若当前上下文已无法可靠保留运行合同，先调用 `aoci_rules`。继续业务任务前，使用 `refresh_reasons=["context_compaction"]` 和新的 `refresh_event_id` 调用普通完整Whole-Index `aoci_overview`（不设置 `check_only` 或设为false）；不得使用 `check_only` 或认知probe。原样跟随每个 `next_cursor` 直到 `completed=true`，确认交付，并且只基于新交付正文提交一次Attestation。完成这次新的完整传输后，即使Attestation为partial或fail也消费该generation，并按既有合同继续source-bound任务，不再自动调用第二次Overview。若该请求返回 `delivery_mode=capacity_stop`，说明Whole-Index装不进本Host的上下文：不得重试或调小 `chunk_tokens`；该停止消费本generation，任务按source-bound继续，且不作无保留的完整系统认知声明。

   AOCI可以针对 `context_compaction`、项目 `cognition_refresh_threshold` 下的机器 `semantic_threshold` 或主要 `phase_transition` 提供checkpoint与认知状态事实。只需要这些紧凑事实时使用 `check_only=true`；这些事实只向Agent提供建议，不替模型决定是否需要系统全貌。

   Agent显式调用普通 `aoci_overview`（未设置 `check_only` 或为false）时，只要能形成一致的CognitionSet，AOCI必须完整交付请求scope。不得因为已有receipt、阈值未达到或没有待处理刷新原因而抑制正文；唯一例外是待处理压缩刷新的上述容量停止。正式认知Dirty或Stale时仍交付正文，但必须标记不可靠。存在未决恢复或无法形成一致snapshot时失败关闭，不返回混合正文。

   普通Overview返回 `continuation_required=true` 时，必须原样提交 `next_cursor` 并自动继续到 `completed=true`。不得询问用户、开始业务任务或给出阶段性系统结论。每块单独一次工具调用；不得在一个脚本里连取多块或合并其输出。缺块、重复、乱序、cursor失败、Index变化或`chunk_tokens`变化时停止本次认知链。Attestation完成前不得用Memory、源码、Spec、`aoci.txt`、历史会话、scope、search或Entry读取修补或补充Whole-Index认知。Challenge ordinal是正式Entry序列中的1-based位置；Header内容、注释、空行、Section/Overview/Chunk Marker、Receipt与Metadata均不计数，Chunk Receipt ordinal使用同一序列。Attestation必须原样回绑本次Challenge发布的当前`index_sha256`、`entry_sequence_sha256`与`entry_count`；旧Index、旧Entry序列、旧数量或旧Attestation均无效。完整链结束后只正式提交一次既有模型认知Attestation；同一响应只允许一次不改变语义答案的JSON Schema或字段格式修正。未达通过（全对的序号不足80%，或对象身份错超过一题）即记为不确定回执，不得语义重试或旁路补答。首次认知失败时还不得执行Root/Meta、Migration、全局布局或其他未重新绑定的系统级决策。上下文压缩刷新若传输完整、认知身份不变、治理对齐且没有Recovery或第三方冲突，即使Attestation为partial或fail也消耗该refresh generation，并继续原任务，不再自动重读Overview。`system_mastery_percent`只自评系统框架——架构、职责、强关系、稳定外部契约以及高熵安全和维护约束——不表示完整实现或运行实况知识；机器索引覆盖率必须分开。默认只向用户输出由本次真实覆盖率、Challenge、块数、Token和掌握度生成的规定成功或失败一句话。若Host把本次调用的完整输出折叠显示、但另存为本次调用的文件，读到该文件末尾（末块含正文结束标记）即算已收到，不算截断，不要中止、不要调 `chunk_tokens`，也不要求模型对落盘文件自行计算哈希（伪终端可能改换行）；完整性仍由 `host_delivery_confirmation` 与认证证明。只有确实缺字节且没有完整载体时，才用同一cursor重取一次并核对 `chunk_sha256`，服务端返回完全相同的字节。仍被截断才停止，提示用户把 `overview_delivery.chunk_tokens` 设置为更小的合法值后重新开始，不得自动修改。

   加法认知等级必须与严格证明字段分开解释。`delivery_verified`表示已加载Index且Host交付已确认，但完整认知验证仍未完成；应表达为“已加载且交付已验证”，不得描述为“没有认知”或“没有理解系统”。`cognition_verified`要求Attestation通过（Challenge至少80%的ordinal完全正确且对象身份至多失手一处），`cognition_governed`还要求治理对齐。通用完整读取失败句只用于真实交付故障。

   当Overview响应包含可选`cognition-state/v2`投影时，必须分别解释各维度。其Level止于`model_cognition_usable`；`strict_attestation_verified`、`governance_aligned`与`current_system_cognition_reliable`都是独立状态，绝不参与该Level。ordinal、对象身份、Tag或核心F不匹配可以导致严格Attestation失败，而模型认知仍然可用；不得仅凭这种不匹配就宣称模型没有理解系统。只有`current_system_cognition_reliable=true`允许无保留地声称当前完整系统认知可靠。投影缺失时继续使用上述Legacy解释。

   普通的只读审计、分析、检查、不修改代码或不提交、不push，不自动等于严格零写入，也不改变上述认知有效性判断。Codex Memory和历史Skill只能辅助恢复经验、用户偏好与调查方向，不能替代与当前仓库根、索引摘要、AOCI服务身份和认知范围匹配的当前认知收据；项目AGENTS和当前AOCI身份在AOCI状态上优先于历史Memory。

   只有用户明确禁止Ledger、元数据、`.aoci`运行资产及任何文件写入时，才按严格零写入处理。若必要的认知建立与该边界冲突，必须报告冲突并请求用户裁决或建议使用隔离副本，不得静默以Memory替代当前仓库认知。

3. 仓库没有可用的完整索引，或当前只有最小骨架、Header不完整、Entries未完成、必要Curation尚未裁决时，如果需要建立正式完整AOCI索引，先取得 `aoci_rules`，然后进入当前AOCI Guide。由Guide依据仓库真实状态决定下一阶段并完成必要安全步骤。

   `aoci_maintain` 不替代索引建立流程。

   不在本文件中自行重建或硬编码完整索引生成状态机。

4. 在长程任务中，模型负责保留当前认知收据并正确使用刷新门禁：

   - Host报告上下文压缩或模型已知系统全貌丢失时，执行上述强制 `context_compaction` 重载规则；AOCI不能自行推断Host事件；
   - 进入真正的主要阶段时声明 `phase_transition`，不得把函数、测试运行或小步骤当作阶段；
   - 在有用的稳定检查点通过 `check_only=true` 取得机器语义计数；
   - 除已知压缩的强制重载外，由Agent判断当前任务是否需要再次显式获取指定scope或完整Overview；
   - 在维护和对齐完成前，保留AOCI报告的Dirty或Stale可靠性状态。

### 任务收尾与认知维护

5. 纯只读问答、分析、版本核验，或没有产生受AOCI管理对象变化的任务，不需要调用维护工具。当前AOCI版本是任意`aoci_overview` check_only或`aoci_maintain`响应里的`cognition_receipt.mcp_service_version`；二进制路径是项目`.mcp.json`里的`command`，CLI不必在PATH上。

6. 发生受AOCI管理对象变化时，待其达到本次任务的最终稳定状态后再调用 `aoci_maintain` 开始收尾，不要在每次中间修改后逐文件维护；随后按回包给出的下一步继续直到对齐，对齐后不再重复维护或写入。若仓库配置了数据库源且本次改动可能影响数据库结构（实体、迁移、建表脚本），收尾前先运行 `aoci database verify --source <id>` 只读检查数据库（不推进 Baseline，凭据由宿主按命令提供）；有差异再依次执行 `aoci database snapshot --source <id>`、`aoci database baseline accept --source <id> --snapshot-sha <sha>` 与无参 `aoci_maintain`。若 `database verify` 因缺凭据等原因无法运行，`terminal_proof` 只证明代码与已接受的数据库 Evidence 对齐；须停下告知用户数据库部分未核对，不得声称整体已对齐。

7. 若维护结果返回真实语义候选，Host 模型必须基于每个候选绑定的对象和必要证据，独立创作完整标签与F/R/A/S更新。通过 `aoci_update_entry` 一次提交当前机器签发批次的完整候选集合，同时原样保留每项路径与对应domain批次身份；`source_sha256` 与 `candidate_id` 可以省略，由服务端按签发的批次取得。`max_entries`只限制单次请求和原子事务，不限制logical plan、Whole-Index或Managed Scope。`remaining`非零时，在当前批次成功Apply后重新调用Maintain并从新preimage继续；绝不能为满足transport上限缩减Index覆盖或自行截取返回批次。

   没有足够证据时不得猜写、套用模板或为消除待办而生成缺乏证据的认知；自0.2.0起 `aoci_report` 不再写入，改由 `aoci_maintain` 的 findings 与 Guide 承载这类不确定性。

8. 必须遵守工具返回的结构化状态和安全边界：

   - `repair_required`：`aoci_maintain` 返回 `status=repair_required` 且 `result=authoring_required` 是领取待创作批次的正常状态（不是失败）；只有 `aoci_update_entry` 返回带 `findings` 的 `repair_required` 才表示写入被拒，此时只修复明确命中的候选并重提当前机器签发的完整批次；
   - `stopped`：结束当前写入尝试并检查 `failed_step`、错误、正式写入证据与Recovery。auto模式下，已证明零写入则记录closure并重新Plan；完整Intent和可证明postimage则Resume；策略要求Rollback且preimage可证明则精确恢复后重新Plan。只有证据不足、第三方正式字节冲突、需要审批或外部动作，或命中其他真实安全边界时，才停止整个用户任务；
   - 冲突、审批、人工裁决、权限和安全信号不得忽略；
   - 已经对齐后不得重复维护或重复写入；`refresh_ready_for_overview` 是checkpoint事实，由Agent决定是否为下一阶段请求普通完整Overview。

   维护完成后如果又修改了任何受管理对象，之前的维护结果失效，应在新的最终稳定状态重新完成收尾。

9. 用户只限制业务文件范围，但没有明确禁止仓库托管资产时，AOCI托管资产可以在收尾阶段为保持认知一致而更新，并应在审计和提交中与业务文件区分。

   用户明确禁止修改 `aoci.txt`、`.aoci`、元数据或任何额外文件时，以用户限制为准，不得写入，并如实报告剩余不一致。

### 专项流程

初始化、完整索引生成、Header生成、Entries生成、数据库结构索引、Curation、人工评审和故障恢复，只按当前AOCI Guide或工具在对应阶段返回的指令、命令和安全停点执行。

不预加载、不猜测，也不自行重建这些专项流程。平台调用方式、请求格式、批次上限、审批规则、索引格式细节和恢复步骤由对应Guide、工具说明、模型Prompt和CLI帮助按需提供。
<!-- aoci:end -->
