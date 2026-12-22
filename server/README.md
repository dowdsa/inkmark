# inkmark 反馈后端（Go + MySQL + Redis）

官网反馈页、浏览/下载统计与管理后台的后端 API：反馈写入 MySQL，Redis 做按 IP 的频率限制与管理会话；同时托管 `/admin/` React 管理后台。

## 快速启动

```bash
# 1. 准备库和账号（表由服务启动时自动创建，也可先用 root 执行 migrations/*.sql）
docker exec -i mysql mysql -uroot -p123456 <<'SQL'
CREATE DATABASE IF NOT EXISTS inkmark_feedback CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER IF NOT EXISTS 'feedback'@'%' IDENTIFIED BY 'change-me';
GRANT CREATE, SELECT, INSERT, UPDATE ON inkmark_feedback.* TO 'feedback'@'%';
FLUSH PRIVILEGES;
SQL

# 2. 配置并启动
cd server
cp .env.example .env   # 程序不自动读 .env；用 set -a && . ./.env && set +a 导入，或直接 export
export MYSQL_DSN='feedback:change-me@tcp(127.0.0.1:3306)/inkmark_feedback?parseTime=true&charset=utf8mb4&loc=UTC'
export ADMIN_USERNAME='admin'
export ADMIN_PASSWORD='换成足够强的管理后台密码'
go run .
```

需要 Go 1.23+、MySQL 8+、Redis 6+。首次启动自动执行内嵌在二进制里的全部 `migrations/*.sql`（`CREATE TABLE IF NOT EXISTS`，账号需要 `CREATE` 权限；不想授予 DDL 权限时先用 root 执行这四个文件）。

Docker 构建：

```bash
docker build -t inkmark-feedback ./server
docker run -d --name inkmark-feedback --env-file server/.env -p 127.0.0.1:8080:8080 inkmark-feedback
```

如果 MySQL/Redis 跑在宿主机，容器里的 `127.0.0.1` 指向容器自己：把 `.env` 里的主机改成 `host.docker.internal`（或给容器加 `--network host`，Linux 上也可用宿主机网关地址）。镜像以非 root 用户运行。

## 环境变量

| 变量 | 必填 | 默认 | 说明 |
| --- | --- | --- | --- |
| `FEEDBACK_ADDR` | 否 | `:8080` | 监听地址 |
| `MYSQL_DSN` | 是 | - | `user:pass@tcp(host:3306)/inkmark_feedback?parseTime=true&charset=utf8mb4&loc=UTC`；`parseTime` 缺失会自动补，连接会话时区自动设为 UTC |
| `REDIS_ADDR` | 否 | `127.0.0.1:6379` | Redis 地址 |
| `REDIS_PASSWORD` | 否 | 空 | Redis 密码 |
| `REDIS_DB` | 否 | `0` | Redis DB |
| `ADMIN_USERNAME` | 否 | `admin` | 管理后台登录用户名 |
| `ADMIN_PASSWORD` | 否 | 空 | 管理后台密码（bcrypt 哈希写入 `admin_users`；留空跳过初始化，最长 72 字节） |
| `ADMIN_SESSION_HOURS` | 否 | `24` | 管理后台登录会话有效期（小时） |
| `ADMIN_LOGIN_LIMIT` | 否 | `10` | 每 IP 在登录窗口内最多尝试次数 |
| `ADMIN_LOGIN_WINDOW_SECONDS` | 否 | `900` | 登录限流窗口（秒） |
| `ALLOWED_ORIGINS` | 否 | `https://inkmark.lhaox.com,http://localhost:5173,http://127.0.0.1:5173` | 允许跨域的来源，逗号分隔 |
| `RATE_LIMIT` | 否 | `5` | 每 IP 每个窗口最多提交反馈条数 |
| `TRACK_RATE_LIMIT` | 否 | `120` | 每 IP 每个窗口最多调用浏览/下载统计次数 |
| `RATE_WINDOW_SECONDS` | 否 | `3600` | 反馈/统计频率限制窗口（秒） |
| `STATS_TIMEZONE` | 否 | `Asia/Shanghai` | 统计“今日”与按天趋势使用的业务时区；需要系统 tzdata |
| `TRUST_PROXY` | 否 | `false` | 在反向代理后设为 `true`；优先采信 `X-Real-IP`，其次取 `X-Forwarded-For` 最右侧的合法 IP |

Redis 不可用时提交会放行（fail-open）并记日志，避免因为限流组件故障丢失真实反馈。频率限制键是 `inkmark:feedback:rate:<sha256(ip)>`，不保存原始 IP。

## API

### `POST /api/feedback`

```json
{
  "kind": "bug",
  "title": "保存后丢字",
  "content": "复现步骤：输入后切标签再保存，最后几个字没了",
  "contact": "me@example.com",
  "appVersion": "0.1.2",
  "platform": "windows",
  "pageUrl": "https://inkmark.lhaox.com/",
  "website": ""
}
```

- `kind`：`bug` / `suggestion` / `other`
- `title`：2–120 字；`content`：5–5000 字；其余字段选填并限长
- `website`：蜜罐字段，正常前端留空；非空时返回成功但不入库、不消耗限流
- 成功：`201 {"ok":true,"id":1}`；校验失败 `400`；超频 `429` 带 `Retry-After`；内部错误 `500`

### `GET /healthz`

同时检查 MySQL 与 Redis；正常 `200 {"ok":true}`，异常 `503`。

### `POST /api/track/pageview`

官网页面浏览统计，JSON `{"path":"/"}`，仅接受 `/`、`/changelog.html`、`/feedback.html`（`/index.html` 归一化为 `/`）；成功 `204`，超频 `429`。按天累加写入 MySQL `page_views` 表，不记录 IP 或用户标识。

### `POST /api/track/download`

安装包下载点击统计，JSON `{"platform":"windows","variant":"x64"}`；platform 限 `windows`/`macos`/`linux`，variant 限内置安装包类型（如 `x64`、`arm64`、`x86`、`mac-arm64`、`mac-x64`、`appimage`、`deb`、`default`）；成功 `204`，超频 `429`。按天写入 MySQL `downloads` 表，官网页面的下载链接点击时由前端发送。

### `GET /api/admin/stats?days=7`

需要管理会话 Token。返回官网浏览量与应用下载量的总计、今日、按天趋势（默认 7 天，`days` 1–30）和下载平台分布，管理后台首页「概览」展示这些数据。

### `GET /api/admin/feedbacks?status=new&limit=50&offset=0`

需要登录接口返回的 `Authorization: Bearer <会话 Token>`。`status` 可选 `new` / `triaged` / `resolved` / `closed`，`limit` 1–200。返回 `{"items":[...],"total":N,"limit":50,"offset":0}`，按 id 倒序。

```bash
TOKEN=$(curl -sS -X POST http://127.0.0.1:8080/api/admin/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"你的密码"}' | python3 -c 'import sys,json; print(json.load(sys.stdin)["token"])')
curl -sS -H "Authorization: Bearer $TOKEN" \
  "http://127.0.0.1:8080/api/admin/feedbacks?status=new&limit=20"
```

### `PATCH /api/admin/feedbacks/{id}`

```bash
curl -sS -X PATCH -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' -d '{"status":"triaged"}' \
  "http://127.0.0.1:8080/api/admin/feedbacks/1"
```

### `POST /api/admin/logout`

带 `Authorization: Bearer <会话 Token>`，删除 Redis 中的当前会话。

## 管理后台

Go 后端同时托管 React 管理后台（源码在 `server/admin/`，构建产物 `server/admin-dist/` 通过 `//go:embed` 打进二进制）：

- 地址：`http://<后端地址>:8080/admin/`（上线后为 `https://inkmark.lhaox.com/admin/`）
- 布局：登录页居中；登录后为左侧导航栏（首页 / 问题反馈 / 用户名 / 退出登录 / 主题切换）+ 右侧内容区，移动端自动折叠为顶栏；统计与反馈加载时显示骨架屏；后台整体用独立的「纸与墨」色板（暖纸背景 + 墨色主色），不改官网色板
- 登录：用户名/密码（由环境变量 `ADMIN_USERNAME` / `ADMIN_PASSWORD` 在启动时创建或更新 `admin_users`，密码以 bcrypt 哈希保存）；登录成功后返回随机会话 Token，存 Redis 并只保存在当前标签页的 `sessionStorage`
- 登录接口：`POST /api/admin/login`（JSON `{"username":"admin","password":"..."}`），返回 `token/username/expiresAt`；默认每 IP 15 分钟最多尝试 10 次
- 退出接口：`POST /api/admin/logout`（Bearer 会话 Token），从 Redis 删除会话
- 首页「概览」：上排左 2/3 为「应用下载量」曲线图（按系统分色，图例在卡片头部），右 1/3 为「官网浏览量」曲线图；下排平铺三张指标卡：今日下载量、今日浏览量、待处理反馈（点击直接跳到反馈页并筛成「待处理」）。视觉为低饱和「果摊淡彩」：米白底，三张指标卡分别铺浅芒果黄/浅薄荷绿/浅珊瑚粉并用深色字，两张图表卡分别铺近白暖/近白绿底，导航选中与筛选/状态选中为浅黄底深字，登录按钮为柔和芒果黄；曲线与徽章保留较鲜明的语义色，暗色主题用深色淡彩卡与浅色字。曲线用单调三次样条绘制、不画数据圆点；纵轴取整数步长（最大值向上取到偶数刻度，0 / 中间 / 顶部刻度与网格线严格对齐）；viewBox 宽度跟随卡片实际像素宽，窄列里的文字不会被缩小；移动端两张图与指标卡自动改为单列/两列
- 问题反馈页：按状态筛选（全部/待处理/处理中/已解决/已关闭）、分页查看反馈、修改处理状态、退出登录、切换浅/深色；移动端筛选五等分单行显示，状态保存期间禁用所有反馈操作，避免并发修改
- 修改管理页源码后执行 `npm run admin:build` 重新生成 `server/admin-dist/`（已提交到仓库，Go 可直接 embed 编译）；再重新 `go build` 服务即可
- 管理接口 `/api/admin/*` 使用登录返回的 Bearer 会话 Token，不再使用静态 ADMIN_TOKEN

## 部署

官网前端通过相对地址 `/api/feedback` 提交（开发环境 Vite 已代理到 `127.0.0.1:8080`）。生产建议把 `site/dist/` 与 Go 服务放在同一域名，由 Nginx 把 `/api/` 反代给 Go：

```nginx
server {
  listen 443 ssl;
  server_name inkmark.lhaox.com;
  root /var/www/inkmark/site/dist;
  index index.html;

  location /api/ {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $remote_addr;
  }

  location /admin/ {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $remote_addr;
  }

  location / { try_files $uri $uri/ /index.html; }
}
```

后端环境变量设 `TRUST_PROXY=true`，并确保 `ALLOWED_ORIGINS` 含 `https://inkmark.lhaox.com`。如果前端部署在别的域名/静态托管，把 `site/src/config.ts` 的 `FEEDBACK_API` 改成完整后端地址，并把该来源加入 `ALLOWED_ORIGINS`。Nginx 要用 `$remote_addr` 覆盖 `X-Forwarded-For`，不要用 `$proxy_add_x_forwarded_for` 追加客户端可控的头。

查看反馈可在管理后台 `/admin/`，也可直接查接口或 MySQL：

```bash
mysql -ufeedback -p inkmark_feedback -e "SELECT id,kind,title,status,created_at FROM feedbacks ORDER BY id DESC LIMIT 20"
```

## 测试

```bash
cd server && go test ./...
```

单元测试用内存假存储/假限流器覆盖提交、校验（含多字节 `pageUrl`）、蜜罐、限流、失败放行、CORS、管理鉴权、IP 解析与状态更新。Redis 限流/会话测试默认尝试本机 `127.0.0.1:6379`，连不上自动跳过（可用 `INKMARK_TEST_REDIS_ADDR` 指定）；MySQL 统计读写集成测试在设置 `INKMARK_TEST_MYSQL_DSN` 时运行（使用临时表，不清理业务表）。
