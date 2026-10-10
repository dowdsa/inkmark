# 技术选型文档

> 项目代号：inkmark
> 版本：v0.1
> 日期：2026-10-08

## 1. 总体架构

```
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
|---|---|---|
| 包体 | ~5–10MB | ~100–150MB |
| 内存占用 | 低（系统 WebView） | 高（自带 Chromium） |
| 后端语言 | Rust（安全、快） | Node.js |
| Linux 依赖 | webkit2gtk | 无额外依赖 |

选 Tauri 的决定性理由：自用产品不需要 Electron 的跨平台一致性，而性能是本项目「超越 Typora」的核心目标之一。代价是 Linux 上需要安装 webkit2gtk 系统依赖（当前机器缺失，见开发计划）。

### 2.2 编辑器：Milkdown（基于 ProseMirror）

**为什么不自己写渲染引擎 / 为什么不 Fork MarkText**：WYSIWYG Markdown 的难点（光标管理、IME、事务、schema 设计）全部由 ProseMirror 解决，它是 Typora 同类体验的事实标准底座，且文档质量高。

**Milkdown vs 裸 ProseMirror vs TipTap**：

| | Milkdown | 裸 ProseMirror | TipTap |
|---|---|---|---|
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
|---|---|---|
| Markdown 解析 | remark（Milkdown 内置） | 不额外引入 markdown-it |
| 代码块高亮 | CodeMirror 6 的 `@codemirror/language-data` | 在代码块内编辑 + 懒加载 143 种语言；早期计划里的 prism.js 预览面板实测会让代码块失去编辑态，已弃用 |
| Markdown 渲染次要工具 | html2canvas | 只用于「导出图片」，动态 import 不进主包 |
| 构建 | Vite 8 | Tauri 官方推荐模板 |
| 图标 | 手写内联 SVG | 不引图标库（Typora 那边是它的图标字体；要不要引入待评估，见 parity 文档第 7 节） |
| 状态 | React 内置（useState/useRef/useContext） | 不引 Redux/Zustand |

### 2.5 前后端职责边界（关键设计）

**原则：一切文件 I/O 走 Rust，前端不碰 Node fs。**

Tauri 命令（Rust `#[tauri::command]`）：

```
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
- 剩余开销是 ProseMirror 核心每键 O(顶层块数) 的 ViewDesc 更新 + 大 DOM 布局。若还要再快：按块（block）做渲染懒加载的 ProseMirror 方案，而非引入 CodeMirror 双模式（那是 MarkText 的老路）。

### 3.3 粘贴图片

- 前端监听 paste 事件拦截 image blob → IPC 传二进制给 Rust → 写入当前文件同目录 `./assets/`（带时间戳文件名）→ 前端插入相对路径。
- 复制到非保存中的文件（新文档未保存）时暂存内存，首次保存时统一落盘。

### 3.4 源码模式切换

- WYSIWYG ↔ 源码共用同一 ProseMirror 实例难度大；MVP 采用「切换时序列化 → 挂 CodeMirror 6 → 退出时重新解析」的朴素方案，保证正确性优先。

### 3.5 图表（mermaid / flow / sequence）

- 渲染同源 Typora：拷 Typora 自带的 `lib.asar/diagram/diagram.min.js`（flowchart.js + js-sequence）到 `src/typora/`，
  按需注入 `<script>`（UMD 挂全局）；mermaid 用 npm 包（`mermaid.initialize` 照 Typora 的 diagram/css/mermaid.css：default 主题、curve linear）。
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
├── src/typora/              # Typora 的专有 CSS/字体/图案（勿公开分发）
├── index.html
├── package.json
└── tsconfig.json
```

（早期计划里写的 `editor/milkdownInstance.ts`、`components/`、`styles/`、`src-tauri/src/commands/` 这些**从未按那个结构落地**，已删掉以免误导。）
