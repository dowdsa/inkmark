import { StrictMode } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import App from './App'
import './styles.css'

const container = document.querySelector('#root')
if (!container) throw new Error('missing #root')
const page = document.documentElement.dataset.page === 'changelog' ? 'changelog' : 'home'
const app = (
  <StrictMode>
    <App page={page} />
  </StrictMode>
)
// 生产构建由 prerender-site.cjs 注入了正文：hydrate；开发服务器为空则 createRoot
if (container.hasChildNodes()) hydrateRoot(container, app)
else createRoot(container).render(app)
