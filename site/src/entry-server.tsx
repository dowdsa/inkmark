import { renderToString } from 'react-dom/server'
import App from './App'
import { buildJsonLd } from './seo'

// 构建时预渲染：让不执行 JS 的爬虫与 AI 抓取器也能看到完整正文
export function render(): string {
  return renderToString(<App />)
}

export function renderJsonLd(): string {
  return JSON.stringify(buildJsonLd()).replace(/</g, '\\u003c')
}
