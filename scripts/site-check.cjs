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

const SITE_ORIGIN = 'https://inkmark.lhaox.com'
const DOWNLOAD_PATH = 'download'
const DOWNLOAD_PUBLIC = `site/public/${DOWNLOAD_PATH}`

function findStringEnd(src, start) {
  const quote = src[start]
  let i = start + 1
  while (i < src.length) {
    if (src[i] === '\\') {
      i += 2
      continue
    }
    if (src[i] === quote) return i + 1
    i += 1
  }
  return src.length
}

function scanBalanced(src, openIndex) {
  if (src[openIndex] !== '{') return null
  let depth = 0
  let i = openIndex
  while (i < src.length) {
    const ch = src[i]
    if (ch === '/' && src[i + 1] === '/') {
      const nl = src.indexOf('\n', i)
      i = nl === -1 ? src.length : nl + 1
      continue
    }
    if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2)
      i = end === -1 ? src.length : end + 2
      continue
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      i = findStringEnd(src, i)
      continue
    }
    if (ch === '{') depth += 1
    else if (ch === '}') {
      depth -= 1
      if (depth === 0) return { body: src.slice(openIndex + 1, i), end: i + 1 }
    }
    i += 1
  }
  return null
}

function readStringField(body, field) {
  const match = body.match(new RegExp(`\\b${field}\\s*:\\s*(['"])([^'"]*)\\1`))
  return match ? match[2] : ''
}

function readVariantField(body, field, version) {
  const quoted = readStringField(body, field)
  if (quoted) return quoted
  if (new RegExp('\\b' + field + '\\s*:\\s*(RELEASE\\.version|VERSION)\\b').test(body)) return version
  const template = new RegExp('\\b' + field + '\\s*:\\s*`([^`]*)`').exec(body)
  if (!template) return ''
  const raw = template[1]
  if (raw.replace(/\$\{(?:RELEASE\.version|VERSION)\}/g, '').includes('${')) return ''
  return raw.replace(/\$\{(?:RELEASE\.version|VERSION)\}/g, version)
}

function parseVariants(src) {
  const blocks = []
  const header = /variants\s*:\s*\[/g
  let match
  while ((match = header.exec(src))) {
    let i = match.index + match[0].length
    while (i < src.length) {
      while (i < src.length && /[\s,]/.test(src[i])) i += 1
      if (i >= src.length) return null
      if (src[i] === ']') {
        header.lastIndex = i + 1
        break
      }
      if (src[i] === '/' && src[i + 1] === '/') {
        const nl = src.indexOf('\n', i)
        i = nl === -1 ? src.length : nl + 1
        continue
      }
      if (src[i] === '/' && src[i + 1] === '*') {
        const end = src.indexOf('*/', i + 2)
        i = end === -1 ? src.length : end + 2
        continue
      }
      if (src[i] !== '{') return null
      const object = scanBalanced(src, i)
      if (!object) return null
      blocks.push({ id: readStringField(object.body, 'id'), body: object.body })
      i = object.end
    }
  }
  return blocks
}

function resolveDownloadPath(url) {
  if (/^https?:\/\//.test(url)) return { external: true, file: null, rel: '' }
  const rel = url.replace(/^\.\//, '').replace(/^\//, '')
  return { external: false, file: path.join(ROOT, 'site/public', rel), rel }
}

// ── 1. 版本号：五处必须一致 ──
const configSrc = read('site/src/config.ts')
const releaseDecl = /const RELEASE\s*=\s*/.exec(configSrc)
const releaseObject = releaseDecl ? scanBalanced(configSrc, releaseDecl.index + releaseDecl[0].length) : null
const releaseBlock = releaseObject ? releaseObject.body : ''
const release = {
  version: readStringField(releaseBlock, 'version'),
  size: readStringField(releaseBlock, 'size'),
  md5: readStringField(releaseBlock, 'md5'),
  url: readStringField(releaseBlock, 'url'),
  name: readStringField(releaseBlock, 'name'),
}
if (!release.version || !release.size || !release.md5 || !release.url || !release.name) {
  fail('没从 site/src/config.ts 里读全 RELEASE（version/size/md5/url/name）')
  for (const m of problems) console.log(`✗ ${m}`)
  console.log('\n1 项不合格')
  process.exit(1)
}

function readChecked(p) {
  try {
    return read(p)
  } catch (e) {
    fail(`读不到 ${p}：${e.code === 'ENOENT' ? '文件不存在' : e.message}`)
    return null
  }
}
function readJsonChecked(p) {
  const text = readChecked(p)
  if (text === null) return null
  try {
    return JSON.parse(text)
  } catch (e) {
    fail(`${p} 不是合法 JSON：${e.message}`)
    return null
  }
}

const pkg = readJsonChecked('package.json')
const tauriConf = readJsonChecked('src-tauri/tauri.conf.json')
const cargoText = readChecked('src-tauri/Cargo.toml')
const cargo = cargoText === null ? undefined : (cargoText.match(/^version\s*=\s*"([^"]*)"/m) || [])[1]
const latest = readJsonChecked('site/public/latest.json')
if (!pkg || !tauriConf || cargoText === null || !latest) {
  for (const m of problems) console.log(`✗ ${m}`)
  console.log(`\n${problems.length} 项不合格`)
  process.exit(1)
}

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

// ── 2. 页面数据必须从 RELEASE 读，不能写死（剔除注释，避免注释里的 RELEASE.xxx 误判）──
const appSrc = read('site/src/App.tsx')
const appCode = appSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1')
const appFields = ['version', 'size', 'md5', 'name']
const missingFields = appFields.filter((field) => !appCode.includes(`RELEASE.${field}`))
if (missingFields.length) {
  fail(`App 没有从 RELEASE 读取：${missingFields.join(', ')}`)
} else if (!/\burl\s*:\s*RELEASE\.url\b/.test(configSrc)) {
  fail('site/src/config.ts 的 PLATFORMS 没有从 RELEASE.url 读取下载地址')
} else {
  pass('App 的版本/大小/MD5/文件名与 PLATFORMS 的下载地址均从 site/src/config.ts 的 RELEASE 读取')
}

// ── 3. 安装包：相对地址就必须文件真的在（.gitignore 排除了 *.exe，clone 出来部署会 404）──
const releaseTarget = resolveDownloadPath(release.url)
if (releaseTarget.external) {
  pass(`下载地址是外部直链：${release.url}`)
} else {
  const file = releaseTarget.file
  if (!fs.existsSync(file)) {
    fail(
      `下载地址指向本站 ${release.url}，但文件不在（${DOWNLOAD_PUBLIC}/*.exe 被 .gitignore 排除了）。` +
        `部署前要么把包放进来并 git add -f，要么把 url 换成外部直链。`,
    )
  } else {
    const md5 = crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex')
    const size = fs.statSync(file).size
    if (md5 !== release.md5) fail(`MD5 不符：文件实际 ${md5}，站点写的 ${release.md5}`)
    else pass(`MD5 与 ${DOWNLOAD_PUBLIC}/ 里的包一致（${size.toLocaleString()} 字节）`)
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

const parsedVariants = parseVariants(configSrc)
const variantBlocks = parsedVariants ?? []
const requiredVariants = ['x64', 'arm64', 'x86', 'mac-arm64', 'mac-x64', 'appimage', 'deb']
if (!parsedVariants || variantBlocks.length === 0) {
  fail(parsedVariants ? '没从 site/src/config.ts 解析出任何 variant 配置' : '解析 site/src/config.ts 的 variants 配置失败（请检查结构）')
} else {
  const missingVariants = requiredVariants.filter((id) => !variantBlocks.some((b) => b.id === id))
  if (missingVariants.length) fail(`下载配置缺少 variant：${missingVariants.join(', ')}`)
  else pass('Windows 三架构 + macOS 两架构 + Linux AppImage/deb 配置齐全')
  for (const variant of variantBlocks) {
    const id = variant.id
    if (!id) {
      fail('某个 variant 缺少 id 配置')
      continue
    }
    if (id === 'x64') continue // 由 RELEASE 校验
    const body = variant.body
    // 明确标记 available: false 的变体（如 macOS 需要 macOS 主机构建）允许暂无安装包
    if (/\bavailable\s*:\s*false\b/.test(body)) {
      const v = readVariantField(body, 'version', release.version)
      if (v && v !== release.version) fail(`variant ${id} 的 version ${v} 与 RELEASE.version ${release.version} 不一致`)
      else pass(`variant ${id} 暂未提供安装包（available: false）`)
      continue
    }
    const url = readVariantField(body, 'url', release.version)
    const fileName = readVariantField(body, 'fileName', release.version)
    const size = readVariantField(body, 'size', release.version)
    const md5 = readVariantField(body, 'md5', release.version)
    const version = readVariantField(body, 'version', release.version)
    if (!url || !fileName || !size || !md5 || !version) {
      fail(`variant ${id} 缺少 url/fileName/size/md5/version 配置（或版本表达式无法解析）`)
      continue
    }
    if (version !== release.version) {
      fail(`variant ${id} 的 version ${version} 与 RELEASE.version ${release.version} 不一致`)
    }
    const urlBase = path.posix.basename(url.split(/[?#]/)[0])
    if (fileName !== urlBase) {
      fail(`variant ${id} 的 fileName（${fileName}）与 url 末尾（${urlBase}）不一致`)
    }
    const target = resolveDownloadPath(url)
    if (target.external) {
      pass(`variant ${id} 使用外部直链：${url}`)
      continue
    }
    if (!fs.existsSync(target.file)) {
      fail(`variant ${id} 安装包不存在：${url}`)
      continue
    }
    const actualName = path.basename(target.file)
    if (fileName !== actualName) {
      fail(`variant ${id} 的 fileName（${fileName}）与磁盘文件名（${actualName}）不一致`)
    }
    const actualMd5 = crypto.createHash('md5').update(fs.readFileSync(target.file)).digest('hex')
    const actualSize = fs.statSync(target.file).size
    const actualMib = (actualSize / 1048576).toFixed(2) + ' MiB'
    if (actualMd5 !== md5) fail(`variant ${id} MD5 不符：文件实际 ${actualMd5}，站点写的 ${md5}`)
    else if (actualMib !== size) fail(`variant ${id} 大小不符：文件实际 ${actualMib}，站点写的 ${size}`)
    else if (version === release.version) pass(`${id} 安装包一致（${actualSize.toLocaleString()} 字节，MD5 ${actualMd5}）`)
  }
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
const unavailableKeys = variantBlocks
  .filter((v) => /\bavailable\s*:\s*false\b/.test(v.body))
  .map((v) => (v.id === 'mac-arm64' ? 'macos-arm64' : v.id === 'mac-x64' ? 'macos-x64' : v.id))
const latestDownloads = latest.downloads && typeof latest.downloads === 'object' ? latest.downloads : {}
let downloadsOk = true
for (const key of downloadKeys) {
  const item = latestDownloads[key]
  if (!item) {
    if (unavailableKeys.includes(key)) continue
    fail(`latest.json 的 downloads 缺少 ${key}（应用内更新无法获取对应安装包）`)
    downloadsOk = false
    continue
  }
  if (!item.url || !item.fileName || !item.md5 || !item.size) {
    fail(`latest.json 的 downloads.${key} 字段不完整`)
    downloadsOk = false
    continue
  }
  if (item.url !== `${SITE_ORIGIN}/${DOWNLOAD_PATH}/${item.fileName}`) {
    fail(`latest.json downloads.${key} 的 url 不是预期绝对地址：${item.url}`)
    downloadsOk = false
    continue
  }
  const file = path.join(ROOT, DOWNLOAD_PUBLIC, item.fileName)
  if (!fs.existsSync(file)) {
    fail(`latest.json downloads.${key} 指向的安装包不存在：${DOWNLOAD_PUBLIC}/${item.fileName}`)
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
if (downloadsOk) pass(`latest.json 的 downloads 覆盖可用平台包且 MD5/大小一致（本次跳过 ${unavailableKeys.length} 个未提供变体）`)

// ── 4.5 SEO / GEO：必备静态文件与预渲染管线 ──
for (const file of ['robots.txt', 'sitemap.xml', 'llms.txt', 'llms-full.txt']) {
  if (!fs.existsSync(path.join(ROOT, 'site/public', file))) fail(`site/public/${file} 不存在（SEO/GEO 文件缺失）`)
}
const robots = read('site/public/robots.txt')
const sitemapLine = `Sitemap: ${SITE_ORIGIN}/sitemap.xml`
if (!robots.split(/\r?\n/).some((line) => line.trim() === sitemapLine)) {
  fail(`robots.txt 里的 Sitemap 不是 ${sitemapLine}`)
}
const sitemap = read('site/public/sitemap.xml')
for (const loc of [`${SITE_ORIGIN}/`, `${SITE_ORIGIN}/changelog.html`, `${SITE_ORIGIN}/feedback.html`]) {
  if (!sitemap.includes(`<loc>${loc}</loc>`)) fail(`sitemap.xml 没有包含 ${loc}`)
}
if (!String(pkg.scripts && pkg.scripts['site:build']).includes('prerender-site.cjs')) {
  fail('package.json 的 site:build 没有调用 prerender-site.cjs（构建后正文不会预渲染）')
} else {
  pass('SEO/GEO 文件齐全，site:build 含构建时预渲染')
}

// ── 4.6 SEO / GEO 元数据：三页都要有完整社交卡片 + 结构化数据 ──
const seoPages = ['site/index.html', 'site/changelog.html', 'site/feedback.html']
const requiredMeta = [
  ['property="og:type"', 'og:type'],
  ['property="og:title"', 'og:title'],
  ['property="og:description"', 'og:description'],
  ['property="og:image"', 'og:image'],
  ['property="og:url"', 'og:url'],
  ['property="og:locale"', 'og:locale'],
  ['property="og:site_name"', 'og:site_name'],
  ['name="twitter:card"', 'twitter:card'],
  ['name="twitter:title"', 'twitter:title'],
  ['name="twitter:description"', 'twitter:description'],
  ['name="twitter:image"', 'twitter:image'],
  ['name="theme-color"', 'theme-color'],
  ['name="author"', 'author'],
  ['rel="canonical"', 'canonical'],
]
let metaOk = true
for (const page of seoPages) {
  const html = read(page)
  for (const [needle, label] of requiredMeta) {
    if (!html.includes(needle)) {
      fail(`${page} 缺少 SEO 元标签 ${label}`)
      metaOk = false
    }
  }
  if (!html.includes('<html lang="zh-CN"')) {
    fail(`${page} 缺少 <html lang="zh-CN">`)
    metaOk = false
  }
}
if (metaOk) pass(`三页 SEO 元数据齐全（og:locale/site_name、twitter 标题描述、theme-color、author、canonical 等 ${requiredMeta.length} 项）`)

// 结构化数据类型齐全：首页 WebSite/SoftwareApplication/FAQPage；更新日志与反馈页 WebPage/BreadcrumbList
const seoSrc = read('site/src/seo.ts')
for (const type of ['WebSite', 'SoftwareApplication', 'FAQPage', 'WebPage', 'BreadcrumbList']) {
  if (!seoSrc.includes(`'@type': '${type}'`)) fail(`site/src/seo.ts 缺少 ${type} 结构化数据`)
}
if (String(pkg.scripts && pkg.scripts['site:build']).includes('prerender-site.cjs')) {
  const prerenderSrc = read('scripts/prerender-site.cjs')
  const jsonLdPages = (prerenderSrc.match(/jsonLd: true/g) || []).length
  if (jsonLdPages < 3) fail(`prerender-site.cjs 只为 ${jsonLdPages} 个页面注入 JSON-LD（应为 3 个：首页 + 更新日志 + 反馈）`)
  else pass('首页 / 更新日志 / 反馈页都注入 JSON-LD（WebSite / SoftwareApplication / FAQPage / WebPage / BreadcrumbList）')
}

// sitemap lastmod 不能过期到与当前发布脱节：至少要是合法 ISO 日期
const lastmods = [...sitemap.matchAll(/<lastmod>(\d{4}-\d{2}-\d{2})<\/lastmod>/g)].map((m) => m[1])
if (lastmods.length < 3) fail('sitemap.xml 的 lastmod 数量不足（应为 3 页各一个）')
else {
  const bad = lastmods.filter((d) => !/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d)))
  if (bad.length) fail(`sitemap.xml 有无效的 lastmod：${bad.join(', ')}`)
  else pass(`sitemap.xml lastmod 有效：${[...new Set(lastmods)].join(', ')}`)
}

// ── 5. 引用到的本站资源必须存在 ──
const srcFiles = ['site/index.html', 'site/changelog.html', 'site/feedback.html', ...fs.readdirSync(path.join(ROOT, 'site/src')).map((f) => `site/src/${f}`)]
const checkedAssets = new Set()
let assetsOk = true
for (const file of srcFiles) {
  if (!/\.(html|tsx|ts|css)$/.test(file)) continue
  for (const m of read(file).matchAll(/\.\/assets\/[A-Za-z0-9._/-]+/g)) {
    const rel = m[0].replace('./', '')
    if (checkedAssets.has(rel)) continue
    checkedAssets.add(rel)
    if (!fs.existsSync(path.join(ROOT, 'site/public', rel))) {
      fail(`${file} 引用了 ${m[0]}，但 site/public/${rel} 不存在`)
      assetsOk = false
    }
  }
}
if (assetsOk) pass(`页面引用的本站资源都在（${checkedAssets.size} 个）`)

// ── 6. 部署前才查的项 ──
if (DEPLOY) {
  // 模板里的 __SITE_ORIGIN__ 由 Vite 构建/开发时注入，这里按同一来源展开再校验
  const html = read('site/index.html').replaceAll('__SITE_ORIGIN__', SITE_ORIGIN)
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
