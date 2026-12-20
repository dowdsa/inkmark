#!/usr/bin/env node
// 把构建时预渲染的正文与 JSON-LD 注入 site/dist/index.html（无需后端）
const fs = require('fs')
const path = require('path')
const { pathToFileURL } = require('url')

const ROOT = path.join(__dirname, '..')
const SSR_DIR = path.join(ROOT, 'site', '.ssr')
const OUT_FILE = path.join(ROOT, 'site', 'dist', 'index.html')

;(async () => {
  const mod = await import(pathToFileURL(path.join(SSR_DIR, 'entry-server.js')).href)
  const appHtml = mod.render()
  const jsonLd = mod.renderJsonLd()
  let html = fs.readFileSync(OUT_FILE, 'utf8')
  if (!html.includes('<div id="root"></div>')) {
    throw new Error('site/dist/index.html 里没有找到 <div id="root"></div>')
  }
  html = html.replace('<div id="root"></div>', `<div id="root">${appHtml}</div>`)
  if (!html.includes('application/ld+json')) {
    html = html.replace('</head>', `    <script type="application/ld+json">${jsonLd}</script>\n  </head>`)
  }
  fs.writeFileSync(OUT_FILE, html)
  fs.rmSync(SSR_DIR, { recursive: true, force: true })
  console.log(`✓ 预渲染完成：正文 ${appHtml.length} 字符 + JSON-LD`)
})().catch((err) => {
  console.error(err)
  process.exit(1)
})
