import { defineConfig } from 'vite'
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
  },
  server: {
    port: 5173,
  },
})
