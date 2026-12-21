import { defineConfig } from 'vite'
// @ts-expect-error type error without @types/node package
import { resolve } from 'node:path'
// @ts-expect-error type error without @types/node package
import process from 'node:process'
import react from '@vitejs/plugin-react'

// 官网独立构建：根目录 site/，源码在 site/src，产物在 site/dist（无需后端，纯静态）
export default defineConfig({
  root: 'site',
  base: './',
  publicDir: 'public',
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    cssMinify: 'esbuild',
    rollupOptions: {
      input: {
        main: resolve(process.cwd(), 'site/index.html'),
        changelog: resolve(process.cwd(), 'site/changelog.html'),
        feedback: resolve(process.cwd(), 'site/feedback.html'),
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': { target: 'http://127.0.0.1:8080', changeOrigin: true },
    },
  },
})
