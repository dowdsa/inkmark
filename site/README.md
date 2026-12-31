# inkmark 官网（React + Vite 静态站）

`site/` 是官网的 React 前端工程：**React 19 + TypeScript + Vite，纯静态构建、不需要后端服务**，页面为 Apple 编辑式风格（浅灰/白/墨色 + Apple 蓝、大标题、Bento 功能、深色性能舞台、平台切换下载），首屏是可直接输入的在线编辑器演示，右上角主题切换使用 DawnUI 的「日夜切换」滑块；不依赖界面截图/录屏（`public/assets` 只保留 favicon 和分享图）。
生产构建产物在 `site/dist/`，丢到任意静态托管就能用；更新日志是独立页面 `/changelog.html`，首页与更新日志页之间带淡出/淡入过渡动画（`prefers-reduced-motion` 下关闭）。目录：

```text
site/
├── index.html                 首页入口（标题/描述/og:image/favicon + #root）
├── changelog.html             更新日志独立页入口（/changelog.html）
├── feedback.html              问题反馈独立页入口（/feedback.html）
├── src/App.tsx                官网页面（首页 + 更新日志页 + 反馈页共用外壳）
├── src/LiveDemo.tsx           首屏「在线试写」编辑器演示（可编辑 Markdown + 实时预览）
├── src/data.tsx               功能卡片与特性清单数据
├── src/FeedbackPage.tsx       问题反馈页（POST FEEDBACK_API 提交 Bug / 整改建议）
├── src/config.ts              发布数据 RELEASE + PLATFORMS 下载配置 + FEEDBACK_API（部署时只改这里）
├── src/changelog.ts           更新日志数据（版本/日期/新增改进修复，新版本放最上面）
├── src/faq.ts                 常见问题（页面可见内容 + JSON-LD 共用）
├── src/seo.ts                 JSON-LD 结构化数据（WebSite / SoftwareApplication / FAQPage）
├── src/entry-server.tsx       构建时预渲染入口（renderToString）
├── src/styles.css             站点样式
├── src/main.tsx               React 挂载入口
├── public/assets/             静态资源：favicon 与分享图 og.png
├── public/dawnui/             DawnUI「日夜切换」滑块许可 LICENSE.md（PolyForm Noncommercial 1.0.0，非商业使用）
├── public/latest.json         应用「检查更新」读的清单
├── public/download/           安装包放这里（默认下载地址指向它）
├── public/robots.txt          搜索引擎抓取规则 + sitemap 声明
├── public/sitemap.xml         站点地图
├── public/llms.txt            AI 抓取摘要（https://llmstxt.org 约定）
├── public/llms-full.txt       AI 抓取完整产品说明
└── dist/                      npm run site:build 的产物（已 gitignore）
```

## 本地预览

Node 版本见仓库根 `.nvmrc`（nvm 用户先 `nvm use`）。

```bash
npm run site:dev       # Vite 开发服务器，打开 http://localhost:5173/
npm run site:build     # 类型检查 + 构建到 site/dist
cd site/dist && python3 -m http.server 8080   # 预览生产构建
```

构建产物是纯静态文件，可直接用任意 http 服务预览 `site/dist/`。

## 问题反馈

导航「反馈」进入独立页面 `/feedback.html`，填写类型（Bug / 整改建议 / 其他）、标题、详细描述，可选版本/平台/联系方式；提交 `POST /api/feedback`（地址在 `site/src/config.ts` 的 `FEEDBACK_API`，默认相对路径 `/api/feedback`）。开发服务器把 `/api` 代理到 `127.0.0.1:8080`；构建时与首页、更新日志一起预渲染。

后端是同仓库的 `server/`（Go + MySQL + Redis，独立目录，含迁移、频率限制与管理接口；管理后台 `/admin/` 是 React 页面，由 Go embed `server/admin-dist/` 托管，详见 `server/README.md`）。生产建议前端与后端同域名（Nginx 把 `/api/` 反代给 Go），这样相对路径可直接用；若前端拆到别的域名，把 `FEEDBACK_API` 改成后端完整地址，并把该来源加入后端的 `ALLOWED_ORIGINS`。

反馈内容存 MySQL `feedbacks` 表，Redis 只存按 IP 哈希的限流计数；弹窗里的「网站」字段是隐藏蜜罐，后端收到非空值不入库。官网部署本身仍是纯静态，新增的是可选反馈后端。

官网页面加载时自动上报一次浏览量（`POST /api/track/pageview`），点击安装包下载链接时上报下载量（`POST /api/track/download`），只做按天聚合计数、不存 IP 或用户标识；管理后台首页「概览」展示这些统计（`GET /api/admin/stats`），由 Go 后端的 MySQL `page_views` / `downloads` 表提供。

## SEO / GEO

`npm run site:build` 会做完整的三步构建：

1. Vite 构建客户端资源到 `site/dist/`
2. Vite SSR 构建 `src/entry-server.tsx` 到 `site/.ssr/`
3. `scripts/prerender-site.cjs` 把两个页面用 `renderToString` 分别写进 `site/dist/index.html` 与 `site/dist/changelog.html`，首页注入 JSON-LD（`WebSite` / `SoftwareApplication` / `FAQPage`）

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
  version: '0.3.0',
  size: '5.59 MiB',
  md5: '1ceaedcdfc4526c50e36ce9db9f0a457',
  url: './download/inkmark_0.3.0_x64-setup.exe',   // ← 或换成网盘/Release 直链
  name: 'inkmark_0.3.0_x64-setup.exe',
}
```

`PLATFORMS` 是下载栏目的三平台卡片（Windows / macOS / Linux）。Windows 用 `variants` 列出三个架构：

```ts
variants: [
  { id: 'x64',   label: 'x64（64 位 · 推荐）', url: RELEASE.url, fileName: RELEASE.name, size: RELEASE.size, md5: RELEASE.md5, version: RELEASE.version, available: true },
  { id: 'arm64', label: 'ARM64',              url: './download/inkmark_0.3.0_arm64-setup.exe', fileName: '...', size: '5.34 MiB', md5: '...', version: '0.3.0', available: true },
  { id: 'x86',   label: 'x86（32 位）',        url: './download/inkmark_0.3.0_x86-setup.exe',   fileName: '...', size: '5.37 MiB', md5: '...', version: '0.3.0', available: true },
]
```

Linux 与 macOS 同样用 `variants` 列出 AppImage/deb 与 Apple Silicon/Intel DMG。`available: false` 时页面显示禁用按钮
「暂未提供安装包」，不放空链接。`npm run build:win` / `npm run build:linux` / `npm run build:mac` 会把对应安装包
自动放进 `site/public/download/`；没有 Mac 时用 `.github/workflows/build-macos.yml` 在 GitHub Actions 的 macOS runner
构建，再把下载的 DMG 放进 `site/public/download/` 并同步 `RELEASE` / `PLATFORMS` 里的 md5 与 size。

- **放本站**：把安装包拷进 `site/public/download/` 并一起提交（Windows/Linux 安装包都在这里）。Linux 已提供 AppImage/deb；macOS 需在 macOS 主机构建后填入。
  每次出包后同步更新 `version / size / md5 / url` 四处。
- **挂外部**：`url` 换成完整直链（网盘/对象存储/Releases），就不用把二进制塞进仓库。

出包后拿到 MD5：`md5sum site/public/download/inkmark_0.3.0_*-setup.exe`。

## 检查更新怎么接

应用里的「检查更新」（启动 2 秒后静默一次 + 帮助菜单手动）读的就是 `site/public/latest.json`：

```json
{
  "version": "0.3.0",
  "url": "https://inkmark.lhaox.com/#download",
  "notes": "这一版改了什么",
  "downloads": {
    "windows-x64": {
      "url": "https://inkmark.lhaox.com/download/inkmark_0.3.0_x64-setup.exe",
      "fileName": "inkmark_0.3.0_x64-setup.exe",
      "md5": "1ceaedcdfc4526c50e36ce9db9f0a457",
      "size": 5862687
    }
  }
}
```

`version` 逐段数值比（`0.3.0 > 0.1.1`，比当前版本不高就不提示）；`notes` 可选；
`downloads` 按平台键提供应用内更新包：`windows-x64 / windows-arm64 / windows-x86 / macos-arm64 / macos-x64 / linux-appimage / linux-deb`，
每项含完整 `url`、`fileName`、`md5`、`size`（字节）。应用点「立即更新」后下载到本地并校验 MD5/大小，完成后「重启更新」；
`windows-*` 安装器带 `/S /UPDATE /R` 静默原地升级并重启。
`url` 仍是下载栏目页地址（保留兼容），**必须是完整地址**；`npm run site:check` 会校验 `downloads` 七项与 `site/public/download/` 的真实文件一致。

官网域名为 `https://inkmark.lhaox.com`：`src/App.tsx` 的 `UPDATE_URL` 已指向 `https://inkmark.lhaox.com/latest.json`，
`site/public/latest.json` 的 `url` 已指向该域名的下载栏目（`/#download`，多架构共用一个入口）。部署后把 `site/dist/` 上传到该域名即可；
如果之后换域名，这三处（`UPDATE_URL`、`latest.json` 的 `url`、`site/index.html` 的 `og:image`/`canonical`/`og:url`）要一起改，并重新打包安装包。

发新版时的顺序：出包 → 拷进 `site/public/download/` → 更新 `site/public/latest.json` 和 `site/src/config.ts` 的 `RELEASE` → `npm run site:build` → 部署 `site/dist/` → 重新打包（带新的 `UPDATE_URL`）。

## 分享图（og:image）怎么重生成

```bash
node scripts/ui-probe/og-image.cjs     # → site/public/assets/og.png（1200×630）
```

**不是截官网页面**，是单独设计的黑白纯文字卡片（脚本里内联 HTML，配色照抄 `site/src/styles.css` 的 `:root`，
零外部图片）。官网改了文案/数据时要记得同步它，它不在 `site:check` 的覆盖范围内。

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

## 待办（2026-10-12 实测核对过，动官网前先扫这里）

### 已修

- [x] **官网改为黑白简约**：不再展示截图、录屏或性能演示片；`site/movie`、`shots.cjs`、`record-demo.cjs` 和旧媒体素材已删除，性能数据在 `site/src/perfData.ts`。
- [x] **按现状部署会 404**：`.gitignore` 排除了 `site/public/download/*` 安装包，而 `RELEASE.url` 默认指向本站 —— `site:check` 会在「相对地址 + 文件不在」时直接报错。
- [x] **仓库/反馈链接**：项目源码现已公开（GitHub），但官网导航与页脚仍不展示仓库入口，只保留反馈入口。
- [x] **没有 `og:image` / `latest.json` 相对地址**：已接绝对域名地址，`--deploy` 检查。
- [x] **`SITE` 静态数据**：React 页面全部从 `src/config.ts` 读取，禁用 JS 时显示 `<noscript>` 提示。
- [x] **首屏下滑指示**：`<a href="#features">`，键盘可达。
- [x] **SEO/GEO**：构建时预渲染 + JSON-LD + FAQ + robots/sitemap/llms.txt。

### 还没做（有意留下的，不是漏了）

- [ ] 生成可发布的 macOS 签名/公证（当前 GitHub Actions 产物未签名）。
- [ ] 部署 `site/dist/` 到 `https://inkmark.lhaox.com/` 并提交搜索引擎站长平台。
