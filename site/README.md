# inkmark 官网（静态单页）

`site/` 是官网源码：**单文件 HTML + 内联 CSS/JS，零依赖、零外部请求**（字体走系统栈），
丢到任意静态托管就能用。产物目录：

```
site/
├── index.html                 官网本体（部署时只改文件末尾的 RELEASE / SITE 两段常量）
├── assets/editor-light.png    界面截图（浅色）
├── assets/editor-dark.png     界面截图（深色）
└── download/                  安装包放这里（默认下载地址指向它，见下）
```

## 本地预览

```bash
cd site && python3 -m http.server 8080     # 然后打开 http://localhost:8080
```

## 部署

三种都行，选一个：

| 方式 | 做法 |
|---|---|
| **Gitee Pages** | 仓库 → 服务 → Gitee Pages → 部署目录填 `site`（需实名 + 每次推送后手动更新） |
| **Cloudflare Pages / Vercel** | 新建项目，构建命令留空，输出目录填 `site` |
| **任意静态空间 / 对象存储** | 把 `site/` 整个目录传上去即可 |

## 下载地址怎么配

`index.html` 末尾只有两处需要改：

```js
const RELEASE = {
  version: '0.1.1',
  size: '5.19 MiB',
  md5: '<安装包的 MD5>',
  url: './download/inkmark_0.1.1_x64-setup.exe',   // ← 或换成网盘/Release 直链
  name: 'inkmark_0.1.1_x64-setup.exe',
}
const SITE = { repo: 'https://gitee.com/<你>/inkmark', issues: '...' }
```

- **放本站**：把安装包拷进 `site/download/` 并一起提交（5MB 左右，Pages 能托管）。
  每次出包后同步更新 `version / size / md5 / url` 四处。
- **挂外部**：`url` 换成完整直链（网盘/对象存储/Releases），就不用把二进制塞进仓库。

出包后拿到 MD5：`md5sum /mnt/d/临时文件/inkmark_0.1.1_x64-setup.exe`。

## 截图怎么更新

截图是**用探针那套基础设施拍的真实界面**（无头 Chromium + Tauri IPC 桩），不是手工截图，
所以 UI 改了重跑一次就行：

```bash
npm run dev                       # 另开一个终端
npm run shots                     # → site/assets/editor-{light,dark}.png
```

脚本在 `scripts/ui-probe/shots.cjs`：会把扩展语法开关、图表开关打开，侧栏切到大纲，
镜头对准「代码块 + 扩展语法 + mermaid 图」那一段。

## ⚠️ 公开分发前必须处理的事

官网本身不含任何第三方专有资源，可以随便公开。但**安装包目前不能公开分发**：

- `src/typora/` 里有从本机 Typora 拷贝的专有资源（`base.css`、`window.css`、主题 CSS、
  以及从 `app.asar` 拷出来的 `diagram.min.js`）。公开分发安装包 = 分发这些文件。
- 要公开得先替换：字体本身是 OFL（可留）；CSS 需要自己写或换成许可兼容的；
  `diagram.min.js` 换成 npm 的 `flowchart.js` / `js-sequence-diagrams` 自己打包并附许可证声明。
- 若是自用/小范围分发，按你自己的判断处理。

细节见仓库根目录 `AGENTS.md` 第 2 节「许可红线」。
