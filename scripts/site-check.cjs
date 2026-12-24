#!/usr/bin/env node
// 官网一致性检查。动机：站点的发布数据散在多个文件里，靠人记一定漂（AGENTS.md 6.5.22）。
//
//   npm run site:check              平时跑：查一致性（版本、MD5、配置引用、资源存在）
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
const configSrc = read('site/src/config.ts')
const releaseBlock = (configSrc.match(/const RELEASE = \{([\s\S]*?)\n\}/) || [])[1] || ''
const release = {
  version: (releaseBlock.match(/version:\s*'([^']*)'/) || [])[1],
  size: (releaseBlock.match(/size:\s*'([^']*)'/) || [])[1],
  md5: (releaseBlock.match(/md5:\s*'([^']*)'/) || [])[1],
  url: (releaseBlock.match(/url:\s*'([^']*)'/) || [])[1],
  name: (releaseBlock.match(/name:\s*'([^']*)'/) || [])[1],
}
if (!release.version || !release.md5 || !release.url || !release.name) {
  fail('没从 site/src/config.ts 里读全 RELEASE（version/size/md5/url/name）')
}

const pkg = JSON.parse(read('package.json'))
const tauriConf = JSON.parse(read('src-tauri/tauri.conf.json'))
const cargo = (read('src-tauri/Cargo.toml').match(/^version\s*=\s*"([^"]*)"/m) || [])[1]
const latest = JSON.parse(read('site/public/latest.json'))

const versions = {
  'package.json': pkg.version,
  'tauri.conf.json': tauriConf.version,
  'Cargo.toml': cargo,
  'site/public/latest.json': latest.version,
  'site/src/config.ts RELEASE': release.version,
}
const uniq = [...new Set(Object.values(versions))]
if (uniq.length === 1) pass(`版本号五处一致：${uniq[0]}`)
else fail(`版本号不一致：${Object.entries(versions).map(([k, v]) => `${k}=${v}`).join('  ')}`)

// ── 2. 页面数据必须从 RELEASE 读，不能写死 ──
const appSrc = read('site/src/App.tsx')
const usedFields = ['version', 'size', 'md5', 'url', 'name']
const releaseSource = `${appSrc}\n${configSrc}`
const missingFields = usedFields.filter((field) => !releaseSource.includes(`RELEASE.${field}`))
if (missingFields.length) fail(`App/config 没有从 RELEASE 读取：${missingFields.join(', ')}`)
else pass('版本/大小/MD5/下载地址/文件名均从 site/src/config.ts 的 RELEASE 读取')

// ── 3. 安装包：相对地址就必须文件真的在（.gitignore 排除了 *.exe，clone 出来部署会 404）──
const external = /^https?:\/\//.test(release.url)
if (external) {
  pass(`下载地址是外部直链：${release.url}`)
} else {
  const rel = release.url.replace(/^.\//, '').replace(/^\//, '')
  const file = path.join(ROOT, 'site/public', rel)
  if (!fs.existsSync(file)) {
    fail(
      `下载地址指向本站 ${release.url}，但文件不在（site/public/download/*.exe 被 .gitignore 排除了）。` +
        `部署前要么把包放进来并 git add -f，要么把 url 换成外部直链。`,
    )
  } else {
    const md5 = crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex')
    const size = fs.statSync(file).size
    if (md5 !== release.md5) fail(`MD5 不符：文件实际 ${md5}，站点写的 ${release.md5}`)
    else pass(`MD5 与 site/public/download/ 里的包一致（${size.toLocaleString()} 字节）`)
    const mib = (size / 1024 / 1024).toFixed(2) + ' MiB'
    if (release.size !== mib) fail(`大小不符：文件实际 ${mib}，站点写的 ${release.size}`)
    else pass(`安装包大小与站点写的一致：${mib}`)
  }
}

// ── 4. 下载栏目必须覆盖三个平台 + Windows 三架构安装包真实存在 ──
const platformIds = ['windows', 'macos', 'linux']
const missingPlatforms = platformIds.filter((id) => !new RegExp(`id:\\s*'${id}'`).test(configSrc))
if (missingPlatforms.length) fail(`site/src/config.ts 的 PLATFORMS 缺少平台：${missingPlatforms.join(', ')}`)
else pass('下载栏目覆盖 Windows / macOS / Linux')
if (!appSrc.includes('PLATFORMS.map')) fail('site/src/App.tsx 没有渲染 PLATFORMS 下载栏目')
else pass('下载栏目由 PLATFORMS 驱动')
if (!appSrc.includes('platform.variants')) fail('site/src/App.tsx 没有渲染 Windows 多架构下载项')
else pass('下载栏目渲染 Windows 多架构下载项')

const variantBlocks = [...configSrc.matchAll(/\n {6}\{\n {8}id: '([^']+)',([\s\S]*?)\n {6}\},/g)].map((m) => ({
  id: m[1],
  body: m[2],
}))
const requiredVariants = ['x64', 'arm64', 'x86', 'mac-arm64', 'mac-x64', 'appimage', 'deb']
const missingVariants = requiredVariants.filter((id) => !variantBlocks.some((b) => b.id === id))
if (missingVariants.length) fail(`下载配置缺少 variant：${missingVariants.join(', ')}`)
else pass('Windows 三架构 + macOS 两架构 + Linux AppImage/deb 配置齐全')
for (const variant of variantBlocks) {
  if (variant.id === 'x64') continue // 由 RELEASE 校验
  const body = variant.body
  const url = (body.match(/url:\s*'([^']*)'/) || [])[1]
  const fileName = (body.match(/fileName:\s*'([^']*)'/) || [])[1]
  const size = (body.match(/size:\s*'([^']*)'/) || [])[1]
  const md5 = (body.match(/md5:\s*'([^']*)'/) || [])[1]
  if (!url || !fileName || !size || !md5) {
    fail(`variant ${variant.id} 缺少 url/fileName/size/md5 配置`)
    continue
  }
  const file = path.join(ROOT, 'site/public', url.replace(/^.\//, ''))
  if (!fs.existsSync(file)) {
    fail(`variant ${variant.id} 安装包不存在：${url}`)
    continue
  }
  const actualMd5 = crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex')
  const actualSize = fs.statSync(file).size
  const actualMib = (actualSize / 1048576).toFixed(2) + ' MiB'
  if (actualMd5 !== md5) fail(`variant ${variant.id} MD5 不符：文件实际 ${actualMd5}，站点写的 ${md5}`)
  else if (actualMib !== size) fail(`variant ${variant.id} 大小不符：文件实际 ${actualMib}，站点写的 ${size}`)
  else pass(`${variant.id} 安装包一致（${actualSize.toLocaleString()} 字节，MD5 ${actualMd5}）`)
}

// ── 4.4 latest.json 应用内更新清单：七个平台包与本地文件一致 ──
const downloadKeys = [
  'windows-x64',
  'windows-arm64',
  'windows-x86',
  'macos-arm64',
  'macos-x64',
  'linux-appimage',
  'linux-deb',
]
const latestDownloads = latest.downloads && typeof latest.downloads === 'object' ? latest.downloads : {}
let downloadsOk = true
for (const key of downloadKeys) {
  const item = latestDownloads[key]
  if (!item || !item.url || !item.fileName || !item.md5 || !item.size) {
    fail(`latest.json 的 downloads 缺少 ${key}（应用内更新无法获取对应安装包）`)
    downloadsOk = false
    continue
  }
  if (item.url !== `https://inkmark.lhaox.com/download/${item.fileName}`) {
    fail(`latest.json downloads.${key} 的 url 不是预期绝对地址：${item.url}`)
    downloadsOk = false
    continue
  }
  const file = path.join(ROOT, 'site/public/download', item.fileName)
  if (!fs.existsSync(file)) {
    fail(`latest.json downloads.${key} 指向的安装包不存在：site/public/download/${item.fileName}`)
    downloadsOk = false
    continue
  }
  const actualMd5 = crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex')
  const actualSize = fs.statSync(file).size
  if (actualMd5 !== item.md5 || actualSize !== item.size) {
    fail(`latest.json downloads.${key} 与文件不一致（文件 ${actualSize} 字节 / ${actualMd5}）`)
    downloadsOk = false
  }
}
if (downloadsOk) pass(`latest.json 的 downloads 覆盖七个平台包且 MD5/大小一致`)

// ── 4.5 SEO / GEO：必备静态文件与预渲染管线 ──
for (const file of ['robots.txt', 'sitemap.xml', 'llms.txt', 'llms-full.txt']) {
  if (!fs.existsSync(path.join(ROOT, 'site/public', file))) fail(`site/public/${file} 不存在（SEO/GEO 文件缺失）`)
}
const robots = read('site/public/robots.txt')
if (!/Sitemap:\s*https:\/\/inkmark\.lhaox\.com\/sitemap\.xml/.test(robots)) {
  fail('robots.txt 里的 Sitemap 不是 https://inkmark.lhaox.com/sitemap.xml')
}
const sitemap = read('site/public/sitemap.xml')
if (!sitemap.includes('<loc>https://inkmark.lhaox.com/</loc>')) {
  fail('sitemap.xml 没有包含 https://inkmark.lhaox.com/')
}
if (!sitemap.includes('<loc>https://inkmark.lhaox.com/changelog.html</loc>')) {
  fail('sitemap.xml 没有包含 https://inkmark.lhaox.com/changelog.html')
}
if (!sitemap.includes('<loc>https://inkmark.lhaox.com/feedback.html</loc>')) {
  fail('sitemap.xml 没有包含 https://inkmark.lhaox.com/feedback.html')
}
if (!String(pkg.scripts && pkg.scripts['site:build']).includes('prerender-site.cjs')) {
  fail('package.json 的 site:build 没有调用 prerender-site.cjs（构建后正文不会预渲染）')
} else {
  pass('SEO/GEO 文件齐全，site:build 含构建时预渲染')
}

// ── 5. 引用到的本站资源必须存在 ──
const srcFiles = ['site/index.html', 'site/changelog.html', 'site/feedback.html', ...fs.readdirSync(path.join(ROOT, 'site/src')).map((f) => `site/src/${f}`)]
const checkedAssets = new Set()
for (const file of srcFiles) {
  if (!/\.(html|tsx|ts|css)$/.test(file)) continue
  for (const m of read(file).matchAll(/\.\/assets\/[A-Za-z0-9._/-]+/g)) {
    const rel = m[0].replace('./', '')
    if (checkedAssets.has(rel)) continue
    checkedAssets.add(rel)
    if (!fs.existsSync(path.join(ROOT, 'site/public', rel))) fail(`${file} 引用了 ${m[0]}，但 site/public/${rel} 不存在`)
  }
}
pass(`页面引用的本站资源都在（${checkedAssets.size} 个）`)

// ── 6. 部署前才查的项 ──
if (DEPLOY) {
  const html = read('site/index.html')
  const og = (html.match(/property="og:image" content="([^"]*)"/) || [])[1]
  if (!og) block('缺 og:image')
  else if (!/^https?:\/\//.test(og)) block(`og:image 是相对地址（${og}）—— 爬虫不解析相对路径，分享卡片会没有图`)

  if (!/^https?:\/\//.test(latest.url)) {
    block(`site/public/latest.json 的 url 是相对地址（${latest.url}）—— 应用是直接读它的`)
  }

  const updateUrl = (read('src/App.tsx').match(/UPDATE_URL = '([^']*)'/) || [])[1]
  if (!updateUrl) block('src/App.tsx 里没找到 UPDATE_URL')
  else if (/inkmark\.local/.test(updateUrl)) block(`UPDATE_URL 还是占位地址（${updateUrl}）—— 检查更新会一直静默失败`)
  else pass(`UPDATE_URL 已指向真实地址：${updateUrl}`)

  // 部署前确认 site:build 产物已经过预渲染并带结构化数据
  const distIndex = path.join(ROOT, 'site/dist/index.html')
  if (!fs.existsSync(distIndex)) block('site/dist/index.html 不存在——先跑 npm run site:build')
  else {
    const distHtml = read('site/dist/index.html')
    if (!/<div id="root">(?!<\/div>)[\s\S]{50,}/.test(distHtml)) block('site/dist/index.html 的 #root 是空的——预渲染没有生效')
    if (!distHtml.includes('application/ld+json')) block('site/dist/index.html 缺少 JSON-LD 结构化数据')
    else pass('site/dist/index.html 已预渲染正文并包含 JSON-LD')
  }
  const distChangelog = path.join(ROOT, 'site/dist/changelog.html')
  if (!fs.existsSync(distChangelog)) block('site/dist/changelog.html 不存在——先跑 npm run site:build')
  else {
    const clHtml = read('site/dist/changelog.html')
    if (!/<div id="root">(?!<\/div>)[\s\S]{50,}/.test(clHtml)) block('site/dist/changelog.html 的 #root 是空的——预渲染没有生效')
    if (!clHtml.includes('id="changelog"')) block('site/dist/changelog.html 缺少更新日志内容')
    else pass('site/dist/changelog.html 已预渲染更新日志独立页面')
  }
  const distFeedback = path.join(ROOT, 'site/dist/feedback.html')
  if (!fs.existsSync(distFeedback)) block('site/dist/feedback.html 不存在——先跑 npm run site:build')
  else {
    const fbHtml = read('site/dist/feedback.html')
    if (!/<div id="root">(?!<\/div>)[\s\S]{50,}/.test(fbHtml)) block('site/dist/feedback.html 的 #root 是空的——预渲染没有生效')
    if (!fbHtml.includes('id="feedback"') || !fbHtml.includes('反馈')) block('site/dist/feedback.html 缺少反馈页内容')
    else pass('site/dist/feedback.html 已预渲染问题反馈独立页面')
  }
}

// ── 输出 ──
for (const m of ok) console.log(`✓ ${m}`)
for (const m of problems) console.log(`✗ ${m}`)
if (DEPLOY) for (const m of blockers) console.log(`⚠ 部署前必须处理：${m}`)

const bad = problems.length + (DEPLOY ? blockers.length : 0)
let summary = '\n一致性检查通过'
if (bad) summary = `\n${bad} 项不合格${DEPLOY ? '' : '（部署前还有另一层检查：npm run site:check -- --deploy）'}`
else if (DEPLOY) summary = '\n全部通过，可以部署'
console.log(summary)
process.exit(bad ? 1 : 0)
