import { defineConfig } from 'vite'
// @ts-expect-error type error without @types/node package
import { resolve } from 'node:path'
// @ts-expect-error type error without @types/node package
import process from 'node:process'
import react from '@vitejs/plugin-react'

// 管理后台独立构建：root=server/admin，产物到 server/admin-dist 供 Go embed 托管
export default defineConfig({
  root: resolve(process.cwd(), 'server/admin'),
  base: '/admin/',
  plugins: [react()],
  build: {
    outDir: resolve(process.cwd(), 'server/admin-dist'),
    emptyOutDir: true,
    cssMinify: 'esbuild',
  },
  server: {
    port: 5174,
    proxy: {
      '/api': { target: 'http://127.0.0.1:8080', changeOrigin: true },
    },
  },
})
