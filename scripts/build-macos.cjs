#!/usr/bin/env node
// macOS 安装包构建（Apple Silicon / Intel）。必须在 macOS 主机上运行：
// Linux 无法提供 Apple SDK / hdiutil / codesign，不能在别的系统上交叉编译 DMG。
// 用法：node scripts/build-macos.cjs [remote|arm64|x64]（默认两个架构都构建）
const { spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')

if (process.platform !== 'darwin') {
  console.error('build:mac 只能在 macOS 上运行：Tauri 的 macOS 打包依赖 Apple SDK / hdiutil / codesign，不能在 Linux 交叉编译。')
  process.exit(1)
}

const ROOT = path.join(__dirname, '..')
const tauri = path.join(ROOT, 'node_modules', '.bin', 'tauri')
const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
const wanted = (process.argv[2] || 'arm64,x64').split(',')
const TARGETS = [
  { arch: 'arm64', target: 'aarch64-apple-darwin' },
  { arch: 'x64', target: 'x86_64-apple-darwin' },
]

for (const item of TARGETS) {
  if (!wanted.includes(item.arch)) continue
  console.log(`\n══ macOS ${item.arch}（${item.target}）══`)
  const r = spawnSync(tauri, ['build', '--target', item.target, '--bundles', 'app,dmg'], {
    cwd: ROOT,
    stdio: 'inherit',
  })
  if (r.status !== 0) process.exit(r.status ?? 1)
  const dir = path.join(ROOT, 'src-tauri', 'target', item.target, 'release', 'bundle', 'dmg')
  if (!fs.existsSync(dir)) {
    console.error(`没找到 DMG 目录：${dir}`)
    process.exit(1)
  }
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.dmg') && f.includes(`_${version}_`))) {
    const destDir = path.join(ROOT, 'site', 'public', 'download')
    fs.mkdirSync(destDir, { recursive: true })
    fs.copyFileSync(path.join(dir, file), path.join(destDir, file))
    console.log(`投递 → ${path.join(destDir, file)}`)
  }
}
