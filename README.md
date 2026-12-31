# inkmark

对标 Typora 的自用桌面 Markdown 编辑器（WYSIWYG）。目标：编辑体验与 Typora 一致，中文 IME 与大文档性能超过 Typora。

个人自用项目，无云端、无协作，**公开源码、保留所有权利（无 LICENSE，未经作者许可不得复制、修改、反编译或再分发）**。界面排版、主题与图表库均为自写或 npm 合规依赖，安装包可公开分发。

## 功能

- 所见即所得编辑 + 源码模式（Ctrl+/ 切换，光标位置互相同步）
- 自绘标题栏、浅蓝灰画布、白色圆角正文卡片与胶囊标签；菜单（文件/编辑/段落/格式/视图/主题/帮助）支持主题与界面语言切换
- 多标签页（新建/打开/快速打开都在新标签，脏标签 ● 标记，关闭逐个确认）
- 快速打开 Ctrl+P（模糊匹配当前文件夹的 Markdown 文件）
- 系统「打开方式」/ 文件关联传入 .md：首次启动与已运行实例（单实例转发并聚焦窗口）都会加载该文件，不会另开窗口
- 菜单补齐 Typora 风格高频能力：标题升降、表格增删行列/移动、代码块复制删除、任务列表与状态、查找上下一个/替换、保存全部、移动到/打开文件位置/在侧边栏显示、删除当前文件/清除最近文件、选择编码重新打开、属性面板、复制为 Markdown/纯文本/HTML 代码、复制并简化格式、粘贴为纯文本、数学工具、智能标点/换行符/空格与换行子菜单、下划线/注释/内联公式、脚注/内容目录/警告框/链接引用、导出复用与导出设置、快速上手/Markdown 参考（8 类双语速查表）/Pandoc/主题/图片/恢复文档、官网/日志/反馈外链、OpenOffice/RTF/MediaWiki/reStructuredText/Textile/OPML 导入导出、文档列表/文件树切换、状态栏与字数窗口、全屏/窗口置顶、Ctrl+Tab 切换标签；新建窗口/最近使用的目录、警告框彩色样式、脚注悬浮预览与跳转、拼写检查细分项与语法提示、显示 `<br/>`、Unicode 标点解析、复制 MathML、完整图像操作（上传/复制移动/根目录/删除/重载）
- 分栏预览 Ctrl+Shift+M：左边编辑 Markdown 原文，右边同步显示排版效果
- 侧栏：文件树（懒加载/自然排序/右键重命名/删除到回收站/拖拽移动；条目 14px）与文档列表（卡片显示标题、摘要、日期）一键切换、大纲；未打开文件夹时文件栏提供「打开文件夹…」入口，空栏目不显示占位提示；打开文件夹后文件列上方内嵌「搜索当前文件夹」输入框（结果点击定位）；底部不再有 footer / 新建 + 按钮，滚动条缩窄且无上下箭头
- YAML front matter：文件开头 `---` 元数据块渲染为 `pre.md-meta-block`（title/tags 等可读，大纲不混入元数据），保存原样写回
- 查找替换（嵌在正文卡片顶部的面板 + 正则/大小写/整词）
- 偏好设置：语言切换（跟随系统 / 简体中文 / English）、版本历史恢复、语法标记提示、选中格式条、斜杠菜单、表情自动补全、复制为 Markdown 源码、自动链接、严格 / 保留单换行、图片上传命令与 PicGo 预设
- 主题：内置浅色 / 深色（自写）+ 用户主题（菜单「主题 → 打开主题文件夹」丢 .css 进去）
- 专注模式（F8）、打字机模式（F9）、缩放（Ctrl+=/-/0）
- Markdown 扩展语法开关（偏好设置）：高亮 `==x==`、下标 `~x~`、上标 `^x^`、内联公式（KaTeX）、
  图表（mermaid / flow / sequence 代码块，用 npm 的 mermaid / flowchart.js / js-sequence-diagrams）
- 导出：HTML（含/不含样式，**公式与图表已渲染进去**）、PDF（三平台原生引擎，支持自定义页眉 / 页脚占位符）、图片 PNG、
  Word/EPUB/LaTeX（走系统 Pandoc）
- 导入：Word (.docx) / LaTeX / HTML / EPUB → markdown（Pandoc），Typora 同款
- 应用内检查更新：弹窗内下载进度条，强制 HTTPS + MD5 + 大小校验；Windows / AppImage 支持重启更新，Linux deb / macOS 打开安装包
- 外部改动实时监听（Rust notify）：延迟比对 mtime，别的程序改了当前文件会立刻发现，本地干净就自动跟进、有改动就弹冲突
- 粘贴图片落盘 `./assets/` 并插相对路径；「优先使用相对路径」偏好
- 崩溃恢复（快照）、外部修改检测、自动保存（可配间隔）
- 状态栏字数统计（含「选中部分」）、LF / CRLF 换行符切换、字符集切换（UTF-8 / UTF-8 BOM / GB18030），以及当前文件路径（目录 + 文件名，点击目录位置在文件管理器中打开）
- 文件树（文件夹闭合/打开图标）、可折叠大纲点击跳转；浅色/深色柔和主题与跟随主题的语法高亮
- 本地图片按文档目录显示；多标签崩溃快照、外部改动监听、自动保存

## 性能

大文档实测（746KB、同机同探针 `node scripts/ui-probe/perf.cjs`）：输入延迟从 3922ms/键 降到 ~220ms/键（17 倍）。
修法见 `docs/TECH_STACK.md` 3.2（去抖序列化 + 两个全量装饰插件改增量）。

## 技术栈

Tauri 2（Rust 壳）+ React 19 + TypeScript + Vite 8 + Milkdown 7（ProseMirror）+ CodeMirror 6（源码模式）+ KaTeX + mermaid。

## 开发

需要 Node.js 最新稳定版（`.nvmrc` 固定到 `26.15` minor；本地用 nvm 时先 `nvm use`）。

```bash
npm install                # 装依赖
npm run hooks:install      # 装 git 钩子（pre-push 会跑许可红线检查；环境重置后要重跑）
npm run dev                # 只跑 Vite（改 UI 够用；这台机器 file watcher 不生效，改完要重启）
npm run tauri dev          # 完整桌面端（需要 cargo 在 PATH：source ~/.cargo/env）
npm run probe              # 无头 Chromium 里的界面行为自查（条数别抄文档，用 grep -c "c.ok(" scripts/ui-probe/checks.cjs 现取）
npm test                   # 解析层单测（node 内置 runner，零依赖）
npm run license:check      # 许可红线：依赖许可 + 专有资源路径 + 版权文本
npx tsc --noEmit           # 前端类型检查
cd src-tauri && cargo test # 35 个在跑的 Rust 单测
npm run build:win          # 交叉编译 Windows 三架构安装包（x64/ARM64/x86）→ 自动投递到 G:\
npm run build:win:x64      # 只构建 x64
npm run build:win:arm64    # 只构建 ARM64
npm run build:win:x86      # 只构建 x86（32 位）
npm run build:linux        # 构建 Linux x64（deb + AppImage）
npm run build:mac          # 构建 macOS（arm64 + x64，需 macOS 主机；CI 用 .github/workflows/build-macos.yml，public 仓库的 macOS runner 免费）
cd server && go test ./... # 官网反馈后端单测（Go 1.23+；Redis/MySQL 集成测试可用 INKMARK_TEST_REDIS_ADDR / INKMARK_TEST_MYSQL_DSN 开启）
```

## 官网

`site/` 是官网源码（**React 19 + TypeScript + Vite** 构建的静态站，黑白简约风格）：功能、性能数据、下载与安装说明；构建时预渲染正文并输出 JSON-LD、robots/sitemap/llms.txt，便于搜索引擎与 AI 抓取。官网导航「反馈」进入独立页面 `/feedback.html` 提交 Bug / 整改建议，官网自身也统计页面浏览量与安装包下载点击；这些数据写入独立后端 `server/`（Go + MySQL + Redis，管理后台 `/admin/` 首页展示概览统计，详见 `server/README.md`）。
部署与「下载地址怎么配」见 `site/README.md`（官网已改为黑白简约，不再展示截图/视频）：

```bash
npm run site:dev   # 官网开发服务器（React + Vite，http://localhost:5173/；/api 代理到 127.0.0.1:8080）
npm run site:build # 构建官网 → site/dist/
npm run site:check          # 发布数据一致性（版本五处、MD5/大小、页面引用配置、资源存在…）
npm run site:check -- --deploy   # 部署前：额外检查 og:image / latest.json / UPDATE_URL
cd server && go test ./...        # 反馈后端单测（需要 Go 1.23+）
npm run admin:build               # 重新构建 Go 托管的管理后台 → server/admin-dist/（管理页 /admin/）
```

> 专有资源（Typora 的 CSS/字体/图表库）已在 2026-10-10 全部换成自写代码与 npm 依赖，**本仓库与安装包都可以公开分发**。
> 这条红线现在有机器看守：`npm run license:check`（`npm run hooks:install` 后每次 `git push` 自动跑）。
> 官网域名为 `https://inkmark.lhaox.com`；`og:image`、`latest.json` 与 `UPDATE_URL` 已指向该域名，剩余上线动作是把 `site/dist/` 部署到该域名。
> 上面那条 `site:check -- --deploy` 就是专门拦这类「部署时必须一起改」的项的。

## 文档

| 文件 | 内容 |
| --- | --- |
| `AGENTS.md` | 项目记忆（约定/坑/当前状态）——编码智能体每次会话先读它 |
| `docs/PRD.md` | 产品需求 |
| `docs/ROADMAP.md` | 开发计划与进度勾选 |
| `docs/TECH_STACK.md` | 技术选型与关键实现（IME、大文档性能、图片、源码模式） |
| `docs/TYPORA_PARITY.md` | 界面对照表（界面的唯一权威） |
| `docs/REGRESSION.md` | 回归清单（升级依赖后按它跑） |
| `docs/BUILD.md` | 构建/交叉编译细节 |
| `scripts/ui-probe/` | 无头 Chromium 界面自查（README 在里面） |

## 许可

本项目**公开源码、保留所有权利**；仓库没有 LICENSE 文件，未经作者许可不得复制、修改、反编译或再分发本程序的源代码与安装包。
界面排版、主题与外壳样式均为自写；图表库用 npm 的 mermaid（MIT）/ flowchart.js（MIT）/ js-sequence-diagrams（BSD-2-Clause），
公式用 KaTeX（MIT）；其余第三方依赖遵循各自的开源许可（详见「帮助 → 许可与出处」）。
