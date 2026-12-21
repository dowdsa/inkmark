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
  { file: 'changelog.html', page: 'changelog', jsonLd: false },
  { file: 'feedback.html', page: 'feedback', jsonLd: false },
]

;(async () => {
  const mod = await import(pathToFileURL(path.join(SSR_DIR, 'entry-server.js')).href)
  const jsonLd = mod.renderJsonLd()
  for (const { file, page, jsonLd: withJsonLd } of PAGES) {
    const outFile = path.join(DIST_DIR, file)
    let html = fs.readFileSync(outFile, 'utf8')
    if (!html.includes('<div id="root"></div>')) {
      throw new Error(`site/dist/${file} 里没有找到 <div id="root"></div>`)
    }
    const appHtml = mod.render(page)
    html = html.replace('<div id="root"></div>', `<div id="root">${appHtml}</div>`)
    if (withJsonLd && !html.includes('application/ld+json')) {
      html = html.replace('</head>', `    <script type="application/ld+json">${jsonLd}</script>\n  </head>`)
    }
    fs.writeFileSync(outFile, html)
    console.log(`✓ 预渲染 ${file}：正文 ${appHtml.length} 字符${withJsonLd ? ' + JSON-LD' : ''}`)
  }
  fs.rmSync(SSR_DIR, { recursive: true, force: true })
})().catch((err) => {
  console.error(err)
  process.exit(1)
})
