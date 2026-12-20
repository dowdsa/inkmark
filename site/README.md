# inkmark 官网（React + Vite 静态站）

`site/` 是官网的 React 前端工程：**React 19 + TypeScript + Vite，纯静态构建、不需要后端服务**，页面为黑白简约风格，不展示界面截图/录屏（`public/assets` 里的素材保留给分享图和素材归档）。
生产构建产物在 `site/dist/`，丢到任意静态托管就能用。目录：

```text
site/
├── index.html                 Vite 入口（标题/描述/og:image/favicon + #root）
├── src/App.tsx                官网页面（首屏/功能/性能/主题/安装/页脚）
├── src/data.tsx               功能卡片与特性清单数据
├── src/config.ts              发布数据 RELEASE + PLATFORMS 三平台下载配置（部署时只改这里）
├── src/faq.ts                 常见问题（页面可见内容 + JSON-LD 共用）
├── src/seo.ts                 JSON-LD 结构化数据（WebSite / SoftwareApplication / FAQPage）
├── src/entry-server.tsx       构建时预渲染入口（renderToString）
├── src/styles.css             站点样式
├── src/main.tsx               React 挂载入口
├── public/assets/             静态资源：截图、演示片、分享图
├── public/latest.json         应用「检查更新」读的清单
├── public/download/           安装包放这里（默认下载地址指向它）
├── public/robots.txt          搜索引擎抓取规则 + sitemap 声明
├── public/sitemap.xml         站点地图
├── public/llms.txt            AI 抓取摘要（https://llmstxt.org 约定）
├── public/llms-full.txt       AI 抓取完整产品说明
├── movie/                     Remotion 工程（独立 package.json，重渲染演示片用）
└── dist/                      npm run site:build 的产物（已 gitignore）
```

## 本地预览

```bash
npm run site:dev       # Vite 开发服务器，打开 http://localhost:5173/
npm run site:build     # 类型检查 + 构建到 site/dist
cd site/dist && python3 -m http.server 8080   # 预览生产构建
```

演示片是 `preload="none"` + 进视口才加载的，**用 `file://` 直接双击 index.html 看不到它**，必须起个 http 服务。

## SEO / GEO

`npm run site:build` 会做完整的三步构建：

1. Vite 构建客户端资源到 `site/dist/`
2. Vite SSR 构建 `src/entry-server.tsx` 到 `site/.ssr/`
3. `scripts/prerender-site.cjs` 把 React 页面正文用 `renderToString` 写进 `site/dist/index.html`，并注入 JSON-LD（`WebSite` / `SoftwareApplication` / `FAQPage`）

这样不执行 JS 的搜索引擎与 AI 抓取器也能直接看到完整正文、FAQ 和结构化数据。客户端在生产构建里检测到 `#root` 已有内容时走 `hydrateRoot`，开发服务器仍走 `createRoot`。

静态文件：`site/public/robots.txt`、`sitemap.xml`、`llms.txt`、`llms-full.txt` 会由 Vite 原样复制到 `site/dist/`。`npm run site:check -- --deploy` 会校验这些文件、`site:build` 预渲染管线和产物里的 JSON-LD；上线后提交 Google Search Console / Bing Webmaster / 百度站长即可。

## 部署

三种都行，选一个：

| 方式 | 做法 |
| --- | --- |
| **Gitee Pages** | 本地 `npm run site:build`，把 `site/dist/` 推到 Pages 分支（或把部署目录指向构建产物） |
| **Cloudflare Pages / Vercel** | 构建命令填 `npm run site:build`，输出目录填 `site/dist` |
| **任意静态空间 / 对象存储** | 把 `site/dist/` 整个目录传上去即可 |

## 下载地址怎么配

`site/src/config.ts` 只有这两处需要改：

```ts
export const RELEASE = {
  version: '0.1.1',
  size: '5.22 MiB',
  md5: '<安装包的 MD5>',
  url: './download/inkmark_0.1.1_x64-setup.exe',   // ← 或换成网盘/Release 直链
  name: 'inkmark_0.1.1_x64-setup.exe',
}
```

`PLATFORMS` 是下载栏目的三平台卡片（Windows / macOS / Linux）。Windows 用 `variants` 列出三个架构：

```ts
variants: [
  { id: 'x64',   label: 'x64（64 位 · 推荐）', url: RELEASE.url, fileName: RELEASE.name, size: RELEASE.size, md5: RELEASE.md5, version: RELEASE.version, available: true },
  { id: 'arm64', label: 'ARM64',              url: './download/inkmark_0.1.1_arm64-setup.exe', fileName: '...', size: '5.19 MiB', md5: '...', version: '0.1.1', available: true },
  { id: 'x86',   label: 'x86（32 位）',        url: './download/inkmark_0.1.1_x86-setup.exe',   fileName: '...', size: '5.21 MiB', md5: '...', version: '0.1.1', available: true },
]
```

Linux 与 macOS 同样用 `variants` 列出 AppImage/deb 与 Apple Silicon/Intel DMG。`available: false` 时页面显示禁用按钮
「暂未提供安装包」，不放空链接。`npm run build:win` / `npm run build:linux` / `npm run build:mac` 会把对应安装包
自动放进 `site/public/download/`；没有 Mac 时用 `.github/workflows/build-macos.yml` 在 GitHub Actions 的 macOS runner
构建，再把下载的 DMG 放进 `site/public/download/` 并同步 `RELEASE` / `PLATFORMS` 里的 md5 与 size。

- **放本站**：把安装包拷进 `site/public/download/` 并一起提交（Windows/Linux 安装包都在这里）。Linux 已提供 AppImage/deb；macOS 需在 macOS 主机构建后填入。
  每次出包后同步更新 `version / size / md5 / url` 四处。
- **挂外部**：`url` 换成完整直链（网盘/对象存储/Releases），就不用把二进制塞进仓库。

出包后拿到 MD5：`md5sum site/public/download/inkmark_0.1.1_*-setup.exe`。

## 检查更新怎么接

应用里的「检查更新」（启动 2 秒后静默一次 + 帮助菜单手动）读的就是 `site/public/latest.json`：

```json
{ "version": "0.1.2", "url": "https://inkmark.lhaox.com/#download", "notes": "这一版改了什么" }
```

三个字段：`version` 逐段数值比（`0.1.2 > 0.1.1`，比当前版本不高就不提示）、`url` 是模态框「前往下载」打开的地址、
`notes` 可选。**`url` 必须是完整地址**——清单是应用直接读的，相对路径点了没地方去。

官网域名为 `https://inkmark.lhaox.com`：`src/App.tsx` 的 `UPDATE_URL` 已指向 `https://inkmark.lhaox.com/latest.json`，
`site/public/latest.json` 的 `url` 已指向该域名的下载栏目（`/#download`，多架构共用一个入口）。部署后把 `site/dist/` 上传到该域名即可；
如果之后换域名，这三处（`UPDATE_URL`、`latest.json` 的 `url`、`site/index.html` 的 `og:image`/`canonical`/`og:url`）要一起改，并重新打包安装包。

发新版时的顺序：出包 → 拷进 `site/public/download/` → 更新 `site/public/latest.json` 和 `site/src/config.ts` 的 `RELEASE` → `npm run site:build` → 部署 `site/dist/` → 重新打包（带新的 `UPDATE_URL`）。

## 截图怎么更新

截图是**用探针那套基础设施拍的真实界面**（无头 Chromium + Tauri IPC 桩），不是手工截图，
所以 UI 改了重跑一次就行：

```bash
npm run dev                       # 另开一个终端
npm run shots                     # → site/public/assets/editor-{light,dark}.png
```

脚本在 `scripts/ui-probe/shots.cjs`：会把扩展语法开关、图表开关打开，侧栏切到大纲，
镜头对准「代码块 + 扩展语法 + mermaid 图」那一段。

## 首屏那段录屏怎么重生成

```bash
npm run dev              # 另开终端，先把 Vite 起在 1420
npm run record:demo      # → site/public/assets/demo.mp4 + demo-poster.jpg
```

脚本是 `scripts/ui-probe/record-demo.cjs`：在无头 Chromium 里用探针那套 IPC 打桩跑真实界面，
`recordVideo` 录原片到 `/tmp`，再用系统 ffmpeg 裁掉白屏、转 H.264 交付。
镜头编排固定五拍：打开文档 → 逐字输入中文 → 停在渲染出的 mermaid 图上 → 滚到表格 → 深色再切回浅色。

三个踩过的坑，改脚本前先看：

1. **`browser.close()` 会吞掉片尾**。第一次录完原片 13.88s / 墙钟 18.04s，缺的正好是最后 4 秒——
   主题切换那一整段根本没进视频，而画面看起来"正常"，只有逐帧量灰度才发现。必须**先 `page.close()` 让视频流 flush**，
   再 `video.path()`，最后才关 browser。
2. **原片没有时长头**（Playwright 的 webm 常态），`ffprobe` 的 duration 是 N/A。
   要 `-count_frames` 数帧算时长；裁白屏的 `-ss` 也得按 `offset × 视频时长 / 墙钟` 换算，不能直接用墙钟秒数。
3. **Remotion 的 `npx remotion ffmpeg` 透传不接受 `-filter` 复合参数**（报 Invalid argument），
   这台机器系统 ffmpeg 在 PATH 里，直接用系统的。

诚实性：第 2 拍是 `keyboard.type()` 的**程序化逐字输入，不是中文输入法组合**，
所以画面、文案、文件名里都不许出现「IME／输入法」字样；站点图注也照这个写了。
第 3 拍原本想拍「点图进代码、改一行、图重渲」，实测点图能选中代码块，但再点第二下想把光标送进
CodeMirror 时 NodeSelection 会被取消、输入落不进去 —— 那是应用侧的事（`AGENTS.md` 6.5.4），
不为宣传片改编辑器行为，所以只拍「图已经渲染出来」。

## perf 那段演示片怎么重渲染

`site/movie/` 是一个**独立的 Remotion 工程**（自己的 package.json / node_modules，故意不并进主应用，
免得 Tauri 应用的依赖图里混进视频工具链）。产物 `site/public/assets/perf-curve.mp4` + 同名 poster 要一起提交。

```bash
cd site/movie && npm install          # 一次性；首次渲染还会自己下一个 headless shell（~99MB，缓存在 ~/.remotion）
npm run movie                         # 在仓库根跑：重渲染视频 + poster → site/public/assets/
npm run studio                        # 在 site/movie 里跑：Remotion Studio，拖时间轴调动画用这个
```

- **数据都在 `src/data.ts`**，注释标了出处（commit 3667d68 与 `scripts/ui-probe/perf.cjs`）。
  改数字要同时改站点的 perf 卡片（`src/App.tsx` 里 Counter 的 target），两边不一致比难看更糟。
- 复跑实测：`npm run dev` 之后 `node scripts/ui-probe/perf.cjs 30`（2026-10-12 本机复测 264ms/键，
  和当初记的 ~220 是同一台机器的波动区间，取整沿用 220）。
- 配色抄 `src/styles.css` 的 `:root`，别在 `PerfCurve.tsx` 里另起一套。
- 站点侧是 `preload="none"` + IntersectionObserver 进视口才下载，`prefers-reduced-motion` 下不播
  （poster 就是片子的最后一帧，静止也能看懂）——所以 **poster 必须渲染最后一帧**（`--frame=262`）。

## 公开分发

安装包与仓库均已替换掉 Typora 的专有资源（CSS/字体/图表库），**可以公开分发**。
细节见仓库根目录 `AGENTS.md` 第 2 节「许可红线」（已拆除）。

## 发布数据散在五个地方 —— 用 `npm run site:check` 顶住

版本 / 大小 / MD5 / 下载地址同时存在于 `package.json`、`tauri.conf.json`、`Cargo.toml`、
`site/public/latest.json`、`site/src/config.ts` 的 `RELEASE`；页面数据全部从 config 读取，不再写死兜底值。
手写一定漂，所以有零依赖的检查脚本 `scripts/site-check.cjs`：

```bash
npm run site:check                    # 一致性：五处版本、MD5/大小对真实包、App 是否从 RELEASE 读取、三平台覆盖、资源存在
npm run site:check -- --deploy        # 部署前：额外查「只有部署时才能定」的三项（见下）
```

出包后的动作顺序：拷包进 `site/public/download/` → 更新 `site/src/config.ts` 的 `RELEASE` 五个字段 +
`site/public/latest.json` → `npm run site:build` → `npm run site:check` 绿了再提交。
**它会自己算 MD5 和 MiB 跟你写的对不对**，不用手抄。

`--deploy` 专门盯三处「上线时必须和域名对齐」的地方，没改就拒绝通过：

1. `site/index.html` 的 `og:image` —— 爬虫不解析相对路径，必须是 `https://inkmark.lhaox.com/assets/og.png`
2. `site/public/latest.json` 的 `url` —— 应用直接读它，必须是该域名下的完整地址（当前指向 `/#download`，让三架构用户自己选对应安装包）
3. `src/App.tsx` 的 `UPDATE_URL` —— 必须是 `https://inkmark.lhaox.com/latest.json`

## 分享图（og:image）怎么重生成

```bash
node scripts/ui-probe/og-image.cjs     # → site/public/assets/og.png（1200×630）
```

**不是截官网页面**，是单独设计的一张卡片（脚本里内联 HTML，配色照抄 `site/src/styles.css` 的 `:root`，
右侧内联真实界面截图 `editor-dark.png`）。官网改了文案/数据时要记得同步它，它不在 `site:check` 的覆盖范围内。
坑：脚本里用 `page.setContent()` 渲染，页面 origin 是 `about:blank`，**Chromium 会拒绝加载 `file://` 子资源**
（截图区变成碎图占位符），所以图片是以 base64 data URI 内联进去的。

## 待办（2026-10-12 实测核对过，动官网前先扫这里）

### 已修（2026-10-12）

- [x] **hero 缺真实演示**：首屏下面加了 `#demo` 一节，放真实界面录屏（`npm run record:demo`，见上面一节）。
      录屏里顺带暴露了两个应用侧的观感问题，已记进 `AGENTS.md` 6.5.25 / 6.5.26（深色主题下代码块头部仍是白底、
      编辑器获焦时正文外圈有一圈黑色 focus ring），**没在站点侧偷偷遮**。
- [x] **按现状部署会 404**：`.gitignore` 排除了 `site/public/download/*.exe`，而 `RELEASE.url` 默认指向本站 ——
      现在 `site:check` 会在「相对地址 + 文件不在」时直接报错，不再靠人记。
- [x] **仓库/反馈链接**：项目已改为闭源公开使用，导航与页脚不展示仓库入口，已移除 `SITE` 配置。
- [x] **没有 `og:image`**：见上面「分享图」一节（部署前要换绝对地址，`--deploy` 会拦）。
- [x] **禁用 JS 时数据是「—」、下载按钮指向一个目录**：旧静态单页版已把真实数据写进静态兜底值；
      React 版所有数据从 `src/config.ts` 读取，禁用 JS 时仅显示 `<noscript>` 提示。
- [x] **首屏下滑指示是 `<span onclick>`**（键盘点不动）：换成 `<a href="#features">` + `:focus-visible` 描边。
- [x] `latest.json` 的相对 url：进了 `--deploy` 检查清单。

### 还没做（有意留下的，不是漏了）

- [ ] **六张功能卡各配 3–5s 微循环**：`site/movie` 那个工程能复用，但要先想清楚每格真的要说什么，
      不然不如现在的 CSS 动效 —— 没想清楚之前不做。
- [ ] **两张截图 81KB×2 可以换 WebP/AVIF**：大约省一半，代价是 `<picture>` 降级要多写一层；
      现在首屏总共 164KB，不急。
- [ ] **hero 演示片不能声称演示了输入法**：录屏用的是 `keyboard.type()` 程序化输入，
      不是真的中文 IME 组合过程。文案与文件名里都不要出现「IME／输入法」。
