#!/usr/bin/env node
// 把构建时预渲染的正文与 JSON-LD 注入 site/dist/index.html（无需后端）
const fs = require('fs')
const path = require('path')
const { pathToFileURL } = require('url')

const ROOT = path.join(__dirname, '..')
const SSR_DIR = path.join(ROOT, 'site', '.ssr')
const DIST_DIR = path.join(ROOT, 'site', 'dist')
const PAGES = [
  { file: 'index.html', page: 'home', jsonLd: true },
  { file: 'changelog.html', page: 'changelog', jsonLd: true },
  { file: 'feedback.html', page: 'feedback', jsonLd: true },
]
const ROOT_MARKER = '<div id="root"></div>'

;(async () => {
  const entry = path.join(SSR_DIR, 'entry-server.js')
  if (!fs.existsSync(entry)) {
    throw new Error(`找不到 SSR 产物 ${path.relative(ROOT, entry)}（请先执行 site:build 的 SSR 构建）`)
  }
  const mod = await import(pathToFileURL(entry).href)
  for (const { file, page, jsonLd: withJsonLd } of PAGES) {
    const jsonLd = mod.renderJsonLd(page)
    const outFile = path.join(DIST_DIR, file)
    let html = fs.readFileSync(outFile, 'utf8')
    if (!html.includes(ROOT_MARKER)) {
      throw new Error(`${path.relative(ROOT, outFile)} 里没有找到 ${ROOT_MARKER}`)
    }
    const appHtml = mod.render(page)
    // 用 replacer 函数按字面插入：字符串替换会把正文里的 $& / $` / $' / $$ 当特殊模式解析
    html = html.replace(ROOT_MARKER, () => `<div id="root">${appHtml}</div>`)
    let jsonLdNote = ''
    if (withJsonLd) {
      if (html.includes('application/ld+json')) {
        jsonLdNote = '（已有 JSON-LD）'
      } else {
        if (!html.includes('</head>')) {
          throw new Error(`${path.relative(ROOT, outFile)} 里没有找到 </head>，无法注入 JSON-LD`)
        }
        html = html.replace('</head>', () => `    <script type="application/ld+json">${jsonLd}</script>\n  </head>`)
        jsonLdNote = ' + JSON-LD'
      }
    }
    fs.writeFileSync(outFile, html)
    console.log(`✓ 预渲染 ${file}：正文 ${appHtml.length} 字符${jsonLdNote}`)
  }
  fs.rmSync(SSR_DIR, { recursive: true, force: true })
})().catch((err) => {
  console.error(err)
  process.exit(1)
})
