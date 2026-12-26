import { StrictMode } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import App from './App.tsx'
import { isPage } from './config'
import './styles.css'

const container = document.querySelector('#root')
if (!container) {
  throw new Error('missing #root')
}
const dataPage = document.documentElement.dataset.page
const page = isPage(dataPage) ? dataPage : 'home'
const app = (
  <StrictMode>
    <App page={page} />
  </StrictMode>
)
// 生产构建由 prerender-site.cjs 注入了正文：hydrate；开发服务器为空则 createRoot
if (container.firstElementChild) {
  hydrateRoot(container, app)
} else {
  createRoot(container).render(app)
}
