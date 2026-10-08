# 开发计划（Roadmap）

> 项目代号：inkmark
> 版本：v0.1
> 日期：2026-10-08

## 0. 当前环境状态（2026-10-08 实测）

本机（Ubuntu, kernel 6.8.0, x64, Node v24.20.0 / npm 11.19.0）：

| 依赖 | 状态 | 动作 |
|---|---|---|
| Node.js / npm | ✅ v24 / v11 | 无需处理 |
| Rust 工具链（cargo/rustc） | ❌ 未安装 | `rustup` 安装 |
| webkit2gtk-4.1 | ❌ 缺失 | apt 安装 Tauri Linux 依赖 |
| pkg-config | ❌ 缺失 | 随上一项安装 |

环境准备命令（M0 执行）：

```bash
# Rust
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y

# Tauri 2 Linux 系统依赖（Ubuntu/Debian）
sudo apt update && sudo apt install -y \
  libwebkit2gtk-4.1-dev build-essential curl wget file \
  libxdo-dev libssl-dev libayatana-appindicator3-dev \
  librsvg2-dev pkg-config
```

## 1. 里程碑总览

| 里程碑 | 内容 | 验收标准 | 预估 |
|---|---|---|---|
| **M0** | 环境搭建 + 项目骨架 | `npm run tauri dev` 打开空窗口 | 0.5 天 |
| **M1** | 核心编辑闭环 | 打开 md → 所见即所得编辑 → 保存，全流程可用 | 2 天 |
| **M2** | 编辑体验补全 | 源码模式、大纲、字数、图片粘贴、自动保存 | 2 天 |
| **M3** | 稳定性打磨 | IME 回归测试全过、1MB 文档流畅、外部修改检测 | 2 天 |
| **M4+** | 二期功能 | 见 PRD 3.2 | 迭代 |

## 2. 任务分解

### M0 — 环境与骨架
- [x] 安装 rustup、webkit2gtk 系统依赖（2026-10-08 完成，Rust 1.99.0）
- [x] `npm create tauri-app`（react-ts 模板）初始化项目（项目名 inkmark）
- [x] 集成 Milkdown，空文档可输入（@milkdown/kit 7.22 + @milkdown/react）
- [x] 配置窗口（尺寸 1200×800、标题栏）

### M1 — 核心闭环（最高优先级）
- [x] Rust 命令：`read_file` / `write_file`（原子写）/ 文件对话框（tauri-plugin-dialog）/ 最近文件（app_config_dir/recent.json，上限 10）（2026-10-09）
- [x] 前端 IPC 封装层 `src/ipc/`（2026-10-09）
- [x] 打开文件 → Milkdown 加载内容并渲染（key 重挂载，2026-10-09）
- [x] Ctrl+S 保存、Ctrl+Shift+S 另存为（2026-10-09）
- [x] 关闭窗口前未保存确认（onCloseRequested + 三选弹窗：保存/不保存/取消，2026-10-09）
- [x] 标题栏：`文件名 — 路径` + 未保存 `*` 标记（含原生窗口标题，2026-10-09）
- [x] 自动保存（可配置，默认关闭；AUTOSAVE_MS 常量，M2 做设置 UI，2026-10-09）
- [x] 拖拽 .md 文件打开（tauri://drag-drop，2026-10-09）
- [x] 快捷键：Ctrl+O / Ctrl+S / Ctrl+N（2026-10-09）

### M2 — 编辑体验
- [x] Milkdown 样式打磨：接近 Typora 视觉（行距、标题层级、代码块、表格、引用）（2026-10-09）
- [x] 源码模式（Ctrl+/）：CodeMirror 6 挂载与双向切换（切换重挂载保内容，光标不迁移；M3+ 可优化）（2026-10-09）
- [x] 大纲面板：标题提取（跳过代码围栏）+ 点击滚动定位 + 折叠（2026-10-09）
- [x] 状态栏：字数（CJK+英文词）/字符/行数 + 模式指示（2026-10-09）
- [x] 粘贴图片 → `./assets/` 落盘 + 相对路径插入（@milkdown/plugin-upload，未保存文档时提示先保存）（2026-10-09）
- [x] prism.js 代码高亮（code-block 组件 previewOnly + prism，支持 ts/rust/python/bash/json/yaml）（2026-10-09）
- [x] 最近文件菜单（标题栏「文件」下拉，含新建/打开）（2026-10-09）

### M3 — 稳定性（发布门槛）
- [ ] **IME 回归清单**（中文）：普通段落、标题、列表、表格、代码块内、撤销重做混合输入——500 字连续输入无异常
- [ ] 性能基线测试：1MB / 10k 行文档，记录输入延迟与滚动帧率，不达标则做优化（见 TECH_STACK 3.2）
- [ ] 外部修改检测（mtime 对比 + 询问弹窗）
- [ ] 崩溃恢复：未保存内容定期快照到临时目录
- [ ] `npm run tauri build` 出安装包

### M4+ — 二期（按 PRD 3.2 顺序）
文件树 → 主题系统 → 导出 HTML/PDF → KaTeX/mermaid → 全局搜索 → 多标签

## 3. 测试策略

- 无正式单测要求（自用项目），但以下必须手动回归：
  - 每次升级 Milkdown/ProseMirror 版本后跑一遍 IME 回归清单
  - 保存流程用「kill -9 模拟崩溃」验证 tmp+rename 原子性
- M3 起维护一份 `docs/REGRESSION.md` 勾选式回归清单

## 4. 风险与应对

| 风险 | 概率 | 应对 |
|---|---|---|
| Milkdown IME 在中文场景有深层 bug | 中 | 退回裸 ProseMirror 定制（架构已预留，见 TECH_STACK 2.2） |
| Tauri webview（webkit2gtk）渲染与 Chrome 有差异 | 中 | 以本机 Linux 为准；不承诺跨平台一致 |
| 大文档性能不达标 | 中 | 先测基线再优化；备选方案 block 级懒加载 |
| webkit2gtk 依赖安装失败（内网/源问题） | 低 | 检查 apt 源；必要时用 npx @tauri-apps/cli 的纯前端模式先开发 UI |
| Rust 学习曲线拖慢后端开发 | 低 | 后端功能面窄（文件 IO），模式固定 |

## 5. 工作方式约定

- 文档先行：本计划与 PRD、TECH_STACK 放在 `docs/`，随开发进度更新勾选
- 每个里程碑完成后实际使用验证，再进入下一个
- 不做过度设计：二期功能一律不预写代码
