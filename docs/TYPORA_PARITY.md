# Typora 1:1 复刻对照表

> 2026-12-25：顶部搜索图标 `#tb-search` 点一下打开查找面板、再点一下关闭（打开时按钮高亮，面板右上方悬浮卡片样式）；查找/替换面板重排为两行悬浮卡片（不再推正文，选项按钮与跳转按钮分组，输入框/按钮统一 30px/28px 高）。
>
> 2026-12-25：视图菜单新增**分栏预览模式**（`toggle-split`，与「源代码模式」同级，快捷键 Ctrl+Shift+M，勾选同步原生菜单与自绘菜单）：
> 左侧源码编辑器（CodeMirror，实时编辑）+ 右侧只读 Milkdown 实时预览（`readOnly` + `previewSource`，解析后替换文档，不参与保存/序列化）；
> 保存/搜索/光标/大纲/源码命令都走左侧源码编辑器；Ctrl+/ 仍是「源代码模式」切换。
> （2026-12-29 起：源码与分栏模式均可编辑与导出——`canEdit` 恒真，SourceEditor 实现格式/段落/警告框/脚注/Front Matter/代码块/公式块/表格/链接引用/TOC/图片尺寸与 HTML 互转；仅 WYSIWYG 专属命令在非所见即所得模式下禁用；见文末 2026-12-29 节。）
>
> 2026-12-25：侧栏文件栏新增「文件树 ↔ 文档列表」切换（搜索框右侧按钮）：文档列表递归扁平列出当前文件夹全部 Markdown（只显示文件、不显示文件夹/目录名；照参考图做成宽卡片条目：粗体标题 + 两行摘要 + 日期，选中项左侧蓝条 + 浅蓝渐变底；按相对路径自然排序、点击打开）；快速打开路径模糊匹配改为相对当前文件夹路径。
>
> 2026-12-25：查找/替换面板从右上悬浮卡片改为**嵌在正文卡片顶部**的白色 Header 条（与正文卡片同宽、上圆角拼成一张卡，正文下移不重叠；分栏模式下独立圆角条；窄屏隐藏标签列收紧按钮）。
>
> 2026-12-25：修复启动恢复多标签后未修改却提示保存的问题（恢复标签原始文本与编辑器序列化文本不同 → 首次切换时换基；`needsNormalize`）。
>
> 2026-12-25：偏好设置右侧顶部新增一行显示当前分类名（通用/编辑器/…），与关闭按钮同一行并**靠左侧内容区边框**（`.pref-head` / `#pref-cat-title`），随分类切换更新。
>
> 2026-12-25：侧栏大纲排版收紧为与文件树一致（13px 字号 / 22px 行高 / 7px 圆角紧凑条目；一二级加粗、缩进 12px、折叠箭头缩小）。
>
> 2026-12-25：侧栏收起时正文卡片左右画布缝统一（左侧从 14px 改为与右侧相同的 `--canvas-right-gap` 10px，响应式下同为 7/5px）。
>
> ## ⚠️ 2026-12-24 界面整改：参考界面风格（覆盖下方 2026-10-09 的「经典模式」窗口外壳）
>
> 用户给了其他 md 编辑器的截图（仓库根 `PixPin_2026-12-24_10-08-35.png`），要求借鉴其界面。外壳已改：
> **自绘标题栏（`tauri.conf.json` → `decorations: false`）+ 浅蓝灰画布（`--canvas-bg`）+ 白色圆角纸张卡片（`.typora-content #write`）
> + 胶囊标签/文件树/侧栏 tab + 白色状态栏（路径 · 字数 · LF/CRLF · 字符集 · 齿轮）**。
>
> 2026-12-24 二次调整（用户反馈）：去掉状态栏「已保存/未保存」与「约 N 分钟读完」；侧栏「文件/大纲」tab 等分侧栏宽度并随拖宽伸缩。
>
> 2026-12-24 三次调整（用户反馈）：
> - **顶部两行**：原菜单栏七项（文件/编辑/段落/格式/视图/主题/帮助）平铺成最顶部的功能导航栏 `.app-navbar`（点按钮下方弹出对应原生子菜单，`popup_submenu` 命令）；
>   ☰ 与侧栏开关按钮删除；打开的文件标签移到第二行 `.app-tabbar`（始终显示）。正文右缘 `#toc-fab` 三横线删除。总高 76px（`--chrome-h`）
> - **底色统一**：除白色悬浮正文卡片外，导航栏/标签栏/侧栏/状态栏/画布全用 `--canvas-bg`；状态栏不再与卡片连体（`background: var(--canvas-bg)`、无边框圆角阴影）
> - **悬浮卡片**：卡片贴侧栏（侧栏展开时 `.typora-content` padding-left 0）、四角圆角，与底部状态栏留 12px 缝
> - 启动性能：入口拆包（lazy 编辑器/图表库）、`index.html` 启动骨架 + 窗口 backgroundColor
>
> 2026-12-24 四次调整（用户反馈）：
> - 状态栏移回**正文卡片底部**（`.ty-footer` 是 `.typora-content` flex 列里卡片下方的一条，同卡片底色/边框/下圆角，与卡片是一整张悬浮卡片；底部留 12px 画布缝）
> - 右侧窗口间隙减半（`--canvas-right-gap: 10px`）；**滚动条进卡片里**：`#write`/`.source-editor` 成为滚动容器（`.typora-content` 不再滚动，`overflow:hidden`），打字机插件 scroller 改 `closest('#write')`
> - 打开文件的标签栏放到正文卡片上方（`.app-tabbar` left = 侧栏宽），侧栏「文件/大纲」与它在同一带（y 36~76）上下齐平（`#typora-sidebar` top = `--navbar-h`，tab wrapper 高 = `--tabbar-h`）
> - 导航栏七个菜单的下拉改为**自绘菜单**（`src/menus.ts` 镜像 `menu.rs`；卡片圆角/配色跟随 UI，支持子菜单/勾选/禁用/快捷键文案；点条目走同一个 `onMenu(id)`）；原生菜单仍保留作加速键；菜单外点击用 document pointerdown 监听（不再用全屏遮罩），已开一个顶层菜单时点另一个顶层项一次点击无缝切换；2026-12-27 已补：段落标题升降/表格操作/代码工具/任务列表状态/列表缩进/上下插入段落，格式高亮/上标/下标，编辑选择删除/查找上下一个/替换下一个/拼写检查，文件保存全部/移动到/打开位置/侧栏显示/选择编码重新打开/属性/额外 Pandoc 导入导出，编辑复制为 Markdown/简化格式/纯文本/HTML 代码/粘贴为纯文本、数学工具、智能标点/换行符/空格与换行子菜单，格式下划线/注释/内联公式，段落链接引用/脚注/内容目录/警告框，文件删除当前/清除最近/导出复用/导出设置，帮助快速上手/Markdown 参考/Pandoc/主题/图片/恢复文档/官网/更新日志/反馈，视图文档列表/文件树/搜索/状态栏/字数窗口/全屏/置顶/Ctrl+Tab/开发者工具；菜单弹层限高滚动+子菜单 portal 不溢出窗口；帮助 Markdown 参考为 8 类双语速查表；五轮补齐警告框彩色样式、脚注悬浮预览/跳转、拼写检查细分项、显示 `<br/>`、智能标点输入/渲染与 Unicode 标点解析、复制 MathML、图像上传/复制移动/根目录/删除/重载、新建窗口/最近使用的目录、复制到 MS Word、表情符号面板、公式块/YAML Front Matter/删除块/自动缩进、链接操作
>
> 2026-12-24 五次调整：窗口改为 `visible: false` 隐藏启动，前端 React 挂载后 `show()`（+ `setFocus()`，index.html 1.5s 兜底），WebView2 初始化期间不再露空白窗口；编辑器 Suspense fallback 改为空白卡片（去掉骨架条闪动），启动占位同样极简。
>
> 2026-12-24 六次调整（用户反馈）：
> - 卡片分两层：`#write` 外壳（圆角 + `overflow:hidden`），`.write-scroll` 滚动容器（`margin-top: var(--card-radius)`）→ 滚到最上方时滚动条不超出卡片圆角；源码模式 `.source-editor` > `.source-scroll` 同构
> - `.typora-content` padding-top 8px → 2px：正文卡片顶边与侧栏搜索框顶边齐高（78px）
> - 「已是最新版本」提示 3 秒自动消失（不用点击）
> - 删除「许可与出处」菜单与面板；关于面板改居中卡片布局并补充平台/框架/编辑器与许可说明
>
> 2026-12-24 七次调整（用户反馈）：
> - 滚动条与卡片右边框之间留 4px 缝（`.write-scroll` / `.source-scroll` 加 `margin-right: 4px`）
> - 关于面板精简：去掉框架/编辑器两行和「界面与主题为自写…」说明行；保留三行 —— **平台（当前系统+架构，Rust `system_info` 命令探测，如 Windows · x64）/ 版本 / 许可** + 「© 2026 inkmark」；版本号不再重复写「版本」
>
> 2026-12-24 八次调整（用户反馈）：关于面板去掉「许可」行；平台与版本号放在同一行（`.about-meta-row`，平台文字 + 版本胶囊），版本号恢复胶囊样式（`版本 0.2.1`）；底部保留「© 2026 inkmark」
>
> 2026-12-24 九次调整（用户反馈）：偏好设置改**左侧分类导航**（`.pref-nav`）+ 右侧内容区独立滚动（`.pref-content`）；弹窗加宽到 860×min(560px,86vh)（`.panel-modal-prefs`）。
>
> 2026-12-24 十次调整（用户要求复刻本机 Inkora 0.3.1 的偏好设置，**除「外观」外全部**）：
> 分类改为 通用 / 编辑器 / 图像 / Markdown / 导出 / 文件（+ 快捷键入口）；数据层 `src/settings.ts`（schema 镜像 Inkora settings.json：general/editor/image/markdown/export/files，旧 localStorage 键自动迁移）。
> 已接线：自动保存+延迟、切换标签页时保存、恢复未保存的草稿、记录最近文件、启动时恢复/新文档/指定文件夹、恢复默认；
> 智能引号/破折号、Markdown 符号包裹选中、行号/自动换行/默认语言/沿用上次语言/缩进 2-3-4、新文件换行符、文末换行、打字机居中、段落首行缩进、拼写检查；
> 图片插入时（原位置/文档目录/assets/`${filename}.assets`/自定义，Rust copy_image+save_image 支持 subdir）、`./` 前缀、空格转义 %20；
> 内联公式/下标/上标/高亮/图表/表情短代码(:smile:→😄)/公式块编号/标题风格 atx-setext/无序列表符号 -*+；
> 导出主题、导出后动作、HTML 内嵌图片、HTML 大纲侧边栏（原生 details，无脚本）+ 初始状态、图片分辨率、Pandoc 路径与状态、PDF 纸张/方向/页边距/一级标题另起一页；
> 文件侧边栏过滤（仅 Markdown/全部/Glob）、显示隐藏文件、文件夹优先、排序与方向、新文件默认扩展名。
> 2026-12-24 补实现：版本历史（app_config_dir/history + HistoryPanel 恢复）、光标处 Markdown 标记、选中格式条、斜杠菜单、表情自动补全（WYSIWYG + 源码模式）、
> 复制为 Markdown 源码、严格模式/保留单换行（`inkmark-collapse-soft-break`）、自动链接（开关真正控制 GFM autolink + 输入即时链接）、上传命令/PicGo 预设（Rust `upload_image`）。
> 2026-12-24 再补：语言切换（偏好设置 → 通用 → 语言：跟随系统 / 简体中文 / English）已实现，`src/i18n.ts` 提供 zh/en 字典，前端自绘菜单、偏好设置、状态栏、弹窗与 Rust 原生菜单同步切换。
> 2026-12-24 再补：PDF 页眉/页脚三平台原生导出都可用（Windows CDP `Page.printToPDF` 自定义模板；Linux WebKitGTK PrintOperation→PDF + macOS WKWebView NSPrintSaveJob→PDF，两端用 printpdf+lopdf overlay 叠页眉页脚；占位符 `${title}/${pageNo}/${totalPages}/${date}/${url}`）；不再回退系统打印对话框。
>
> - 原生菜单仍是 `src-tauri/src/menu.rs` 那一份（`app.set_menu` 后 `win.hide_menu()`）：☰ 按钮调 Rust `popup_app_menu` → `window.popup_menu(menu)`
>   原位弹出；菜单 id / 加速键 / `update_menu` 勾选全部原样有效。**所以「窗口必须 decorations: true」那条已不成立**
> - 窗口按钮（最小化/最大化还原/关闭）在 `src/Titlebar.tsx`，用 `@tauri-apps/api/window`；关闭走 `requestClose`（先 flush + 未保存确认）；
>   拖拽/双击最大化交给 Tauri 注入的 `data-tauri-drag-region` 脚本
> - 标签页胶囊放进标题栏并**始终显示**当前文档（不再是「多于一个才显示」）；`src/Tabbar.tsx` 已删除
> - 侧栏默认宽 248px；tab/文件树选中行改为胶囊高亮；搜索框带放大镜图标；正文右缘有 `#toc-fab` 大纲快捷按钮
> - 下方第 1/3 节描述的是 Typora 原版外壳（`#top-titlebar` 等，早已不在仓库），**度量/文案参考仍有效**；
>   第 2 节的尺寸表仍有效，但当前外壳尺寸以 `AGENTS.md` 第 5 节与 `src/App.css` 顶部变量（`--titlebar-h: 44px`、`--statusbar-h: 32px`、sidebar 248px）为准
> - 深色主题（`theme-night.css`）同步定义了新变量；改外壳配色时两个主题文件对着改
>

> ## ⚠️ 方向变更：改对标「经典模式」（2026-10-09）
>
> 用户给了本机 Typora 的实际截图（`D:\临时文件\images\typora.png`）：**系统原生窗口标题栏 + 菜单栏**
> （文件(F) 编辑(E) 段落(P) 格式(O) 视图(V) 主题(T) 帮助(H)）—— 这是 Typora 偏好设置里的
> **「经典」窗口样式**，不是本文档下面第 1、3 节描述的「无缝」样式。现在以经典模式为准，已落地：
>
> | 项 | 做法 |
> | --- | --- |
> | 窗口标题栏 | `tauri.conf.json` 改回 `decorations: true`。自绘标题栏 + `#w-traffic-lights` 那套按钮样式**已删**——反复折腾的「按钮太靠上」随原生标题栏一并消失 |
> | 菜单栏 | `src-tauri/src/menu.rs`：**系统原生菜单**（2026-12-29 起 8 个菜单，含「窗口」），条目文案取自 `Menu.json`，未实现的项 `set_enabled(false)` 置灰；状态（勾选/可用/最近文件）由前端 `update_menu` 命令同步。菜单项 id 与 `src/App.tsx` 的 `onMenu()` 必须一致，改一边记得改另一边 |
> | ☰ 菜单 | `Megamenu.tsx`、`Titlebar.tsx` **已删**。面板改挂菜单：主题 → 「主题」菜单（单选打勾）、关于／快捷键 → 弹窗（`src/panels.tsx`）、导出／打开／最近使用的文件／打印／偏好设置 → 「文件」菜单 |
> | 布局 | `.typora-content` 与 `#typora-sidebar` 的 top 改成 `var(--inkmark-menubar-h)`（24px），都从菜单栏下面开始 |
>
> 两点说明：
> 1. 第 1、3 节描述的 `#top-titlebar` / `#megamenu-menu-sidebar` 结构**已不再使用**；
>    原文抄来的 Typora CSS 也**不在仓库里了**——`src/typora/` 已在 2026-10-10 的三步许可拆除中整个删除
>    （见 `AGENTS.md` 第 2 节），排版/主题/外壳全部换成自写的 `src/styles/content.css` + `chrome.css` + `theme-*.css`。
>    要参照无缝模式的原版样式，只能去只读参照物 `/mnt/d/Typora/resources/` 里看，**不要再拷进仓库**。
>    下面第 2 节的尺寸表、第 6 节的字体度量仍然有效（那些是实测数值，不依赖那些 CSS 文件）。
> 2. 菜单栏用的是**系统原生菜单**（`src-tauri/src/menu.rs`，`Menu::with_items` + `app.set_menu`），
>    不是 HTML 模拟。Windows 上由 OS 画在非客户区，下拉位置/悬停/键盘导航/加速键全归系统管，
>    和 Typora 一致。**因此窗口必须 `decorations: true`** —— 无边框窗口在 Windows 上不显示菜单栏。
>    （中间曾用 HTML 菜单栏过渡过一版，已删；那版的下拉会因为 `.menubar-item` 缺 `position:relative`
>    而锚到菜单栏最左边，这也是当时用户截图里报的 bug。）
> **参照物**：本机 `/mnt/d/Typora/`（Windows 版 **Typora 1.12.4**，typora.io 官方版，Electron 35.6.0 打包，UI 全是明文）。
>
> ⚠️ **版本判定依据**：看 `resources/package.json`（`"version": "1.12.4"`）与 app.asar，**别信安装目录顶层的 `version` 文件**——那个记的是 Electron 运行时的版本（35.6.0），不是 Typora 的版本号。Typora 官方版本线是 0.9.x → 1.x（stable 频道最新 1.12.x），typora.io 上从来没有 35.x。
> 这是唯一的权威参照，不是截图、不是文档、不是印象。改动 UI 前先来这里对照。
>
> 关键参照文件：
>
> | 文件 | 内容 |
> | --- | --- |
> | `resources/window.html` | 整个窗口外壳的 DOM（386 行，含全部 id/class） |
> | `resources/style/window.css` | 外壳样式（标题栏/侧栏/状态栏尺寸与颜色） |
> | `resources/style/base-control.css` | 控件与 CSS 变量（`--sidebar-width: 270px` 等） |
> | `resources/style/themes/github.css` 等 | 内置主题（5 个：github / newsprint / night / pixyll / whitey） |
> | `resources/style/typora-icon/style.css` | Typora 自己的图标字体（按钮用的 ty-* 图标） |
> | `resources/locales/zh-Hans.lproj/{Menu,Front,Panel}.json` | 简体中文文案（**菜单/面板文案一律照抄这里**） |
> | `resources/appsrc/window/frame.js` | 外壳逻辑（1.6MB 压缩，查细节时才翻） |
> | `resources/conf.default.json` | 全部偏好项默认值 |

## 1. 窗口外壳结构（照抄 `window.html`）


> 2026-12-21 视觉柔和化：结构、尺寸、交互和文案仍以本表为准，仅调整主题配色、圆角、阴影与控件观感；查找面板补了完整排版，深色代码块与源码模式改用主题变量的语法高亮；正文字号按 Typora github 主题基准改为 16px、行高 1.6，代码块与侧栏同步上调一档；状态栏右下角新增独立换行符切换按钮（LF/CRLF，与字数按钮间距 10px、悬浮提示向上弹出），字数面板点击空白或 Esc 收起。

```html
<body class="typora-node native-window">
  <header>
    <div id="toc-dropmenu">…</div>              <!-- 大纲下拉（另一处入口） -->
    <div id="typora-sidebar">…</div>            <!-- 侧边栏：tabs + 内容 + footer -->
    <div id="top-titlebar">…</div>              <!-- 标题栏 -->
    <div id="megamenu-menu-sidebar">…</div>     <!-- ☰ 弹出的菜单面板 -->
  </header>
  <content>
    <div id="md-searchpanel">…</div>            <!-- 查找替换条 -->
    <div id="typora-quick-open">…</div>         <!-- Ctrl+P 快速打开 -->
    <div id="write">…</div>                     <!-- 编辑区 -->
  </content>
  <div id="ty-top-placeholder"></div>
  <footer class="ty-footer">…</footer>          <!-- 状态栏 -->
</body>
```text

注意：**Typora 没有传统菜单栏**（File/Edit/… 那条）。菜单在 `#megamenu-menu-sidebar` 里，由标题栏左上角的 ☰ 展开；macOS 上才走系统菜单栏。

## 2. 尺寸与颜色（来自 `window.css` / `base-control.css`）

| 元素 | 值 |
| --- | --- |
| `#top-titlebar` | `height: 24px`，`position: absolute`，`-webkit-app-region: drag` |
| `.title-text` | `font-size: 12px`，灰色，`padding-top: 4px; padding-right: 10px`，`flex: 1`，溢出省略；未保存标记是右上角 `content: "*"` 伪元素 |
| `#typora-sidebar` | `width: var(--sidebar-width)` = **270px**，`position: fixed`，`left` 过渡 `.3s` |
| `.info-panel-tab`（侧栏 tab） | `width: 84px`，居中，`line-height: 2.4`，`margin-top: 18px`，`opacity: .8` |
| `.ty-footer`（状态栏） | `height: 28px`（窄屏 30px），`font-size: 12px`，`padding: 2px 4px 2px 0`，`border-top: 1px solid #ddd` |
| `#outline-btn`（状态栏里的侧栏开关） | `min-width: 30px`，`opacity: .75`，`color: #555`，`font-size: 13px` |
| `#footer-word-count` | 右对齐，`opacity: .75`，`padding: 0 12px`，`cursor: pointer` |
| 主题变量（github 亮色） | `--side-bar-bg-color: #fafafa`，`--control-text-color: #777`，`--item-hover-bg-color: #E6F0FE`，`--text-color`、`--bg-color` 等见主题文件 |

## 3. 按钮布局（用户明确要求对齐的部分）

### 3.1 标题栏 `#top-titlebar`

```
┌──────────────────────────────────────────────────────────────┐
│ ☰  文件名.md                            ─  □  ✕           │  24px
└──────────────────────────────────────────────────────────────┘
  ↑ #w-menu-btn（三条杠）                    ↑ #w-traffic-lights
    #title-text（12px 灰）                     #w-min / #w-max / #w-restore / #w-close
```text
- 左：`#w-titlebar-left` = `#w-menu-btn`（Typora 特有：3 个 `<span class="ty-menu-btn-area-sub">` 组成的三条杠）+ `#title-text`
- 右：`#w-traffic-lights` = 最小化 / 最大化（`#w-max`，最大化后变 `#w-restore`）/ 关闭
- 额外按钮（Windows 上默认不显示）：`#w-full`（全屏）、`#w-pin`/`#w-unpin`（置顶）
- **没有**大纲按钮、**没有**源码按钮 —— 那些在状态栏和菜单里

### 3.2 状态栏 `footer.ty-footer`

```
┌──────────────────────────────────────────────────────────────┐
│ ◉❯   退出源代码模式                     12 词 ⌄            │  28px
└──────────────────────────────────────────────────────────────┘
  ↑ #outline-btn：侧边栏开关（圆圈 + 箭头，三态图标）   ↑ #footer-word-count：点击展开统计面板
  ↑ #toggle-sourceview-btn：仅源码模式显示
  ↑ #toggle-focus-mode-btn / #toggle-typewriter-mode-btn：隐藏，窄屏时通过 #footer-more-btn 展开
    #footer-word-count-info 展开内容：分钟 / 行 / 词 / 字符（总计 + 选中部分）
```text
中文文案（`Panel.json`）：字数统计 / 分钟 / 行 / 词 / 字符 / 总计 / 选中部分。

> **inkmark 扩展**：左下角侧栏开关旁额外显示当前文件「目录 + 文件名」`#footer-folder-location`（文件夹图标 + 目录 + 文件名，点击打开目录；未保存文档不显示）；右下角顺序为 `N 词`、`LF/CRLF`、`字符集`（字符集最右，菜单切换 UTF-8 / UTF-8 BOM / GB18030，保存时按所选字符集写盘，与换行符同一套悬浮提示）；不改变 Typora 原生状态栏的高度与配色，窄屏下路径尾部省略。

### 3.3 ☰ 菜单面板 `#megamenu-menu-sidebar`

顺序照抄，中间三条分隔线：

```
新建 / 打开 / 保存（已保存） / 另存为
────
导出 / 打印
────
主题 / 偏好设置 / 关于
────
关闭
```text
- 每项左侧是 Font Awesome 图标（`fa-file-o` / `fa-folder-open-o` / `fa-save` / `fa-check-circle-o` / `fa-paste` / `fa-share-square-o` / `fa-print` / `fa-magic` / `fa-cog` / `fa-question-circle` / `fa-power-off`）
- 面板顶部有 `#megamenu-back-btn`（返回箭头）+ 标题，子面板（主题/偏好设置）从右侧推入
- 文案来自 `Menu.json`：新建 / 打开 / 保存 / 已保存 / 另存为 / 导出 / 打印 / 主题 / 偏好设置 / 关于 / 关闭

### 3.4 侧边栏 `#typora-sidebar`

Tab（`info-panel-tab`）：inkmark 只保留左边「文件」「大纲」两个（原「查找」tab 已并入文件栏；打开文件夹后搜索框显示在文件列上方）。

```
┌────────────────────────────┐
│ 文件      大纲              │  .info-panel-tab 84px
├────────────────────────────┤
│ [搜索当前文件夹]（仅开文件夹）│
│  内容：文件树 / 大纲         │  #sidebar-content
│                            │
├────────────────────────────┤
│                            │
└────────────────────────────┘
```text
- inkmark 已移除底部 footer（`#sidebar-new-file-btn` 新建 + 与 `#sidebar-files-menu`）；打开文件夹入口在「文件」空栏与原生菜单「文件 → 打开文件夹」
- 文件栏内嵌搜索框（仅打开文件夹后显示）；侧栏/正文滚动条 6px、无上下箭头
- inkmark 空态：各栏为空不显示占位提示；未打开文件夹时文件栏显示「打开文件夹…」入口（.sidebar-open-folder）；仅加载中与搜索截断保留提示；文件树条目 14px；YAML front matter 渲染为灰色等宽 `pre.md-meta-block`（同 Typora）
- 侧栏可拖拽调宽：`#typora-sidebar-resizer`

## 4. 当前 inkmark 的差距

> ⚠️ 本表是首次对齐前的历史快照（2026-10-09 前）。表中「要做」列全部已落地（原生菜单、状态栏、侧栏 tab、主题、查找替换、快速打开等），
> 当前真实进度看 `docs/ROADMAP.md`。保留此表是为了对齐细节的出处。

| 区域 | Typora | inkmark 现状 | 要做 |
| --- | --- | --- | --- |
| 标题栏 | 24px，☰ + 12px 灰标题 + 最小化/最大化/关闭 | 40px 自绘栏，☰ + 居中标题 + 大纲按钮 + 窗口按钮 | 改成 Typora 结构/尺寸，**去掉标题栏里的大纲按钮** |
| 菜单 | ☰ 展开左侧滑入面板（11 项 + 3 分隔线） | ☰ 展开小下拉（新建/打开/大纲/源码模式/自动保存/最近文件） | 换成 Typora 面板结构与文案 |
| 状态栏 | 28px，左：侧栏开关 + 源码模式提示；右：`N 词` + 可展开统计 | 左：`N 字`；右：`N 字符 · N 行 · 模式` | 按 Typora 重排，统计进展开面板 |
| 侧边栏 | 270px，文件/大纲/查找 三 tab + footer | 只有常驻大纲面板（无 tab、无 footer） | 加 tab 骨架与 footer |
| 图标 | Typora 自带图标字体 + Font Awesome 4.1 | 手写内联 SVG | 先用手写 SVG 对齐形状，图标字体另议 |
| 主题 | 5 个内置主题 + 用户主题 | **2 个自写主题（浅色/深色）+ 用户主题** | 已做；数量比 Typora 少是因为它那 5 套是专有资源（不能公开分发），改成了自写 |
| 查找替换 | 顶部 `#md-searchpanel` + 侧栏全局搜索 | 无 | 二期 |
| 快速打开 | `Ctrl+P` 面板 | 无 | 二期 |

## 5. 迭代顺序（每步都保持可用）

> ⚠️ **本节第 1 条的「自绘外壳」已被本文顶部「方向变更」取代**（改成系统原生标题栏 + 原生菜单栏，
> 那个 ☰ 菜单已经删了）。第 2 条及以后仍然有效：侧边栏、菜单功能、编辑区功能都已落地，
> 当前真实进度看 `docs/ROADMAP.md` 的「M4+ — 已完成」。

1. ✅ **窗口外壳（2026-10-09 完成）**：标题栏（24px + 三条杠 + 12px 灰标题 + 窗口按钮）、状态栏（28px + 左侧栏开关 + 右字数面板）、☰ 菜单面板（240px 左滑、条目顺序/文案/图标与参照一致，未实现项禁用）。侧边栏骨架（270px + 文件/大纲/查找 tab + footer）一并做了。
   实测已对齐：标题栏 24px / 标题 12px 灰 / 标题栏内图标 4 个（无大纲·源码按钮）/ 状态栏 28px / 侧栏 270px #fafafa / tab 84px / 菜单面板 240px / 状态栏字数在右侧且为「N 词」
   本轮未做/偏离：图标是手写 SVG 近似（未用 Typora 图标字体）；侧栏不能拖宽（`#typora-sidebar-resizer`）；菜单子面板没有右侧内容区（`.megamenu-content`）；查找 tab、文件树内容未实现（文件 tab 暂以最近文件代替）
2. ◐ **侧边栏补完（2026-10-09 做了大半）**：
   - ✅ 文件树：`read_dir_tree`（Rust，一层懒加载、文件夹在前、自然排序（Typora 默认「自然排序」）、隐藏项与不支持的类型过滤）、展开/折叠再读一层、点击文件打开；**打开文件时父文件夹自动加载**（同 Typora）；DOM 结构照 `file-library-node` 模板（data-path/data-has-sub/file-node-open-state/file-node-icon/file-node-title/file-node-children）
   - ✅ 侧栏菜单 `#sidebar-files-menu`：操作 / 新建文件 / 打开文件夹… / 在文件管理器中显示（opener 插件 revealItemInDir）/ 刷新 / 排序（自然排序升序，暂只读展示）
   - ✅ 拖宽：`#typora-sidebar-resizer`，170–480px，localStorage 持久化
   - ✅ File → 打开文件夹：`openFolderDialog`（directory: true）
   - ❌ 全局搜索（侧栏查找 tab）：未实现，tab 里是「全局搜索未实现」占位
   - ❌ 排序切换（按名称/日期/创建）、新建文件/文件夹（落盘）、重命名/删除：未实现
3. **菜单功能补齐**：主题列表、偏好设置面板（完整项）、导出、打印、关于
4. ◐ **编辑区功能（2026-10-10 补齐了图表）**：查找替换（`#md-searchpanel`）、快速打开（Ctrl+P）、专注模式、打字机模式、数学公式、mermaid 均已通；**本轮补上 ` ```flow ` 与 ` ```sequence ` 两种围栏**——渲染用 npm 包 `flowchart.js` + `@rokt33r/js-sequence-diagrams`（原先拷进来的 Typora `diagram.min.js` 已在许可拆除中删除，见第 8 节）。剩余：脚注、目录（front matter 已于 2026-12-23 渲染成 `pre.md-meta-block`）
5. **主题系统**：按 `style/themes/` 逐套还原

## 6. 样式：数值照 Typora，CSS 自写（2026-10-09 拷贝 → 2026-10-10 拆除）

**这一节的来历**：2026-10-09 用户要求"严格按照 Typora 的样式"，当时确实把 Typora 的样式表
（`base.css` / `base-control.css` / `window.css` / `megamenu.css` / `codemirror.css` / `themes/github.css`）
整批拷进了 `src/typora/`。**2026-10-10 那批专有资源已全部删除**（见第 8 节），现在的是自写版本：

| 现在在哪 | 对应 Typora 的哪部分 |
| --- | --- |
| `src/styles/content.css` | `base.css` 的内容层排版（`#write` 下的标题/段落/列表/表格/代码块/公式/图表/打印） |
| `src/styles/theme-github.css` / `theme-night.css` | `themes/github.css`、`night/*`：CSS 变量契约 + 排版色值 |
| `src/styles/chrome.css` | `base-control.css` + `window.css` 的外壳（侧栏 / tab / 文件树 / 状态栏 / 下拉菜单 / 搜索输入框） |

**数值来源没变**：下面的度量、色值都是实测 Typora 得来的，只是那份文件不在仓库里了。
要查原版规则去只读参照物 `/mnt/d/Typora/resources/`，**不要再拷进来**。

配套改动（都是照 Typora 的定位模型，至今有效）：
- 编辑区根挂 **`id="write"`**（`<div id="write"><Milkdown/></div>`）——排版全部挂在 `#write` 上，实测 max-width 860px / margin 0 auto / padding 30px 全部来自主题原值
- 根元素带 Typora 的 body 状态类：`typora-node` / `no-collapse-outline` / **`pin-outline`**（不加它侧栏不显示！显示条件是 `.typora-node.pin-outline:not(.megamenu-opened):not(.typora-sourceview-on) #typora-sidebar`）/ **`show-footer`**（不加状态栏 display:none）/ `megamenu-opened` / `typora-sourceview-on` / `active-tab-*`
- **不要带 `native-window`**：那条规则会 `#top-titlebar{display:none}`（Typora 的 native-window 模式是系统标题栏）
- App.css 里不写排版，只留：`:root`（把我们的变量**别名到主题 CSS 变量契约**，主题切换自动跟随）、`.typora-content`/`.ty-header`（Typora 的 `content` 元素选择器搬到 class 上，因为 React 的 JSX 类型不认 `<content>` 标签）、错误条、弹窗、任务勾选框、代码块组件工具条、`.source-editor`

实测对齐（探针量 computed style/rect）：标题栏 x=270 宽 930 高 24；状态栏 x=270 高 30 fixed 底部；侧栏 270px #fafafa fixed；content absolute top0 bottom25px；`#write` max-width 860px；`--sidebar-width:270px`、`--side-bar-bg-color:#fafafa`、`--text-color:#333`、html 16px（**这是浅色主题自己的规则，是正确值**，别拿 14px 的基础默认值去"修"它）。

## 6.5 渲染一致性（2026-10-09 实测审计）

用户反馈「打开 md 的解析布局和 Typora 差很多」。实测方法：探针量样例文档（标题/段落/列表/引用/表格/代码块/任务列表/分割线/图片）每个元素的 computed style，对照 github.css/base.css 的原值。

**已经一致的**（主题 CSS 直接生效）：body（Open Sans 16px/行高1.6/#333）、h1（36px/700/16px 边距）、段落、列表（padding-left 30px）、blockquote（#777 + 4px #dfe2e9 左边线 + 0 15px）、表格（collapse/th 700/6px 13px）、行内代码（#f3f4f4/0.9em）。

**当时不一致、已修**：
- 偏好设置弹窗（2026-10-12）：许可拆除时把 `#theme-preview-grid` / `.theme-preview-div` / `.theme-preview-content` 的样式一起删了，
  三个主题预览退化成 680px 宽、上下堆叠的巨大 iframe；已补回 150×200 横排卡片（选中描边 + 勾选角标），
  并统一弹窗内边距、分区标题/行距/复选框网格，关闭按钮固定在弹窗右上角（内容滚动时不跟着滚走）
- `hr`：实测 `border-top:0`（被 Milkdown 的 prosemirror 样式盖掉），照抄 github.css 原值 `height:2px; background:#e7e7e7; border:0 none; box-sizing:content-box`
- 代码块：主题的 `.md-fences` 四条规则（1px #e7eaed 边框、#f8f8f8 底、圆角 3px、0.9em、上下边距 15px/8px-6px）落不到我们的 `.milkdown-code-block` 上，已按原值补到组件容器

**剩余的结构性差异**（要动 DOM/组件才对齐）：
- `.md-focus`（2026-10-12 补齐）：`focusPlugin` 在块节点上挂 `md-focus`/`md-focus-container` 类，样式侧现在有两处——
  ① 专注模式的压暗在 `App.css` 的「专注模式（F8）」一段（许可拆除时漏搬过一次，见 `AGENTS.md` 6.5.20）；
  ② **标题层级角标**在 `content.css` 的「标题层级角标」一段：`h3~h6.md-focus::before` 在左边距写 `h3`/`h4`/`h5`/`h6`
  （原版度量 `left:-1.642857143rem`、9px、1px 边框、圆角 3px，h5/h6 `top:0`，列表里的标题 `opacity:0`）。
  **h1/h2 原版就不标**（字号差一眼认得出），别当缺失补。前提是 `h1~h6{position:relative}`，颜色读 `--heading-char-color`
- 任务列表：Typora 是 `.md-task-list-item > input { margin-left:-1.3em }`（input 在文字流里）；我们是装饰器 + 绝对定位（视觉位置已对齐，机制不同）
- 图片：Typora 是 `.md-image > .md-meta`（图片 alt 编辑框）；我们是裸 `<img>`
- front matter（YAML）：Typora 渲染成 `pre.md-meta-block`；我们同样渲染成 `pre.md-meta-block`（等宽灰块，保存原样写回；源码模式可改）
- `.md-toc` / `.md-tag` / `.md-lang`：TOC 标签等我们尚无对应功能
- 代码块里的 CodeMirror 字体/行高：主题假定它继承 .md-fences，需要逐项核

**教训**：`.md-*` 这类规则要**按状态类写、颜色一律走 CSS 变量**（如专注模式的压暗用 `--blur-text-color`），
这样换主题（Night/自写的用户主题）时同一条规则自动跟着调色板走；所以给 Milkdown 节点补 Typora 的类名（如 md-focus 已经是）是长期正解，
但**别在 App.css 里堆主题特定的补丁**（写死色值的那种）。

## 6.6 两个「点击无反应」级别的坑

**① 大纲点击跳转失效（2026-10-10 修）**：大纲跳转的选择器还查着 `.editor-container h1…`，
但经典模式重构后那个容器已经不存在（编辑区直接在 `.typora-content` 的 `#write` 里）——
`querySelectorAll` 返回空、点击就是没反应。改用 `#write h1…`（Typora 的内容根，跨外壳重构稳定）。
探针加了回归断言：点大纲最后一项正文必须滚动。

**② 一个吞掉 500 行 CSS 的大坑**：

App.css 里曾有一个**重复的 `.modal button:first-child:hover {`**（脚本批量替换留下的），
它把后面约 500 行规则全部吞进未闭合块里——搜索面板 display、modal 按钮、代码块工具条、
任务勾选框、hr 全部静默失效，外表就是「整体 UI 乱、和 Typora 不一样」。
**教训：批量改 CSS 后必须配平大括号**（数 `{` 和 `}` 的深度差应为 0），
写个 5 行的检查脚本，或者改完跑一次 `npm run build`（lightningcss 会报嵌套警告）。

## 7. 规矩

- 文案一律查 `/mnt/d/Typora/resources/locales/zh-Hans.lproj/*.json`，不要自己意译（例：状态栏是「N 词」不是「N 字」；打开文件夹入口用「打开文件夹…」；侧栏空态不显示占位提示）
- 尺寸/颜色一律照本文件的实测表（§2、§6）取值，写进 `src/styles/`；**不要再从 `/mnt/d/Typora/resources/` 往仓库里拷 CSS**，也不要在 App.css 里给像素值覆盖
- 功能没实现的菜单项**禁用 + 标注未实现**，不要做成点了没反应的假按钮
- 图标按 Typora 的形状手写 SVG；**不要引入它的图标字体**（专有资源，许可拆除时已经清掉了）

## 8. 许可：第三方专有资源已拆除（项目以闭源形式公开提供）

`src/typora/` 里的 Typora 专有资源（CSS ~190KB、字体 ~500KB、图表库 `diagram.min.js` ~208KB）
已在 2026-10-10 分三步全部换成自写代码或 npm 合规依赖，目录已删除（过程见提交记录，纪律见 `AGENTS.md` 第 2 节）。
**现在这个仓库可以公开/分发，项目以闭源形式公开提供并保留所有权利（仓库不附 LICENSE 文件）。**

长期约束（否则会把红线重新引进来）：
- `/mnt/d/Typora/resources/` 只当**只读参照物**（查文案、量度量），文件不要往仓库里拷
- 依赖只用 npm 上有开源许可证的包；新增可视化库先确认许可
- 自写的 CSS 里如果要沿用 Typora 的具体数值，那是"度量"（不受版权保护的事实性数值），可以；**成段抄它的选择器和规则文本不行**

## 2026-12-29 菜单/功能补齐（除帮助与更多主题）
- ~~新增「窗口」顶级菜单（最小化/缩放/前置全部窗口）~~（2026-12-30 按要求移除，回到七个顶层菜单；新建窗口仍在 文件 → 新建窗口 / Ctrl+Shift+N）
- 文件菜单：创建副本、重命名…、恢复（重新载入已保存版本/历史版本…）、固定/取消固定当前文件/目录
- 侧栏文件树：新建文件/文件夹（顶部按钮 + 右键菜单）
- 源码/分栏模式解除编辑与导出限制（格式/段落命令、HTML/PDF/图片导出、替换串按 Markdown 重新解析）
- ~~拼写检查：学习/忘记当前词、编辑自定义词典~~（2026-12-30 移除：浏览器原生拼写检查不读词典，属假入口）
- 导出：Pandoc 额外参数与 --standalone
- 偏好设置：新增「安全」分类（外部链接确认、开发者工具开关；~~内联 HTML 开关~~ 2026-12-30 移除：解析层不渲染内联 HTML）；用户主题 CSS 目录热加载
- 开发者工具（2026-12-30 改为真实现，2027-01-01 移到右侧）：视图 → 开发者工具 / Shift+F12 在**右侧停靠面板**打开内嵌 Eruda 面板（Console/Elements/Network/Sources/Resources/Info；正文/标签栏右侧让位；再选或点 ✕ 收起），不再调原生 WebView 弹窗，也不占左侧栏 tab
- 图片缩放（`![alt](src =WxH)` / `=W` / `=xH`、调整大小弹窗）与 Markdown↔HTML 图片语法互转已做
- 内置 HTTP 图床已做（偏好设置 → 图像 → 上传方式）；已知未做：内联 HTML 不渲染（始终按源码文本显示）、拼写自定义词典/语法检查无实现
- 注意：上方 2026-12-24/25 段落里「七个菜单」「分栏模式编辑/格式/导出菜单禁用」是当时状态；2026-12-29 曾为八菜单（含「窗口」）、源码/分栏可编辑与导出（仅 WYSIWYG 专属命令在源码/分栏下禁用）；2026-12-30 起回到七个菜单且移除假开关
