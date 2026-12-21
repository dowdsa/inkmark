import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../../../site/src/styles.css'
import './admin.css'
import App from './App.tsx'

const container = document.querySelector('#root')
if (!container) {
  throw new Error('missing #root')
}
createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
