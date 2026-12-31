# 开发计划（Roadmap）

> 项目代号：inkmark
> 版本：v0.1
> 日期：2026-10-08

## 0. 当前环境状态（2026-10-08 实测）

本机（Ubuntu, kernel 6.8.0, x64, Node v24.20.0 / npm 11.19.0）：

| 依赖 | 状态 | 动作 |
| --- | --- | --- |
| Node.js / npm | ✅ v26.15（`.nvmrc` 固定到 minor，本地当前 26.15.1）/ v11.21.3 | 无需处理 |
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
| --- | --- | --- | --- |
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
- [x] 自动保存（可配置，默认关闭；☰ 菜单选间隔，localStorage 持久化，2026-10-09）
- [x] 拖拽 .md 文件打开（tauri://drag-drop，2026-10-09）
- [x] 快捷键：Ctrl+O / Ctrl+S / Ctrl+N（2026-10-09）

### M2 — 编辑体验

- [x] Milkdown 样式打磨：接近 Typora 视觉（行距、标题层级、代码块、表格、引用）（2026-10-09）
- [x] 源码模式（Ctrl+/）：CodeMirror 6 挂载与双向切换（切换重挂载保内容，光标按“文本片段互相查找”近似迁移；精确偏移映射仍留 M3+）（2026-10-09）
- [x] 大纲面板：标题提取（跳过代码围栏）+ 点击定位（所见即所得滚到标题、源码模式落光标）+ 折叠（2026-10-09）
- [x] 状态栏：字数（CJK+英文词）/字符/行数 + 模式指示（2026-10-09）；左下角侧栏开关旁显示当前文件「目录 + 文件名」，点击/Enter 在文件管理器打开（2026-12-23）；右下角从左到右为字数、换行符、字符集（UTF-8 / UTF-8 BOM / GB18030，切换后按所选字符集写回）
- [x] 粘贴图片 → `./assets/` 落盘 + 相对路径插入（@milkdown/plugin-upload；未保存文档先暂存内存，首次保存后统一落盘，2026-10-09）
- [x] 代码块高亮：CodeMirror 内编辑 + 语法高亮（@codemirror/language-data，143 种语言懒加载）。原计划的 previewOnly 预览面板实测会让代码块输入第一个字符就失去编辑态，已弃用，prism 与预览面板一并移除（2026-10-09）
- [x] 任务列表勾选框：gfm 只解析出 `data-item-type="task"` / `checked` 属性、不渲染勾选框，改为 widget 装饰器插真 `<input type=checkbox>`（点击走事务，可撤销；key 带 checked 避免撤销后 DOM 变脏）（2026-10-09）
- [x] 所见即所得 undo/redo：之前根本没装 history 插件，Ctrl+Z 完全无效，已补上（2026-10-09 实测发现）
- [x] 最近文件菜单（标题栏「文件」下拉，含新建/打开）（2026-10-09）

### M3 — 稳定性（发布门槛）

- [ ] **IME 回归清单**（中文）：普通段落、标题、列表、表格、代码块内、撤销重做混合输入——500 字连续输入无异常。清单见 `docs/REGRESSION.md` 第 1 节，**必须人工用真实输入法跑，Agent 代不了**
- [ ] 性能基线测试（2026-10-09 实测，容器 + 软件渲染，仅供参考绝对值、缩放关系可信）：
  - 100KB 文档：mount 860ms、输入延迟 avg **6.5ms** / p95 7ms、滚动 avg 14.3ms → **达标**
  - 1MB / 24816 行：mount **6.0s**、输入延迟 avg **650ms** / max 5.4s（打 40 个字符只进 7 个）、滚动 avg 33ms → **不达标**
  - ~~10 倍体积 → 输入延迟 100 倍~~ 已修复（2026-10-10）：每键全量序列化改去抖 + 两个全量装饰插件改增量后，746KB 实测 **3922ms/键 → ~220ms/键**（细节见 TECH_STACK 3.2）
- [x] 外部修改检测（mtime 对比 + 询问弹窗）（2026-10-09）：`read_file` / `write_file` 返回 mtime，窗口获得焦点时比对；本地无改动则静默跟进磁盘内容，有改动才弹「重新加载 / 保留本地」（保留本地会记下当前 mtime，不反复弹）
- [x] 崩溃恢复（2026-10-09）：输入停下 3 秒把未保存内容写进 `app_config_dir/snapshot.json`（放配置目录而不是系统临时目录，否则会被系统清理），启动时若有快照则问「恢复 / 丢弃」；主动关窗（无论存不存）清掉快照
- [x] `npm run tauri build` 出安装包（Windows 三架构 / Linux x64 / macOS arm64+x64 全部已出；macOS 由 GitHub Actions macos-15-intel 构建）
  - [x] Linux x64 安装包：`inkmark_0.2.1_amd64.deb` 7.70 MiB + `inkmark_0.2.1_amd64.AppImage` 82.64 MiB（`npm run build:linux`）
  - [x] macOS DMG：`inkmark_0.2.1_aarch64.dmg` 6.78 MiB、`inkmark_0.2.1_x64.dmg` 7.09 MiB（GitHub Actions `.github/workflows/build-macos.yml`，未签名）
  - [x] Windows NSIS 安装包：`inkmark_0.2.1_x64-setup.exe`（5.59 MiB）、`inkmark_0.2.1_arm64-setup.exe`（5.34 MiB）、`inkmark_0.2.1_x86-setup.exe`（5.37 MiB）
    - 实际用到的：`rustup target add x86_64-pc-windows-msvc aarch64-pc-windows-msvc i686-pc-windows-msvc` + `cargo install cargo-xwin` + `apt install llvm clang nsis` + `ln -sf /usr/bin/makensis /usr/local/bin/makensis.exe`
    - ARM64 / x86 必须设 `XWIN_CROSS_COMPILER=clang`（`build:win` 自动设置）；默认 clang-cl 会给 clang 传 `/imsvc` 导致 ring 的 C 编译失败
    - 两点与 BUILD.md 原文不同：llvm 18 自带 `llvm-rc`（不用手建软链，也不需要 clang-cl 包装脚本）；Ubuntu 的 nsis 3.09 直接能用，**没有**必要覆盖成 3.11 的 Include/
    - 必须加 `--bundles nsis`：tauri.conf.json 里 targets 是 `"all"`，Windows 目标下会连带尝试 MSI(WiX)，而 WiX 在 Linux 上不可用
    - 未验证 Windows 7/8（Tauri 2 / 现代 Rust 工具链不支持）；覆盖 Windows 10/11 x64、Windows 11 ARM64、Windows 10 32 位

### M4+ — 二期

> **2026-10-09 方向变更（重要）**：用户提供了本机 Typora 的实测截图，目标是**经典窗口样式**——
> **系统原生标题栏 + 系统原生菜单栏**，而不是之前做的自绘 24px 外壳 + ☰ 菜单。
> 详见 `AGENTS.md` 第 5 节与 `docs/TYPORA_PARITY.md` 顶部的「方向变更」。
>
> **2026-12-24 再次变更**：用户给了另一款 md 编辑器的界面截图（仓库根 `PixPin_2026-12-24_10-08-35.png`），要求借鉴其界面。
> 外壳已重做：**自绘标题栏（`decorations: false`）+ 画布 + 白色圆角卡片 + 胶囊标签/文件树 + 白色状态栏**；
> 同一份 `menu.rs` 原生菜单改为 ☰ 点击后 `popup_app_menu` 在原位弹出（加速键/勾选/`update_menu` 不变）。
> 因此下面「明确不抄：自绘 frameless 标题栏」一条作废；2026-10-09 那批 `decorations: true` 规则也被覆盖。

### 已完成（2026-10-09 收尾）

- [x] 窗口改回**系统原生标题栏**（`tauri.conf.json`: `decorations: true`）；删掉自绘标题栏与那三个按钮的样式
      （之前反复调「按钮太靠上」的问题随原生标题栏一并消失）
- [x] **系统原生菜单栏** `src-tauri/src/menu.rs`：文件/编辑/段落/格式/视图/主题/帮助 七个菜单。
      下拉位置、悬停高亮、键盘导航、Alt 助记符、加速键全部由 OS 负责；
      状态（勾选/可用/最近使用的文件）由前端 `update_menu` 命令同步
- [x] **原先置灰的 11 项全部实现**：查找替换（`#md-searchpanel`）、链接插入、图片插入（复制到 `assets/`）、
      专注模式（F8）、打字机模式（F9）、放大/缩小/实际大小（webview `setZoom`）、
      打开主题文件夹（含用户 `*.css` 主题）、导出 PDF（系统打印）、导出图片 PNG（html2canvas-pro）、
      帮助→关于（含许可说明，原「许可与出处」已并入）、文件栏内嵌的文件夹全文搜索（2026-12-23 从独立查找 tab 迁入，仅打开文件夹后显示）
- [x] 侧边栏文件树（懒加载 / 自然排序 / 打开文件夹 / 在文件管理器中显示 / 拖宽）——更早完成；2026-12-23 拖宽改为 CSS 变量直写+rAF（无 React 重渲染/无过渡），文件树无横向滚动、长文件名自动省略；空栏目不显示占位提示，未开文件夹时文件栏提供「打开文件夹…」入口，条目字号 14px；侧栏只保留「文件/大纲」两个 tab，文件夹查找框内嵌文件列上方；YAML front matter 渲染为 `pre.md-meta-block`（title/tags 可读、保存原样写回）；底部 footer/新建 + 按钮已移除，打开文件夹同时放进原生菜单「文件 → 打开文件夹」，侧栏/正文滚动条 6px 且无上下箭头

> 图表围栏补齐：mermaid 之外，flow（flowchart.js）与 sequence（@rokt33r/js-sequence-diagrams）也已渲染（都走 npm，见 `docs/TECH_STACK.md` 3.5）
> 2026-10-10 修：**标签里带 `<br>` 的 mermaid 图全都不显示**（表现为「图表渲染超时」）。
> 根因是 mermaid 的 htmlLabels 输出 HTML 写法（`<br>` 不闭合），我们按严格 XML 解析失败就退化成源码，
> 而那条提前 return 的分支没撤 4 秒看门狗，把真因盖成了超时。修法见 AGENTS.md 第 6 节第 10 条。

- [x] **快速打开（Ctrl+P）**：文件菜单「快速打开…」+ `src/QuickOpen.tsx`（模糊匹配/键盘导航/无文件夹时退化到最近文件）。
      打印让出 Ctrl+P（Typora 官方快捷键表：打印无默认加速键，之前是我们自己加的）
- [x] **侧栏文件树右键菜单**：重命名（行内输入，目标已存在会被拒）、删除（移到系统回收站，可恢复）、
      在文件管理器中显示；弹层 createPortal 到 body（侧栏是层叠上下文，画在里面会被 modal-overlay 盖住）
- [x] **侧栏文件树拖拽移动**（拖到目录上 = 移进去，拖到文件上 = 落到它旁边，拖到空白 = 根目录）
- [x] **多标签页**：标签条（多于一个标签才显示，同 Typora）、新建/打开/快速打开/拖入都在新标签打开
      （当前标签是没碰过的空白文档则复用）、已打开的文件切换而不是重开、脏标签 ● 标记、
      关闭脏标签逐个弹确认、关最后一个标签 = 关窗口、关窗时多个脏标签逐个过一遍
- [x] **检查更新**：启动后 2 秒静默检查 + 帮助菜单「检查更新…」（无加速键）。
      清单地址在 `src/App.tsx` 的 `UPDATE_URL`（已指向 `https://inkmark.lhaox.com/latest.json`），
      由后端 `check_update` 命令代发请求（ureq，10 秒超时，拉不到返回 null）；版本比较是逐段数值比（`isNewer`）。
      有新版本 → 结构化弹窗（分组展示更新日志、日志区独立滚动、窄窗口自适应）；
      **应用内更新**：按钮「下次提醒 / 立即更新」，点立即更新在弹窗内显示下载进度条（`inkmark://update-progress`），清单强制 HTTPS + 32 位 MD5 + 正数大小；下载完成校验 MD5/大小后按钮变「重启更新」（Windows/AppImage）或「打开安装包」（deb/macOS，不退出应用）；下载中不能关闭弹窗；
      重启前检查所有文档未保存改动；`latest.json` 的 `downloads` 按七个平台键提供 `url/fileName/md5/size`；
      手动检查另有「正在检查更新…」「已是最新版本（x.y.z）」两条 toast
- [x] **专注模式补完 + 标题层级角标（2026-10-12）**：压暗规则在许可拆除第二步被删没跟着搬（`--blur-text-color` 有人定义没人用是证据），
      现在 `App.css` 有完整的「非当前块压暗 / 图片与图 `opacity:.3` / 代码块非当前行压暗」；
      角标 `h3~h6.md-focus::before` 在 `content.css`（h1/h2 原版就不标）。探针各加断言，防止又变成「只打类名没人管样式」
- [x] Windows NSIS 三架构安装包交叉编译（`npm run build:win` → x64/ARM64/x86，产物自动投递到 `G:\` 与 `site/public/download/`）
- [x] 工程文档：`AGENTS.md`（项目记忆）、`docs/TYPORA_PARITY.md` 方向变更、本文档、`BUILD.md`

### 下一步（建议顺序）

> 通读全库后列的**未修 bug 清单**在 `AGENTS.md` 第 6.5 节（分「会丢数据 / 功能不对 / 工程性」三档，都带文件行号），
> 排期时从那里挑，别重新找。

1. **人工验收**：按 `docs/REGRESSION.md` 跑一遍 —— 重点是**中文 IME**（PRD 最高优先级，Agent 代不了）
   和 Windows 上原生菜单/主题/导出的实际观感。
   （2026-10-12 核对：那张表 **63 项未勾、0 项已勾**，也就是说「功能补齐完成」这句话说的是写完，不是验过）
2. **A 档 bug + 2026-12-21 全仓审计**：均已修复；新增服务端 Redis/MySQL 测试、Rust 符号链接/权限/快照原子写测试、Node 工具单测与 4 条探针回归断言（详见 `AGENTS.md` 第 41–45 条）
   - [x] ~~Windows 路径分隔符让侧栏守卫失效（6.5.1）~~ **已修（2026-10-12）**，而且查出比记录更严重的真相：
     根因是 `paths.ts` 的 `dirname()` 把返回值统一成 `/`，而后端返回原生 `\` →
     **Windows 上侧栏文件树顶层本来就是空的**（不只是拖拽守卫失效）。比较一律走 `samePath`、
     拼接走 `joinPath`，回归锁在 `test/path-separators.test.ts`
   - [x] ~~`write_file` 固定临时名（6.5.2）~~（已改唯一临时名 + 符号链接/权限保留）
   - [x] ~~`lib.rs:530` 那个没挂 `#[test]`、从来没跑过的测试（6.5.11）~~
3. ~~**大文档性能**~~：已修（2026-10-10），746KB 实测 3922ms/键 → ~220ms/键，细节见 TECH_STACK 3.2。
   剩余 ~200ms 是 ProseMirror 核心 O(顶层块数) 的 ViewDesc 更新，要再快得做 block 级懒加载（未动）
4. ~~偏好设置里仍标「未实现」的项~~：第一批已做（2026-10-10）：拼写检查、图像「优先使用相对路径」、
   代码块行号/缩进/括号自动配对、状态栏「选中部分」字数统计。
   第二批已做（2026-10-10）：Markdown 语法开关（高亮 ==x==／下标 ~x~／上标 ^x^／内联公式 $x$ KaTeX），
   含输入即时转换（打上闭合符号立刻变格式，同 Typora 的即时渲染）。
   图表（mermaid / flow / sequence 代码块）也已做（2026-10-10）：代码块下方渲染 SVG，代码本体保留可编辑（细节见 TECH_STACK 3.5）。
   剩：安全设置
5. ~~用户主题进入「主题」菜单（需要重建原生子菜单）~~：已做（2026-10-10）——`menu.rs` 启动时扫主题目录，
   探针有断言「用户主题也在菜单里且能切」。运行中新增的 .css 仍要重开应用（或从偏好设置里选）
6. ~~其它格式导出~~：Word (.docx) / EPUB / LaTeX 已做（2026-10-10，走系统 Pandoc；
   没装 pandoc 时弹 Typora 的安装指引文案）。Pandoc 的更多格式要加只需在 menu.rs 加菜单项
7. **两个应用侧观感问题**（2026-10-12 录官网演示片时照出来的；均已修）：
   ~~深色主题下代码块头部语言栏仍是白底（6.5.25）~~、~~编辑器获焦后正文外圈有黑色 focus ring~~
   **已修（2026-10-12）**：`App.css` 里 `.milkdown .ProseMirror:focus { outline: none }`；
   实测 contenteditable 鼠标点击也匹配 `:focus-visible`，所以不能照 AGENTS 旧说法用 `:focus:not(:focus-visible)`
8. **官网部署本身**：官网域名已定为 `https://inkmark.lhaox.com`，`og:image`、`latest.json` 的 `url`、`UPDATE_URL` 已指向该域名；剩余把 `site/dist/` 部署上去，
   等有真实域名后一起改；改完跑 `npm run site:check -- --deploy` 应当全绿（现在必然红三条，这是设计）。
   详见 `site/README.md`「部署」与「检查更新怎么接」两节
9. **借鉴 MarkText 的工程实践**（2026-10-12 起，对照他们最近 30 个提交列的清单）：
   - [x] **许可红线机器检查**（学他们的 `validate-licenses.yml`）：`npm run license:check` + `npm run hooks:install`
         装的 pre-push 钩子。这是本项目第一个自动化检查，直接治 6.5.23「全靠手动想起来」。
         三条红线都做过破坏性自测（塞 GPL 依赖 / 放回 `src/typora/` / 未登记的 source-available 包都会被拦）
   - [ ] 测试按事故命名（他们是 `crash-*.spec.ts`、`issue-5631-*.spec.ts`）：以后每修一个 bug 就往 `test/` 加一个同名文件，
         而不是只往 REGRESSION 那张 63 项未勾的表里加一行
   - [ ] 偏好项收进一份 schema（学他们 `preferences/schema.json` 的 type/default/enum）：
         现在 13 个 `localStorage` 键散在 `App.tsx`，`inkmark.syntax.diagram.v2` 那种换键名救旧用户的补丁就是后果
   - [ ] 命令表单一真相（学他们 `commands/descriptions.ts`）：治 6.5.17「菜单 id 四处手工对齐」
   - [ ] 可直接照搬的修法：路径分隔符（`platformPath.ts`，对应 6.5.1）、编码 round-trip 测试（6.5.3）、
         搜索高亮重渲染后刷新（`Search.refresh()`，对应 6.5.5）、Pandoc 改成先探测再给入口（对应 6.5.15）
   - ~~明确不抄：muya 自研引擎、Electron 壳、自绘 frameless 标题栏（见 TECH_STACK 2.2 / 3.2 的论证）~~
     （2026-12-24 用户明确要求借鉴参考界面后，自绘标题栏已做，见上）

## 3. 测试策略

- ~~无正式单测要求（自用项目）~~（2026-10-12 更新：现在有三层，跑法见 `AGENTS.md` 第 4 节）：
  - `npm test` —— 解析层/路径/工具单测 71 条（node 内置 runner，零依赖；锁 GFM 单波浪线补丁、扩展语法 round-trip、YAML front matter round-trip、大纲跳过 front matter、路径 UNC/大小写、文件夹路径替换、大纲 setext/缩进、IME 组合、图片路径重映射、NSIS 升级跳过卸载页、capabilities 的 open_path scope、智能标点导出、自动配对、懒渲染、图片尺寸语法（含未闭合/转义反引号）、Pandoc 参数解析、查找匹配与替换捕获组展开、语法提示规则）
  - `cd src-tauri && cargo test` —— 在跑的 45 条
  - `npm run probe` —— 无头 Chromium 里的界面自查（条数用 `grep -c "c.ok(" scripts/ui-probe/checks.cjs` 现取）
  - **但没有 CI**：以上全靠人想起来才跑（见 6.5.23）
- 以下必须手动回归：
  - 每次升级 Milkdown/ProseMirror 版本后跑一遍 IME 回归清单
  - 保存流程用「kill -9 模拟崩溃」验证 tmp+rename 原子性
- 勾选式回归清单在 `docs/REGRESSION.md`，改完东西按它跑一遍
- 机器能跑的：`cd src-tauri && cargo test`（45 个单测）+ `npx tsc --noEmit` + `npm run build` + `npm test`（71 条）+ `npm run probe`（304 条，2027-01-01 全通过）

## 4. 风险与应对

| 风险 | 概率 | 应对 |
| --- | --- | --- |
| Milkdown IME 在中文场景有深层 bug | 中 | 退回裸 ProseMirror 定制（架构已预留，见 TECH_STACK 2.2） |
| Tauri webview（webkit2gtk）渲染与 Chrome 有差异 | 中 | 以本机 Linux 为准；不承诺跨平台一致 |
| 大文档性能不达标 | 中 | 先测基线再优化；备选方案 block 级懒加载 |
| webkit2gtk 依赖安装失败（内网/源问题） | 低 | 检查 apt 源；必要时用 npx @tauri-apps/cli 的纯前端模式先开发 UI |
| Rust 学习曲线拖慢后端开发 | 低 | 后端功能面窄（文件 IO），模式固定 |

## 5. 工作方式约定

- **先读 `AGENTS.md`**（项目记忆：约定、坑、当前状态、命令）——它比本文档更新得更勤
- 文档先行：本计划与 PRD、TECH_STACK 放在 `docs/`，随开发进度更新勾选
- 每个里程碑完成后实际使用验证，再进入下一个
- 不做过度设计：二期功能一律不预写代码
