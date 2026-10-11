#!/usr/bin/env node
// 官网一致性检查。动机：站点的发布数据散在 5 个文件里，靠人记一定漂（AGENTS.md 6.5.22）。
//
//   npm run site:check              平时跑：查一致性（版本、MD5、静态兜底值、引用到的文件在不在）
//   npm run site:check -- --deploy  部署前跑：额外查「只有部署时才能定」的项（og:image 绝对地址、
//                                   latest.json 的下载地址、应用里的 UPDATE_URL）
//
// 零依赖，只用 node 内置模块。
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

const ROOT = path.join(__dirname, '..')
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8')
const DEPLOY = process.argv.includes('--deploy')

const problems = []
const blockers = []
const ok = []
const fail = (m) => problems.push(m)
const block = (m) => blockers.push(m)
const pass = (m) => ok.push(m)

// ── 1. 版本号：五处必须一致 ──
const html = read('site/index.html')
const release = {
  version: (html.match(/version:\s*'([^']*)'/) || [])[1],
  size: (html.match(/size:\s*'([^']*)'/) || [])[1],
  md5: (html.match(/md5:\s*'([^']*)'/) || [])[1],
  url: (html.match(/url:\s*'([^']*)'/) || [])[1],
  name: (html.match(/name:\s*'([^']*)'/) || [])[1],
}
if (!release.version || !release.md5 || !release.url || !release.name) {
  fail('没从 site/index.html 里读全 RELEASE（version/size/md5/url/name）')
}

const pkg = JSON.parse(read('package.json'))
const tauriConf = JSON.parse(read('src-tauri/tauri.conf.json'))
const cargo = (read('src-tauri/Cargo.toml').match(/^version\s*=\s*"([^"]*)"/m) || [])[1]
const latest = JSON.parse(read('site/latest.json'))

const versions = {
  'package.json': pkg.version,
  'tauri.conf.json': tauriConf.version,
  'Cargo.toml': cargo,
  'site/latest.json': latest.version,
  'site/index.html RELEASE': release.version,
}
const uniq = [...new Set(Object.values(versions))]
if (uniq.length === 1) pass(`版本号五处一致：${uniq[0]}`)
else fail(`版本号不一致：${Object.entries(versions).map(([k, v]) => `${k}=${v}`).join('  ')}`)

// ── 2. 静态兜底值（禁用 JS 时看到的那份）必须和 RELEASE 一样 ──
const statics = {
  'dl-version': (html.match(/id="dl-version">([^<]*)</) || [])[1],
  'dl-size': (html.match(/id="dl-size">([^<]*)</) || [])[1],
  'dl-md5': (html.match(/id="dl-md5">([^<]*)</) || [])[1],
  'dl-size2': (html.match(/id="dl-size2">([^<]*)</) || [])[1],
}
for (const [id, v] of Object.entries(statics)) {
  const want = id === 'dl-version' ? release.version : id === 'dl-md5' ? release.md5 : release.size
  if (v !== want) fail(`静态兜底 #${id} 是「${v}」，RELEASE 是「${want}」—— 禁用 JS 时会看到过期数据`)
}
if (!Object.entries(statics).some(([id, v]) => {
  const want = id === 'dl-version' ? release.version : id === 'dl-md5' ? release.md5 : release.size
  return v !== want
})) pass('静态兜底值与 RELEASE 一致')

// 下载按钮的初始 href 也要指向同一个包
const btnHref = (html.match(/id="download" href="([^"]*)"/) || [])[1]
if (btnHref && !btnHref.endsWith(release.name)) {
  fail(`下载按钮初始 href 指向 ${btnHref}，和 RELEASE.name（${release.name}）不是同一个包`)
} else pass('下载按钮初始 href 与 RELEASE.name 对得上')

// ── 3. 安装包：相对地址就必须文件真的在（.gitignore 排除了 *.exe，clone 出来部署会 404）──
const external = /^https?:\/\//.test(release.url)
if (external) {
  pass(`下载地址是外部直链：${release.url}`)
} else {
  const rel = release.url.replace(/^.\//, '').replace(/^\//, '')
  const file = path.join(ROOT, 'site', rel)
  if (!fs.existsSync(file)) {
    fail(
      `下载地址指向本站 ${release.url}，但文件不在（site/download/*.exe 被 .gitignore 排除了）。` +
        `部署前要么把包放进来并 git add -f，要么把 url 换成外部直链。`,
    )
  } else {
    const md5 = crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex')
    const size = fs.statSync(file).size
    if (md5 !== release.md5) fail(`MD5 不符：文件实际 ${md5}，站点写的 ${release.md5}`)
    else pass(`MD5 与 site/download/ 里的包一致（${size.toLocaleString()} 字节）`)
    const mib = (size / 1024 / 1024).toFixed(2) + ' MiB'
    if (release.size !== mib) fail(`大小不符：文件实际 ${mib}，站点写的 ${release.size}`)
    else pass(`安装包大小与站点写的一致：${mib}`)
  }
}

// ── 4. 仓库链接不能是死常量 ──
const siteConst = html.match(/const SITE = \{([^}]*)\}/)
if (!siteConst) fail('没找到 SITE 常量')
else {
  const repo = (siteConst[1].match(/repo:\s*'([^']*)'/) || [])[1]
  if (!/^https?:\/\/\S+$/.test(repo)) {
    fail(`SITE.repo 还没配（现在是「${repo}」）—— 页脚的仓库链接会被 JS 摘掉，官网等于没有仓库入口`)
  } else pass(`SITE.repo 已配：${repo}`)
}

// ── 5. 引用到的本站资源必须存在 ──
for (const m of html.matchAll(/(?:src|href|poster|content)="(\.\/[^"]+)"/g)) {
  const rel = m[1].replace('./', '')
  if (rel.startsWith('#') || /^https?:/.test(rel)) continue
  if (!fs.existsSync(path.join(ROOT, 'site', rel))) fail(`页面引用了 ${m[1]}，但文件不存在`)
}
pass('页面引用的本站文件都在')

// ── 6. 部署前才查的项 ──
if (DEPLOY) {
  const og = (html.match(/property="og:image" content="([^"]*)"/) || [])[1]
  if (!og) block('缺 og:image')
  else if (!/^https?:\/\//.test(og)) block(`og:image 是相对地址（${og}）—— 爬虫不解析相对路径，分享卡片会没有图`)

  if (!/^https?:\/\//.test(latest.url)) block(`site/latest.json 的 url 是相对地址（${latest.url}）—— 应用是直接读它的`)

  const updateUrl = (read('src/App.tsx').match(/UPDATE_URL = '([^']*)'/) || [])[1]
  if (!updateUrl) block('src/App.tsx 里没找到 UPDATE_URL')
  else if (/inkmark\.local/.test(updateUrl)) block(`UPDATE_URL 还是占位地址（${updateUrl}）—— 检查更新会一直静默失败`)
  else pass(`UPDATE_URL 已指向真实地址：${updateUrl}`)
}

// ── 输出 ──
for (const m of ok) console.log(`✓ ${m}`)
for (const m of problems) console.log(`✗ ${m}`)
if (DEPLOY) for (const m of blockers) console.log(`⚠ 部署前必须处理：${m}`)

const bad = problems.length + (DEPLOY ? blockers.length : 0)
console.log(
  bad
    ? `\n${bad} 项不合格${DEPLOY ? '' : '（部署前还有另一层检查：npm run site:check -- --deploy）'}`
    : DEPLOY
      ? '\n全部通过，可以部署'
      : '\n一致性检查通过',
)
process.exit(bad ? 1 : 0)
