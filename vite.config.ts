import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// @ts-expect-error type error without @types/node package
import process from "node:process";
const host = process.env.TAURI_DEV_HOST;

// CSS 压缩走 esbuild：当年是因为 Typora 原版 CSS 里的 @include-when-export 等非标准 at 规则
// 会让 lightningcss 直接报错。那批文件已经删了（见 AGENTS.md 第 2 节），
// 但我们的 styles/ 是照它的度量写的，留着这条比改回来再验一次便宜。
// 注意：配置文件本身由 tsconfig.node.json 检查（npx tsc -p tsconfig.node.json --noEmit）。

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: { cssMinify: 'esbuild' },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
});
