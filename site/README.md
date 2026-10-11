# inkmark 官网（静态单页）

`site/` 是官网源码：**单文件 HTML + 内联 CSS/JS，零依赖、零外部请求**（字体走系统栈），
丢到任意静态托管就能用。产物目录：

```
site/
├── index.html                 官网本体（部署时只改文件末尾的 RELEASE / SITE 两段常量）
├── latest.json                应用「检查更新」读的清单（见下面「检查更新怎么接」）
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
  size: '5.22 MiB',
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

## 检查更新怎么接

应用里的「检查更新」（启动 2 秒后静默一次 + 帮助菜单手动）读的就是 `site/latest.json`：

```json
{ "version": "0.1.2", "url": "https://<你的域名>/download/inkmark_0.1.2_x64-setup.exe", "notes": "这一版改了什么" }
```

三个字段：`version` 逐段数值比（`0.1.2 > 0.1.1`，比当前版本不高就不提示）、`url` 是模态框「前往下载」打开的地址、
`notes` 可选。**`url` 必须是完整地址**——清单是应用直接读的，相对路径点了没地方去。

部署后要额外做一件事：把 `src/App.tsx:128` 的 `UPDATE_URL` 从占位的
`https://inkmark.local/latest.json` 改成这个文件的真实地址，然后重新打包。
没改之前「检查更新」每次都会静默失败（拉不到就吞掉，不弹错误，这是设计），官网本身不受影响。

发新版时的顺序：出包 → 拷进 `download/` → 更新 `latest.json` 和 `index.html` 的 `RELEASE` → 部署 → 重新打包（带新的 `UPDATE_URL`）。

## 截图怎么更新

截图是**用探针那套基础设施拍的真实界面**（无头 Chromium + Tauri IPC 桩），不是手工截图，
所以 UI 改了重跑一次就行：

```bash
npm run dev                       # 另开一个终端
npm run shots                     # → site/assets/editor-{light,dark}.png
```

脚本在 `scripts/ui-probe/shots.cjs`：会把扩展语法开关、图表开关打开，侧栏切到大纲，
镜头对准「代码块 + 扩展语法 + mermaid 图」那一段。

## 公开分发

安装包与仓库均已替换掉 Typora 的专有资源（CSS/字体/图表库），**可以公开分发**。
细节见仓库根目录 `AGENTS.md` 第 2 节「许可红线」（已拆除）。
