<div align="center">

# inkmark

[![Website](https://img.shields.io/badge/公式サイト-inkmark.lhaox.com-0071e3?style=flat-square)](https://inkmark.lhaox.com)
[![Platform](https://img.shields.io/badge/対応OS-Windows%20%7C%20macOS%20%7C%20Linux-1d1d1f?style=flat-square)](#インストール)
[![Version](https://img.shields.io/badge/バージョン-0.3.0-2ea44f?style=flat-square)](https://inkmark.lhaox.com/changelog.html)
[![License](https://img.shields.io/badge/ライセンス-All%20rights%20reserved-6e6e73?style=flat-square)](#ライセンス)

[![TypeScript](https://img.shields.io/badge/TypeScript-55%25-3178c6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Rust](https://img.shields.io/badge/Rust-14%25-dea584?style=flat-square&logo=rust&logoColor=white)](https://www.rust-lang.org)
[![JavaScript](https://img.shields.io/badge/JavaScript-13%25-f7df1e?style=flat-square&logo=javascript&logoColor=black)](https://developer.mozilla.org/docs/Web/JavaScript)
[![CSS](https://img.shields.io/badge/CSS-11%25-663399?style=flat-square&logo=css3&logoColor=white)](https://developer.mozilla.org/docs/Web/CSS)
[![Go](https://img.shields.io/badge/Go-4%25-00add8?style=flat-square&logo=go&logoColor=white)](https://go.dev)
[![HTML](https://img.shields.io/badge/HTML-1%25-e34c26?style=flat-square&logo=html5&logoColor=white)](https://developer.mozilla.org/docs/Web/HTML)
[![NSIS](https://img.shields.io/badge/NSIS-2%25-1d1d1f?style=flat-square)](https://nsis.sourceforge.io)
[![Shell](https://img.shields.io/badge/Shell-89e051?style=flat-square&logo=gnubash&logoColor=white)](https://www.gnu.org/software/bash/)
[![Dockerfile](https://img.shields.io/badge/Dockerfile-384d54?style=flat-square&logo=docker&logoColor=white)](https://www.docker.com)

[中文](../../README.md) · [English](README.en.md) · **日本語** · [한국어](README.ko.md)

</div>

Typora を参考にしたデスクトップ Markdown エディター（WYSIWYG）。中国語入力と大きな文書のパフォーマンスに最適化。ローカル保存で、クラウド・アカウント・データ収集はありません。

## インストール

[inkmark.lhaox.com](https://inkmark.lhaox.com/#download) から各 OS のインストーラーをダウンロード：

| OS | アーキテクチャ | パッケージ |
| --- | --- | --- |
| Windows | x64 / ARM64 / x86 | NSIS `.exe`（未署名。SmartScreen で「詳細情報 → 実行」） |
| macOS | Apple Silicon / Intel | `.dmg`（未署名。初回起動時は「プライバシーとセキュリティ」で許可） |
| Linux | x64 | AppImage（ポータブル）/ `.deb` |

Windows は WebView2 が必要（Windows 10/11 は通常プリインストール済み）。Pandoc はオプション（Word / LaTeX / EPUB の入出力に使用）。

## 機能

- WYSIWYG、ソースモード（Ctrl+/）、分割プレビュー（Ctrl+Shift+M）。タブ、Ctrl+P クイックオープン
- ファイルツリー / ドキュメントリスト切替、折りたたみアウトライン、フォルダ全文検索（大文字小文字 / 単語単位 / 正規表現）、検索置換（正規表現キャプチャ）
- Typora 風メニューを網羅：見出し昇降、表の行列入替、コードブロックツール、タスクリスト、ハイライト / 上付き / 下付き / 下線 / コメント / インライン数式、リンク参照、脚注、目次、警告ボックス、エクスポート再利用、文字コード指定で再オープン、プロパティ
- 集中モード（F8）とタイプライターモード（F9）は 3 つの編集モードすべてで有効
- 中国語 IME 最適化、文法ヒント（英語の重複語・中国語句読点の誤用）、スペルチェック
- 数式（KaTeX）、mermaid / flow / sequence 図（大きな文書ではビューポート近傍のみ描画）
- エクスポート HTML / PDF（ネイティブ、ヘッダー・フッター付き）/ PNG / Word / LaTeX / EPUB。インポート Word / LaTeX / HTML / EPUB / ODT / RTF / MediaWiki / RST / Textile / OPML
- ローカル画像（相対パス / サイズ構文 / Markdown ↔ HTML 相互変換）、HTTP 画像ホスティングへのアップロード
- アプリ内アップデート確認（HTTPS + MD5 検証、Windows / AppImage は再起動で更新）
- テーマ：内蔵ライト / ダーク + ユーザー CSS テーマのホットリロード。UI 言語：簡体字中国語 / English

## パフォーマンス

746KB（約 75 万文字）の Markdown 文書での実測：キー入力遅延は 3922ms から約 220ms へ（約 17 倍）。同一環境・同一プローブ（`node scripts/ui-probe/perf.cjs`）。詳細は `docs/TECH_STACK.md`。

## 技術スタック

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


Tauri 2 · Rust · React 19 · TypeScript · Vite 8 · Milkdown 7（ProseMirror）· CodeMirror 6 · KaTeX · mermaid · flowchart.js · js-sequence-diagrams · Go 1.23（サイトバックエンド）· MySQL · Redis

## 開発

Node.js 26.15（`.nvmrc`）、Rust、Go 1.23+ が必要。Linux ビルドには WebKitGTK / GTK 開発ライブラリも必要（`docs/BUILD.md`）。

```bash
npm install && npm run hooks:install   # 依存関係と git フック（pre-push でライセンス検査）
npm run dev            # Vite のみ（UI デバッグ）
npm run tauri dev      # デスクトップアプリ全体（変更後は再起動）
npm test               # パーサー単体テスト（node:test）
cd src-tauri && cargo test   # Rust 単体テスト
npm run probe          # ヘッドレス Chromium UI プローブ（先に npm run dev）
npx tsc --noEmit       # TypeScript 型チェック
npm run license:check  # ライセンス検査
npm run build:win      # Windows x64 / ARM64 / x86
npm run build:linux    # Linux x64（deb + AppImage）
npm run build:mac      # macOS arm64 + x64（macOS ホスト必須。CI: .github/workflows/build-macos.yml）
```

公式サイトとフィードバックバックエンド：`site/`（React + Vite 静的サイト、`npm run site:build` でプリレンダー + JSON-LD）と `server/`（Go + MySQL + Redis）。公開前チェック `npm run site:check -- --deploy`。詳細は `site/README.md`、`server/README.md`。

## ドキュメント

| ファイル | 内容 |
| --- | --- |
| `AGENTS.md` | プロジェクトメモリ（規約 / 注意点 / 現状） |
| `docs/PRD.md` | 製品要件 |
| `docs/ROADMAP.md` | 開発計画と進捗 |
| `docs/TECH_STACK.md` | 技術選定と主要実装 |
| `docs/TYPORA_PARITY.md` | UI 対照表（UI の唯一の基準） |
| `docs/REGRESSION.md` | リグレッション一覧 |
| `docs/BUILD.md` | ビルド / クロスコンパイル詳細 |

## ライセンス

ソースは公開閲覧可能ですが、全権利を留保します（LICENSE ファイルなし）。著者の許可なくソースやインストーラーの複製・改変・逆コンパイル・再配布はできません。インストーラーは自由にダウンロードして使用できます。

UI レイアウト、テーマ、シェルは自作実装です。サードパーティー依存は各オープンソースライセンスに従います（mermaid MIT、flowchart.js MIT、js-sequence-diagrams BSD-2-Clause、KaTeX MIT など。ヘルプ → ライセンス参照）。
