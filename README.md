<div align="center">

# inkmark

[![Website](https://img.shields.io/badge/官网-inkmark.lhaox.com-0071e3?style=flat-square)](https://inkmark.lhaox.com)
[![Platform](https://img.shields.io/badge/平台-Windows%20%7C%20macOS%20%7C%20Linux-1d1d1f?style=flat-square)](#安装)
[![Version](https://img.shields.io/badge/版本-0.3.0-2ea44f?style=flat-square)](https://inkmark.lhaox.com/changelog.html)
[![License](https://img.shields.io/badge/许可-保留所有权利-6e6e73?style=flat-square)](#许可)

[![TypeScript](https://img.shields.io/badge/TypeScript-55%25-3178c6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Rust](https://img.shields.io/badge/Rust-14%25-dea584?style=flat-square&logo=rust&logoColor=white)](https://www.rust-lang.org)
[![JavaScript](https://img.shields.io/badge/JavaScript-13%25-f7df1e?style=flat-square&logo=javascript&logoColor=black)](https://developer.mozilla.org/docs/Web/JavaScript)
[![CSS](https://img.shields.io/badge/CSS-11%25-663399?style=flat-square&logo=css3&logoColor=white)](https://developer.mozilla.org/docs/Web/CSS)
[![Go](https://img.shields.io/badge/Go-4%25-00add8?style=flat-square&logo=go&logoColor=white)](https://go.dev)
[![HTML](https://img.shields.io/badge/HTML-1%25-e34c26?style=flat-square&logo=html5&logoColor=white)](https://developer.mozilla.org/docs/Web/HTML)
[![NSIS](https://img.shields.io/badge/NSIS-2%25-1d1d1f?style=flat-square)](https://nsis.sourceforge.io)
[![Shell](https://img.shields.io/badge/Shell-89e051?style=flat-square&logo=gnubash&logoColor=white)](https://www.gnu.org/software/bash/)
[![Dockerfile](https://img.shields.io/badge/Dockerfile-384d54?style=flat-square&logo=docker&logoColor=white)](https://www.docker.com)

**中文** · [English](docs/readme/README.en.md) · [日本語](docs/readme/README.ja.md) · [한국어](docs/readme/README.ko.md)

</div>

对标 Typora 的桌面 Markdown 编辑器（所见即所得）。为中文输入与长文档性能优化，本地保存，无云端、无账号、不收集数据。

## 安装

到官网 [inkmark.lhaox.com](https://inkmark.lhaox.com/#download) 下载对应平台的安装包：

| 平台 | 架构 | 安装包 |
| --- | --- | --- |
| Windows | x64 / ARM64 / x86 | NSIS `.exe`（未签名，SmartScreen 点「更多信息 → 仍要运行」） |
| macOS | Apple Silicon / Intel | `.dmg`（未签名，首次打开在「隐私与安全性」选「仍要打开」） |
| Linux | x64 | AppImage（免安装）/ `.deb` |

Windows 需要 WebView2（Windows 10/11 通常已内置）；Pandoc 为可选依赖（Word / LaTeX / EPUB 导入导出用）。

## 功能

- 所见即所得、源码模式（Ctrl+/）、分栏预览（Ctrl+Shift+M）；多标签页、Ctrl+P 快速打开
- 文件树 / 文档列表切换、可折叠大纲、文件夹全文搜索（区分大小写 / 全字 / 正则）、查找替换（正则捕获组）
- 完整的 Typora 风格菜单：标题升降、表格行列操作、代码块工具、任务列表、高亮 / 上标 / 下标 / 下划线 / 注释 / 内联公式、链接引用、脚注、目录、警告框、导出复用、编码重开、属性面板
- 专注模式（F8）、打字机模式（F9），三种编辑模式均生效
- 中文 IME 优化、语法提示（英文重复词、中文标点误用）、拼写检查
- 公式（KaTeX）、mermaid / flow / sequence 图表（大文档按视口懒渲染）
- 导出 HTML / PDF（原生，带页眉页脚）/ PNG / Word / LaTeX / EPUB；导入 Word / LaTeX / HTML / EPUB / ODT / RTF / MediaWiki / RST / Textile / OPML
- 本地图片（相对路径 / 图片尺寸语法 / Markdown ↔ HTML 互转）、内置 HTTP 图床
- 应用内检查更新（HTTPS + MD5 校验，Windows / AppImage 可重启更新）
- 主题：内置浅色 / 深色 + 用户 CSS 主题热加载；界面语言：简体中文 / English

## 性能

746KB（约 75 万字符）Markdown 文档实测：输入延迟从 3922ms/键 降到约 220ms/键（约 17 倍）。同机同探针 `node scripts/ui-probe/perf.cjs`，细节见 `docs/TECH_STACK.md`。

## 技术栈

<div align="center">

[![Tauri 2](https://img.shields.io/badge/Tauri-2-24c8db?style=flat-square&logo=tauri&logoColor=white)](https://tauri.app)
[![Rust](https://img.shields.io/badge/Rust-2021-dea584?style=flat-square&logo=rust&logoColor=white)](https://www.rust-lang.org)
[![React 19](https://img.shields.io/badge/React-19-61dafb?style=flat-square&logo=react&logoColor=black)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Vite 8](https://img.shields.io/badge/Vite-8-646cff?style=flat-square&logo=vite&logoColor=white)](https://vite.dev)
[![Milkdown 7](https://img.shields.io/badge/Milkdown-7-1d1d1f?style=flat-square)](https://milkdown.dev)
[![CodeMirror 6](https://img.shields.io/badge/CodeMirror-6-d30707?style=flat-square)](https://codemirror.net)
[![KaTeX](https://img.shields.io/badge/KaTeX-329e2d?style=flat-square)](https://katex.org)
[![mermaid](https://img.shields.io/badge/mermaid-ff3670?style=flat-square&logo=mermaid&logoColor=white)](https://mermaid.js.org)
[![Go 1.23](https://img.shields.io/badge/Go-1.23-00add8?style=flat-square&logo=go&logoColor=white)](https://go.dev)
[![MySQL](https://img.shields.io/badge/MySQL-4479a1?style=flat-square&logo=mysql&logoColor=white)](https://www.mysql.com)
[![Redis](https://img.shields.io/badge/Redis-dc382d?style=flat-square&logo=redis&logoColor=white)](https://redis.io)

</div>


Tauri 2 · Rust · React 19 · TypeScript · Vite 8 · Milkdown 7（ProseMirror）· CodeMirror 6 · KaTeX · mermaid · flowchart.js · js-sequence-diagrams · Go 1.23（官网后端）· MySQL · Redis

## 开发

需要 Node.js 26.15（见 `.nvmrc`）、Rust、Go 1.23+；Linux 构建还需 WebKitGTK / GTK 开发库，详见 `docs/BUILD.md`。

```bash
npm install && npm run hooks:install   # 装依赖与 git 钩子（pre-push 跑许可红线检查）
npm run dev            # 只跑 Vite（界面调试）
npm run tauri dev      # 完整桌面端（改代码后重启，见 AGENTS.md 坑 6）
npm test               # 解析层单测（node 内置 runner）
cd src-tauri && cargo test   # Rust 单测
npm run probe          # 无头 Chromium 界面行为自查（先起 npm run dev）
npx tsc --noEmit       # 前端类型检查
npm run license:check  # 许可红线：依赖许可 + 专有资源 + 版权文本
npm run build:win      # Windows 三架构包（x64 / ARM64 / x86）
npm run build:linux    # Linux x64（deb + AppImage）
npm run build:mac      # macOS（arm64 + x64，需 macOS 主机；CI: .github/workflows/build-macos.yml）
```

官网与反馈后端：`site/`（React + Vite 静态站，`npm run site:build` 预渲染 + JSON-LD）、`server/`（Go + MySQL + Redis，`cd server && go test ./...`）；发布检查 `npm run site:check -- --deploy`。详见 `site/README.md`、`server/README.md`。

## 文档

| 文件 | 内容 |
| --- | --- |
| `AGENTS.md` | 项目记忆（约定 / 坑 / 当前状态） |
| `docs/PRD.md` | 产品需求 |
| `docs/ROADMAP.md` | 开发计划与进度 |
| `docs/TECH_STACK.md` | 技术选型与关键实现 |
| `docs/TYPORA_PARITY.md` | 界面对照表（界面唯一权威） |
| `docs/REGRESSION.md` | 回归清单 |
| `docs/BUILD.md` | 构建 / 交叉编译细节 |

## 许可

公开源码、保留所有权利（无 LICENSE 文件）；未经作者许可不得复制、修改、反编译或再分发源代码与安装包。安装包可自由下载使用。

界面排版、主题与外壳为自写实现；第三方依赖遵循各自的开源许可（mermaid MIT、flowchart.js MIT、js-sequence-diagrams BSD-2-Clause、KaTeX MIT 等，详见「帮助 → 许可与出处」）。
