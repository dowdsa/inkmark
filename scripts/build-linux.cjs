#!/usr/bin/env node
// Linux x64 安装包构建（deb / AppImage）。用法：node scripts/build-linux.cjs [deb,appimage]
// 产物投递到 /mnt/g（若存在）与 site/public/download/。
const { spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')

if (process.platform !== 'linux') {
  console.error('build:linux 只能在 Linux 上运行')
  process.exit(1)
}

const ROOT = path.join(__dirname, '..')
const tauri = path.join(ROOT, 'node_modules', '.bin', 'tauri')
const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
const wanted = (process.argv[2] || 'deb,appimage').split(',')
const bundles = []
if (wanted.includes('deb')) bundles.push('deb', path.join(ROOT, 'src-tauri/target/release/bundle/deb'))
if (wanted.includes('appimage')) bundles.push('appimage', path.join(ROOT, 'src-tauri/target/release/bundle/appimage'))

const selected = []
for (let i = 0; i < bundles.length; i += 2) selected.push(bundles[i])
const r = spawnSync(tauri, ['build', '--bundles', selected.join(',')], { cwd: ROOT, stdio: 'inherit' })
if (r.status !== 0) process.exit(r.status ?? 1)

for (let i = 0; i < bundles.length; i += 2) {
  const dir = bundles[i + 1]
  if (!fs.existsSync(dir)) continue
  for (const file of fs.readdirSync(dir)) {
    if (!/\.(deb|AppImage)$/.test(file) || !file.includes(`_${version}_`)) continue
    for (const dest of ['/mnt/g', path.join(ROOT, 'site/public/download')]) {
      if (!fs.existsSync(dest)) continue
      const target = path.join(dest, file)
      fs.copyFileSync(path.join(dir, file), target)
      if (file.endsWith('.AppImage')) fs.chmodSync(target, 0o755)
      console.log(`投递 → ${target}`)
    }
  }
}
