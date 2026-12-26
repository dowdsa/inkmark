import { defineConfig } from 'vite'
import type { Plugin } from 'vite'
import { resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { SITE_ORIGIN } from './site/src/config.ts'

const configDir = fileURLToPath(new URL('.', import.meta.url))

// 静态 HTML 里的 canonical/og:url 用占位符，构建/开发时统一注入站点域名，避免多处硬编码漂移
const siteOriginPlugin: Plugin = {
  name: 'inkmark-site-origin',
  transformIndexHtml: (html) => html.split('__SITE_ORIGIN__').join(SITE_ORIGIN),
}

// 官网独立构建：根目录 site/，源码在 site/src，产物在 site/dist（无需后端，纯静态）
export default defineConfig({
  root: resolve(configDir, 'site'),
  base: './',
  publicDir: 'public',
  plugins: [react(), siteOriginPlugin],
  build: {
    outDir: resolve(configDir, 'site/dist'),
    emptyOutDir: true,
    cssMinify: 'esbuild',
    rollupOptions: {
      input: {
        main: resolve(configDir, 'site/index.html'),
        changelog: resolve(configDir, 'site/changelog.html'),
        feedback: resolve(configDir, 'site/feedback.html'),
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: process.env.ADMIN_API_TARGET ?? 'http://127.0.0.1:8080',
        changeOrigin: true,
      },
    },
  },
})
