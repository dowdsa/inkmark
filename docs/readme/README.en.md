<div align="center">

# inkmark

[![Website](https://img.shields.io/badge/Website-inkmark.lhaox.com-0071e3?style=flat-square)](https://inkmark.lhaox.com)
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-1d1d1f?style=flat-square)](#install)
[![Version](https://img.shields.io/badge/Version-0.3.0-2ea44f?style=flat-square)](https://inkmark.lhaox.com/changelog.html)
[![License](https://img.shields.io/badge/License-All%20rights%20reserved-6e6e73?style=flat-square)](#license)

[![TypeScript](https://img.shields.io/badge/TypeScript-55%25-3178c6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Rust](https://img.shields.io/badge/Rust-14%25-dea584?style=flat-square&logo=rust&logoColor=white)](https://www.rust-lang.org)
[![JavaScript](https://img.shields.io/badge/JavaScript-13%25-f7df1e?style=flat-square&logo=javascript&logoColor=black)](https://developer.mozilla.org/docs/Web/JavaScript)
[![CSS](https://img.shields.io/badge/CSS-11%25-663399?style=flat-square&logo=css3&logoColor=white)](https://developer.mozilla.org/docs/Web/CSS)
[![Go](https://img.shields.io/badge/Go-4%25-00add8?style=flat-square&logo=go&logoColor=white)](https://go.dev)
[![HTML](https://img.shields.io/badge/HTML-1%25-e34c26?style=flat-square&logo=html5&logoColor=white)](https://developer.mozilla.org/docs/Web/HTML)
[![NSIS](https://img.shields.io/badge/NSIS-2%25-1d1d1f?style=flat-square)](https://nsis.sourceforge.io)
[![Shell](https://img.shields.io/badge/Shell-89e051?style=flat-square&logo=gnubash&logoColor=white)](https://www.gnu.org/software/bash/)
[![Dockerfile](https://img.shields.io/badge/Dockerfile-384d54?style=flat-square&logo=docker&logoColor=white)](https://www.docker.com)

[中文](../../README.md) · **English** · [日本語](README.ja.md) · [한국어](README.ko.md)

</div>

A Typora-inspired desktop Markdown editor (WYSIWYG). Optimized for Chinese input and large documents. Local-first — no cloud, no account, no data collection.

## Install

Download installers from [inkmark.lhaox.com](https://inkmark.lhaox.com/#download):

| Platform | Architectures | Package |
| --- | --- | --- |
| Windows | x64 / ARM64 / x86 | NSIS `.exe` (unsigned; SmartScreen → More info → Run anyway) |
| macOS | Apple Silicon / Intel | `.dmg` (unsigned; allow in Privacy & Security on first launch) |
| Linux | x64 | AppImage (portable) / `.deb` |

Windows requires WebView2 (usually preinstalled on Windows 10/11); Pandoc is optional (Word / LaTeX / EPUB import & export).

## Features

- WYSIWYG, source mode (Ctrl+/), split preview (Ctrl+Shift+M); tabs, Ctrl+P quick open
- File tree / document list toggle, collapsible outline, folder full-text search (case / whole word / regex), find & replace (regex capture groups)
- Full Typora-style menus: heading promote/demote, table row/column ops, code block tools, task lists, mark / superscript / subscript / underline / comment / inline math, link references, footnotes, TOC, alerts, export reuse, reopen with encoding, properties panel
- Focus mode (F8) and typewriter mode (F9) in all three editor modes
- Chinese IME support, grammar hints (repeated words, Chinese punctuation), spell check
- Math (KaTeX), mermaid / flow / sequence diagrams (lazy-rendered in large docs)
- Export HTML / PDF (native, custom header & footer) / PNG / Word / LaTeX / EPUB; import Word / LaTeX / HTML / EPUB / ODT / RTF / MediaWiki / RST / Textile / OPML
- Local images (relative paths, size syntax, Markdown ↔ HTML conversion), built-in HTTP image host upload
- In-app update check (HTTPS + MD5 verification; restart-to-update on Windows / AppImage)
- Themes: built-in light / dark + hot-reloaded user CSS; UI languages: 简体中文 / English

## Performance

Measured on a 746 KB (~750k chars) Markdown document: keystroke latency dropped from 3922 ms to ~220 ms (~17×). Same machine, same probe (`node scripts/ui-probe/perf.cjs`); see `docs/TECH_STACK.md`.

## Tech Stack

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


Tauri 2 · Rust · React 19 · TypeScript · Vite 8 · Milkdown 7 (ProseMirror) · CodeMirror 6 · KaTeX · mermaid · flowchart.js · js-sequence-diagrams · Go 1.23 (site backend) · MySQL · Redis

## Development

Requires Node.js 26.15 (see `.nvmrc`), Rust, Go 1.23+; Linux builds also need WebKitGTK / GTK dev libraries — see `docs/BUILD.md`.

```bash
npm install && npm run hooks:install   # deps + git hooks (pre-push license check)
npm run dev            # Vite only (UI debugging)
npm run tauri dev      # full desktop app (restart after edits, see AGENTS.md)
npm test               # parser unit tests (node:test)
cd src-tauri && cargo test   # Rust unit tests
npm run probe          # headless Chromium UI probe (start `npm run dev` first)
npx tsc --noEmit       # TypeScript check
npm run license:check  # license red-line check
npm run build:win      # Windows x64 / ARM64 / x86
npm run build:linux    # Linux x64 (deb + AppImage)
npm run build:mac      # macOS arm64 + x64 (macOS host; CI: .github/workflows/build-macos.yml)
```

Website & feedback backend: `site/` (React + Vite static site, prerender + JSON-LD via `npm run site:build`) and `server/` (Go + MySQL + Redis, `cd server && go test ./...`); release check `npm run site:check -- --deploy`. See `site/README.md`, `server/README.md`.

## Docs

| File | Content |
| --- | --- |
| `AGENTS.md` | Project memory (conventions / pitfalls / status) |
| `docs/PRD.md` | Product requirements |
| `docs/ROADMAP.md` | Roadmap & progress |
| `docs/TECH_STACK.md` | Tech choices & key implementations |
| `docs/TYPORA_PARITY.md` | UI parity spec (single source of truth) |
| `docs/REGRESSION.md` | Regression checklist |
| `docs/BUILD.md` | Build / cross-compile details |

## License

Source is publicly visible, all rights reserved (no LICENSE file). No copying, modification, decompilation, or redistribution of source or installers without the author's permission. Installers may be downloaded and used freely.

UI layout, themes and chrome are original implementations; third-party dependencies follow their own open-source licenses (mermaid MIT, flowchart.js MIT, js-sequence-diagrams BSD-2-Clause, KaTeX MIT, etc.; see Help → Licenses).
