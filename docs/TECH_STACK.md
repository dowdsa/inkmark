# 技术选型文档

> 项目代号：inkmark
> 版本：v0.1
> 日期：2026-10-08

## 1. 总体架构

```
┌─────────────────────────────────────────┐
│  Web 前端（WebView 渲染）                │
│  React 18 + Vite + TypeScript           │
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

### 2.3 前端框架：React 18 + TypeScript

文件树、大纲、对话框、设置面板等 UI 组件用 React 开发效率最高。Milkdown 与框架无耦合，仅在 React 组件中挂载。

### 2.4 其他依赖

| 用途 | 选择 | 说明 |
|---|---|---|
| Markdown 解析 | remark（Milkdown 内置） | 不额外引入 markdown-it |
| 代码高亮 | prism.js | Milkdown 官方 preset-prism |
| 构建 | Vite 5 | Tauri 官方推荐模板 |
| 图标 | lucide-react | 轻量 |
| 状态 | React 内置（useState/context） | MVP 不引 Redux/Zustand |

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

- MVP 阶段不做虚拟化，先实测 1MB 文档的基线表现。
- 若卡顿：优先方案是按块（block）做渲染懒加载的 ProseMirror 方案，而非引入 CodeMirror 双模式（那是 MarkText 的老路）。

### 3.3 粘贴图片

- 前端监听 paste 事件拦截 image blob → IPC 传二进制给 Rust → 写入当前文件同目录 `./assets/`（带时间戳文件名）→ 前端插入相对路径。
- 复制到非保存中的文件（新文档未保存）时暂存内存，首次保存时统一落盘。

### 3.4 源码模式切换

- WYSIWYG ↔ 源码共用同一 ProseMirror 实例难度大；MVP 采用「切换时序列化 → 挂 CodeMirror 6 → 退出时重新解析」的朴素方案，保证正确性优先。

## 4. 项目目录结构

```
md-editor/
├── docs/                    # 本文档集
├── src/                     # 前端
│   ├── main.tsx
│   ├── App.tsx
│   ├── editor/              # Milkdown 封装
│   │   ├── milkdownInstance.ts
│   │   └── plugins/         # 自定义插件（图片粘贴等）
│   ├── components/          # 大纲、状态栏、对话框
│   ├── ipc/                 # Tauri command 封装
│   └── styles/              # 主题 CSS 变量
├── src-tauri/               # Rust 后端
│   ├── src/main.rs
│   ├── src/commands/        # fs.rs, dialog.rs, recent.rs
│   ├── tauri.conf.json
│   └── Cargo.toml
├── index.html
├── package.json
└── tsconfig.json
```
