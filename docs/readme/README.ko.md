<div align="center">

# inkmark

[![Website](https://img.shields.io/badge/공식%20사이트-inkmark.lhaox.com-0071e3?style=flat-square)](https://inkmark.lhaox.com)
[![Platform](https://img.shields.io/badge/지원%20OS-Windows%20%7C%20macOS%20%7C%20Linux-1d1d1f?style=flat-square)](#설치)
[![Version](https://img.shields.io/badge/버전-0.3.0-2ea44f?style=flat-square)](https://inkmark.lhaox.com/changelog.html)
[![License](https://img.shields.io/badge/라이선스-All%20rights%20reserved-6e6e73?style=flat-square)](#라이선스)

[![TypeScript](https://img.shields.io/badge/TypeScript-55%25-3178c6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Rust](https://img.shields.io/badge/Rust-14%25-dea584?style=flat-square&logo=rust&logoColor=white)](https://www.rust-lang.org)
[![JavaScript](https://img.shields.io/badge/JavaScript-13%25-f7df1e?style=flat-square&logo=javascript&logoColor=black)](https://developer.mozilla.org/docs/Web/JavaScript)
[![CSS](https://img.shields.io/badge/CSS-11%25-663399?style=flat-square&logo=css3&logoColor=white)](https://developer.mozilla.org/docs/Web/CSS)
[![Go](https://img.shields.io/badge/Go-4%25-00add8?style=flat-square&logo=go&logoColor=white)](https://go.dev)
[![HTML](https://img.shields.io/badge/HTML-1%25-e34c26?style=flat-square&logo=html5&logoColor=white)](https://developer.mozilla.org/docs/Web/HTML)
[![NSIS](https://img.shields.io/badge/NSIS-2%25-1d1d1f?style=flat-square)](https://nsis.sourceforge.io)
[![Shell](https://img.shields.io/badge/Shell-89e051?style=flat-square&logo=gnubash&logoColor=white)](https://www.gnu.org/software/bash/)
[![Dockerfile](https://img.shields.io/badge/Dockerfile-384d54?style=flat-square&logo=docker&logoColor=white)](https://www.docker.com)

[中文](../../README.md) · [English](README.en.md) · [日本語](README.ja.md) · **한국어**

</div>

Typora를 참고한 데스크톱 Markdown 편집기(WYSIWYG)입니다. 중국어 입력과 대용량 문서 성능에 최적화했고, 로컬 저장 기반으로 클라우드·계정·데이터 수집이 없습니다.

## 설치

[inkmark.lhaox.com](https://inkmark.lhaox.com/#download)에서 각 OS용 설치 파일을 내려받으세요:

| OS | 아키텍처 | 설치 파일 |
| --- | --- | --- |
| Windows | x64 / ARM64 / x86 | NSIS `.exe` (서명 없음, SmartScreen에서 「추가 정보 → 실행」) |
| macOS | Apple Silicon / Intel | `.dmg` (서명 없음, 첫 실행 시 「개인정보 보호 및 보안」에서 허용) |
| Linux | x64 | AppImage (포터블) / `.deb` |

Windows는 WebView2가 필요합니다(Windows 10/11은 보통 기본 포함). Pandoc은 선택 사항(Word / LaTeX / EPUB 가져오기·내보내기).

## 기능

- WYSIWYG, 소스 모드(Ctrl+/), 분할 미리보기(Ctrl+Shift+M), 탭, Ctrl+P 빠른 열기
- 파일 트리 / 문서 목록 전환, 접이식 개요, 폴더 전체 검색(대소문자 / 단어 / 정규식), 찾기·바꾸기(정규식 캡처 그룹)
- Typora 스타일 메뉴 완비: 제목 승격/강등, 표 행·열 편집, 코드 블록 도구, 작업 목록, 하이라이트 / 위첨자 / 아래첨자 / 밑줄 / 주석 / 인라인 수식, 링크 참조, 각주, 목차, 경고 상자, 내보내기 재사용, 인코딩 지정으로 다시 열기, 속성 패널
- 집중 모드(F8)와 타자기 모드(F9)가 세 가지 편집 모드 모두에서 동작
- 중국어 IME 최적화, 문법 힌트(영어 중복 단어, 중국어 문장부호 오용), 맞춤법 검사
- 수식(KaTeX), mermaid / flow / sequence 다이어그램(대용량 문서는 뷰포트 근처만 렌더링)
- 내보내기 HTML / PDF(네이티브, 머리글·바닥글)/ PNG / Word / LaTeX / EPUB, 가져오기 Word / LaTeX / HTML / EPUB / ODT / RTF / MediaWiki / RST / Textile / OPML
- 로컬 이미지(상대 경로, 크기 문법, Markdown ↔ HTML 변환), HTTP 이미지 호스팅 업로드
- 앱 내 업데이트 확인(HTTPS + MD5 검증, Windows / AppImage는 재시작으로 업데이트)
- 테마: 내장 라이트 / 다크 + 사용자 CSS 테마 핫 리로드, UI 언어: 简体中文 / English

## 성능

746KB(약 75만 자) Markdown 문서 실측: 키 입력 지연이 3922ms에서 약 220ms로 감소(약 17배). 같은 환경·같은 프로브(`node scripts/ui-probe/perf.cjs`), 자세한 내용은 `docs/TECH_STACK.md`.

## 기술 스택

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


Tauri 2 · Rust · React 19 · TypeScript · Vite 8 · Milkdown 7(ProseMirror) · CodeMirror 6 · KaTeX · mermaid · flowchart.js · js-sequence-diagrams · Go 1.23(사이트 백엔드) · MySQL · Redis

## 개발

Node.js 26.15(`.nvmrc`), Rust, Go 1.23+가 필요합니다. Linux 빌드에는 WebKitGTK / GTK 개발 라이브러리도 필요합니다(`docs/BUILD.md`).

```bash
npm install && npm run hooks:install   # 의존성 + git 훅 (pre-push 라이선스 검사)
npm run dev            # Vite만 실행 (UI 디버깅)
npm run tauri dev      # 데스크톱 앱 전체 (변경 후 재시작)
npm test               # 파서 단위 테스트 (node:test)
cd src-tauri && cargo test   # Rust 단위 테스트
npm run probe          # 헤드리스 Chromium UI 프로브 (먼저 npm run dev)
npx tsc --noEmit       # TypeScript 타입 검사
npm run license:check  # 라이선스 검사
npm run build:win      # Windows x64 / ARM64 / x86
npm run build:linux    # Linux x64 (deb + AppImage)
npm run build:mac      # macOS arm64 + x64 (macOS 호스트 필요, CI: .github/workflows/build-macos.yml)
```

공식 사이트와 피드백 백엔드: `site/`(React + Vite 정적 사이트, `npm run site:build`로 프리렌더 + JSON-LD)와 `server/`(Go + MySQL + Redis). 배포 전 검사 `npm run site:check -- --deploy`. 자세한 내용은 `site/README.md`, `server/README.md`.

## 문서

| 파일 | 내용 |
| --- | --- |
| `AGENTS.md` | 프로젝트 메모 (규칙 / 함정 / 현재 상태) |
| `docs/PRD.md` | 제품 요구사항 |
| `docs/ROADMAP.md` | 개발 계획과 진행 상황 |
| `docs/TECH_STACK.md` | 기술 선택과 핵심 구현 |
| `docs/TYPORA_PARITY.md` | UI 대조표 (UI의 유일한 기준) |
| `docs/REGRESSION.md` | 회귀 테스트 목록 |
| `docs/BUILD.md` | 빌드 / 크로스 컴파일 세부 사항 |

## 라이선스

소스는 공개되어 있지만 모든 권리를 보유합니다(LICENSE 파일 없음). 저자의 허가 없이 소스나 설치 파일을 복제·수정·역컴파일·재배포할 수 없습니다. 설치 파일은 자유롭게 다운로드하여 사용할 수 있습니다.

UI 레이아웃, 테마, 셸은 자체 구현이며, 서드파티 의존성은 각 오픈소스 라이선스를 따릅니다(mermaid MIT, flowchart.js MIT, js-sequence-diagrams BSD-2-Clause, KaTeX MIT 등. 도움말 → 라이선스 참고).
