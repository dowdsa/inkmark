import { renderToString } from 'react-dom/server'
import App from './App.tsx'
import type { Page } from './config.ts'
import { buildJsonLd, buildSubpageJsonLd } from './seo.ts'

// 构建时预渲染：让不执行 JS 的爬虫与 AI 抓取器也能看到完整正文
export function render(page: Page = 'home'): string {
  return renderToString(<App page={page} />)
}

export function renderJsonLd(page: Page = 'home'): string {
  const data = page === 'home' ? buildJsonLd() : buildSubpageJsonLd(page)
  return JSON.stringify(data).replace(/</g, '\\u003c')
}
