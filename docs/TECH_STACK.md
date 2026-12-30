# 技术选型文档

> 项目代号：inkmark
> 版本：v0.1
> 日期：2026-10-08

## 1. 总体架构

```text
┌─────────────────────────────────────────┐
│  Web 前端（WebView 渲染）                │
│  React 19 + Vite + TypeScript           │
│  ├─ Milkdown（ProseMirror WYSIWYG 编辑） │
│  ├─ 大纲 / 状态栏 / 对话框等 UI 组件      │
│  └─ 主题系统（CSS 变量）                 │
├──────────── Tauri IPC ──────────────────┤
│  Rust 后端（系统层）                     │
│  ├─ 文件读写（原子保存）                 │
│  ├─ 文件/目录操作、最近文件              │
│  ├─ 原生菜单、文件对话框                 │
│  └─ 图片落盘（粘贴图片 → assets/）       │
└─────────────────────────────────────────┘
```

## 2. 核心选型及论证

### 2.1 桌面壳：Tauri 2（而非 Electron）

| | Tauri 2 | Electron |
| --- | --- | --- |
| 包体 | ~5–10MB | ~100–150MB |
| 内存占用 | 低（系统 WebView） | 高（自带 Chromium） |
| 后端语言 | Rust（安全、快） | Node.js |
| Linux 依赖 | webkit2gtk | 无额外依赖 |

选 Tauri 的决定性理由：自用产品不需要 Electron 的跨平台一致性，而性能是本项目「超越 Typora」的核心目标之一。代价是 Linux 上需要安装 webkit2gtk 系统依赖（当前机器缺失，见开发计划）。

### 2.2 编辑器：Milkdown（基于 ProseMirror）

**为什么不自己写渲染引擎 / 为什么不 Fork MarkText**：WYSIWYG Markdown 的难点（光标管理、IME、事务、schema 设计）全部由 ProseMirror 解决，它是 Typora 同类体验的事实标准底座，且文档质量高。

**Milkdown vs 裸 ProseMirror vs TipTap**：

| | Milkdown | 裸 ProseMirror | TipTap |
| --- | --- | --- | --- |
| 开箱 WYSIWYG Markdown | ✅（preset-commonmark 等） | ❌ 全部手写 schema/规则 | ⚠️ 偏富文本，md 语义弱 |
| Markdown 序列化 | ✅ 内置（remark） | 手写 | 需扩展 |
| 插件机制 | ✅ Composable 插件 | ✅ | ✅ |
| 定制难度 | 中 | 高 | 低 |

选 Milkdown：既保留了 ProseMirror 的全部能力，又省掉 schema 与 md 序列化两大块工作量。若后期遇到不可逾越的限制，可退回裸 ProseMirror（Milkdown 本身是薄封装，迁移成本可控）。

**版本锁定**：Milkdown 7.x（当前稳定大版本）。

### 2.3 前端框架：React 19 + TypeScript

文件树、大纲、对话框、设置面板等 UI 组件用 React 开发效率最高。Milkdown 与框架无耦合，仅在 React 组件中挂载。

### 2.4 其他依赖

| 用途 | 选择 | 说明 |
| --- | --- | --- |
| Markdown 解析 | remark（Milkdown 内置） | 不额外引入 markdown-it |
| 代码块高亮 | CodeMirror 6 的 `@codemirror/language-data` | 在代码块内编辑 + 懒加载 143 种语言；早期计划里的 prism.js 预览面板实测会让代码块失去编辑态，已弃用 |
| Markdown 渲染次要工具 | html2canvas-pro | 只用于「导出图片」，动态 import 不进主包；兼容 color-mix()/color() 计算值（旧 html2canvas 1.4 会抛错） |
| 构建 | Vite 8 | Tauri 官方推荐模板 |
| 图标 | 手写内联 SVG | 不引图标库（Typora 那边是它的图标字体；要不要引入待评估，见 parity 文档第 7 节） |
| 状态 | React 内置（useState/useRef/useContext） | 不引 Redux/Zustand |

### 2.5 前后端职责边界（关键设计）

**原则：一切文件 I/O 走 Rust，前端不碰 Node fs。**

Tauri 命令（Rust `#[tauri::command]`）：

```text
read_file(path) -> { content, mtime }
write_file(path, content) -> { mtime }   // 原子写：tmp + rename
open_file_dialog() -> path | null
reveal_in_file_manager(path)
stat_recent_files() -> RecentFile[]
push_recent_file(path)
read_dir_tree(root) -> FileNode[]        // 二期文件树
```

**保存流程（防丢数据）**：
1. 前端从 Milkdown 拿到 markdown 字符串
2. 调 `write_file`，Rust 端写 `<file>.tmp` → fsync → rename 覆盖
3. 返回新 mtime，前端记录用于「文件被外部修改」检测

**外部修改检测**：获得窗口焦点时对比 mtime，不一致则弹窗询问（重新加载 / 保留本地）——同 Typora 行为。

## 3. 关键技术难点的预研方案

### 3.1 中文 IME（最高风险项）

- Milkdown/ProseMirror 对 composition 事件的处理已较成熟，但需在中文环境下逐场景回归：词组输入、候选词删除、编辑器中间位置输入、列表内输入。
- 开发期间始终开着 IME 测试；发现回归立即提 issue/绕过，不留到后期。

### 3.2 大文档性能

- ~~MVP 阶段不做虚拟化，先实测 1MB 文档的基线表现。~~ 已实测并修掉三个每键 O(n) 热点（2026-10-10）：
  1. **每键全量序列化**：`listenerCtx.markdownUpdated` 每键全量序列化 markdown → 改为 `changeNotifyPlugin`（O(1) docChanged 通知）+ 去抖序列化（>200KB 文档 800ms、否则 250ms）。等不了去抖的路径（保存/关窗/切模式/未保存守卫/外部变更检查）一律先 `freshMarkdown()` 立即序列化 flush 再判断，否则去抖窗口内的输入会被漏判（丢数据）。
  2. **focusPlugin 全量 node decoration**：给每个顶层块挂 `md-end-block` 让 ProseMirror 每键重建整棵 ViewDesc → 专注模式关着时只给当前块挂 `md-focus`（1 个 decoration，标题 H1~H6 角标不受影响）。
  3. **taskCheckbox 全量重建装饰集**：widget key 带位置导致文档前部打字时后面所有 checkbox DOM 全毁重建 → 改为 state field + `DecorationSet.map` 增量映射，只重扫变更区间。
  实测（746KB 文档、同机同探针 `node scripts/ui-probe/perf.cjs 30`）：3922ms/键 → ~220ms/键（~17 倍）。
- **实测分解（2026-10-10，750KB / 88K 字符对照）**：固定开销 ~2ms/键（CDP 输入派发 + 浏览器事件，
  用 493 字符小文档量得），其余随文档规模近似线性增长（88K 字符 20ms/键 → 750K 字符 200ms/键）。
  CPU profile 显示这 200ms 里 **81% 是浏览器内部（`(program)`：布局/绘制），我们的 JS 只占 18%**。
- **所以「Muya 式 partialRender」不搬到 ProseMirror**：Muya（MarkText 自研引擎）用
  `partialRender(blocks, startKey, endKey)` 只重渲受影响的块，解决的是**更新路径**；
  但瓶颈是**浏览器对整篇大 DOM 的重排**，那和更新路径无关 —— Muya 也是同一套 DOM 布局，
  换引擎解决不了。ProseMirror 侧能做的增量优化我们已经做完（去抖序列化 + 两个装饰插件改增量映射）。
- **2026-12-29 更新**：`content-visibility: auto` 现仅用于 >120k 字符的大文档顶层块（小文档不启用以避免滚动条/查找副作用），实测收益仍有限；新增真正的**重块懒渲染**（`src/editor/lazyRender.ts`，共享 IntersectionObserver）：大文档（>50k 字符）的块级公式与 mermaid/flow/sequence 图表仅在靠近视口时挂载 KaTeX/SVG DOM（占位 `inkmark-lazy-block`），Milkdown 代码块本身也会按视口懒初始化/卸载 CodeMirror；图片 `loading=lazy`。普通顶层段落/标题仍由 ProseMirror 完整持有 DOM（社区无成熟虚拟化方案）。
- 当前成绩：750KB ~200ms/键，优于 Typora 同机记录的 1MB 650ms（约 3 倍）。再要快得上块级虚拟化
  （社区没有成熟的 ProseMirror 方案），属重写级改动，不做。

### 3.3 粘贴图片

- 前端监听 paste 事件拦截 image blob → IPC 传二进制给 Rust → 写入当前文件同目录 `./assets/`（带时间戳文件名）→ 前端插入相对路径。
- 复制到非保存中的文件（新文档未保存）时暂存内存，首次保存时统一落盘。

### 3.4.1 扩展语法的分层与单测（2026-10-10）

- `syntaxRemark.ts`（remark/mdast 层，**不 import katex/mermaid/CSS/milkdown**）+ `syntaxExtensions.ts`（界面/渲染层）。
  拆开是为了能被单测直接跑：`test/parse.test.ts` 用 node 内置 runner（`npm test`，零新增依赖），
  走的是 `syntaxRemarkPlugins()` —— 线上完全同一条注册路径，避免「测试跑副本」的漂移。
- 单测锁：高亮/上下标/公式的 parse + stringify round-trip、受控 GFM（单波浪线/autoLink 开关）、字面 `~`/`^` 不误配、幂等。
- **单测第一天就抓出两个真 bug**（都在 `splitSubSup`）：① 护栏写成 `if (!pattern.source)`，
  但 `new RegExp('').source === '(?:)'`（真值）→ 两个开关都关时会把每个 text 节点切成一堆空 superscript；
  ② 靠 `m[1] != null` 猜类型 → 只开上标时 `^x^` 被误判成 subscript，App 里会整篇解析失败。均已修。

### 3.5.1 导出 HTML（公式与图表要渲进文件里）

- 序列化（`DOMSerializer`）出来的是**结构**：公式只剩 `data-value` 空壳、图表（装饰器）根本不在文档里。
  所以导出前跑 `src/export.ts` 的 `renderExportBody()`：DOMParser 解析 body → 就地替换
  `.math-inline/.math-block`（KaTeX）与 `pre[data-language=mermaid|flow|sequence]`（渲成 SVG）→ 取回 HTML。
- 图表渲染复用 `syntaxExtensions.ts` 导出的 `renderMermaidSvg()` / `renderFenceSvg()` ——
  **和实时预览同一套实现**，不复制一份（两处漂移是这类功能最常见的坑）。
- 内联 KaTeX CSS（`katex/dist/katex.css?inline`）做成单文件；字体文件不在旁边会回退系统字体（MarkText 同样限制）。
- 思路来源：MarkText `muya/lib/utils/exportHtml.js`（它 markdown→marked 重渲一遍再渲图，我们只做后半段）。

### 3.5.2 原生导出 PDF（三平台无对话框）

- Windows：WebView2 `ICoreWebView2_7::PrintToPdf`（无页眉页脚）；有页眉页脚时用 CDP `Page.printToPDF` 的 `headerTemplate/footerTemplate`，失败回退原生默认页眉页脚。
- Linux：WebKitGTK `PrintOperation` + GTK「Print to File」虚拟打印机（`gtk::PrintSettings` 的 `output-uri`/`output-file-format=pdf`、`gtk::PaperSize::new_custom`、PageSetup 毫米边距），`print()` 异步执行到临时文件。
- macOS：`WKWebView.printOperationWithPrintInfo` + `NSPrintInfo`（`NSPrintSaveJob` + `NSPrintJobSavingURL`，关掉打印/进度面板后 `runOperation` 直接存 PDF）。
- Linux/macOS 页眉页脚：WebKit 无 Chromium 模板能力，用 `printpdf`（`text_layout` 子集化嵌入系统 CJK 字体）生成 N 页 overlay，`lopdf` 把每页作为 Form XObject 叠到每页内容上（`merge_pdf_overlay`）。
- 依赖仅在 Linux/macOS target 下引入（`gtk`/`webkit2gtk` + `printpdf`/`lopdf`；macOS 另加 `objc2*`），许可检查均通过。

### 3.5.2 外部改动监听（Rust `notify`）

- MarkText 用 chokidar 常驻监听；Tauri 里的对应物是 Rust 的 `notify`（代码不能直接搬，方案照它的来）。
- `watch_file` 只监听**当前打开文件所在的目录**（非递归）再按文件名过滤 —— 直接 watch 文件在部分平台不可靠
  （编辑器保存常用 rename 覆盖，inode 会变）。同一时刻只保留一个 watcher，换文件即替换（旧 watcher drop 即停）。
- 事件走 `inkmark://file-changed`；前端**复用「窗口聚焦时检查」那套逻辑**（mtime 比较 → 干净就自动跟进，
  本地有改动就弹冲突），窗口聚焦复查保留做兜底。
- **自写文件必须排除**：我们保存后 fs 事件常早于「记下新 mtime」到达，不排除会被误判成外部修改 →
  写盘时打时间戳，1.5 秒内的事件忽略。
- 多标签：只监听当前 tab 的文件，切 tab 时重挂并补查一次 mtime（补上在别的 tab 期间发生的改动）。

### 3.5.3 导入（Pandoc 反向）

- `import_pandoc(format, source)`：`pandoc -f <format> -t gfm <源文件>` 取 stdout 的 markdown。
  **必须传路径**（docx/epub 是压缩包，走不了 stdin）；`PANDOC_MISSING` 与导出共用同一套提示文案。
- 前端流程同 Typora：选源文件 → 转换 → 存成 .md（默认放源文件旁边、同名）→ 打开。
- 支持 Word (.docx) / LaTeX (.tex) / HTML / EPUB 四种（Typora 的导入列表更长，加格式只需在 menu.rs 加一项）。

### 3.4 源码模式切换

- WYSIWYG ↔ 源码共用同一 ProseMirror 实例难度大；MVP 采用「切换时序列化 → 挂 CodeMirror 6 → 退出时重新解析」的朴素方案，保证正确性优先。

### 3.5 图表（mermaid / flow / sequence）

- 三个库都走 npm（**不再从 Typora 拷 `diagram.min.js`** —— 那是专有分发物，公开不了）：
  `mermaid`（`initialize` 照 Typora 的 diagram/css/mermaid.css：default 主题、curve linear）、
  `flowchart.js`、`@rokt33r/js-sequence-diagrams`（上游 MIT / BSD-2）。
- **js-sequence 的坑**：它的 dist 是老式 bundle，直接用全局 `_`(underscore) 与 `Raphael`（包声明了依赖却没 require）
  → 必须**先挂全局、再动态 import**。静态 import 会被提升到模块顶部求值，那时全局还没设，
  报 `_ is not defined` 且模块图报错会让整个编辑器挂不上（踩过，探针有断言守着）。
- ```flow / ```sequence / ```mermaid 三种围栏都在代码块下方渲染图（widget 装饰器），代码保留可编辑；
  点图进代码编辑（NodeSelection，同 Typora 的「点击进入编辑」）。
- 性能：装饰集是 state field 增量映射，widget key 按内容哈希 —— 没改的块 SVG DOM 复用，改了一个块只重渲一张图。
- **mermaid 的 SVG 不能只按 image/svg+xml 解析**：标签里有 `<br>` 时 mermaid 走 htmlLabels，输出 HTML 写法（`<br>` 不闭合），
  严格 XML 解析报 tag mismatch，所有带换行的图都退化成源码。正解：XML 失败按 text/html 再解析一次取 `<svg>`，入文档前摘掉 `<script>`
  （`syntaxExtensions.ts` 的 `parseDiagramSvg`）。
- **任何提前 return 的分支都要撤自己的定时器**：渲染有 4 秒看门狗（超时在原地写诊断文字），
  解析失败的分支若直接 return 不撤看门狗，用户看到的永远是「渲染超时」，真因被盖掉。
- flowchart.js 的 API 是 `flowchart.parse(code).drawSVG(el)`，不是 `new Chart`；序列图是 `Diagram.parse(code)`。

## 4. 项目目录结构

> 实际的目录与文件职责见 **`AGENTS.md` 第 3 节**（那张表跟代码同步维护）；这里只列顶层：

```text
inkmark/
├── AGENTS.md                # 项目记忆（约定 / 坑 / 当前状态）—— 会话开始先读它
├── docs/                    # 文档集：PRD / ROADMAP / TECH_STACK / TYPORA_PARITY / REGRESSION / BUILD
├── src/                     # 前端：App.tsx 状态中枢 + editor/ + ipc/ + 各面板组件
├── src-tauri/               # Rust：src/lib.rs（文件 IO 等命令）+ src/menu.rs（原生菜单）
├── src/styles/              # 自写的 CSS：content.css（排版）+ chrome.css（外壳）+ theme-*.css（主题）
├── index.html
├── package.json
└── tsconfig.json
```

（早期计划里写的 `editor/milkdownInstance.ts`、`components/`、`styles/`、`src-tauri/src/commands/` 这些**从未按那个结构落地**，已删掉以免误导。）
