#!/usr/bin/env node
// Windows 三架构（x64 / ARM64 / x86）NSIS 安装包构建。
// 用法：node scripts/build-windows.cjs [x64,arm64,x86]
// 产物自动投递到 /mnt/g（G:\）与 site/public/download/。
const { spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')

const ROOT = path.join(__dirname, '..')
const tauri = path.join(ROOT, 'node_modules', '.bin', 'tauri')
const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
const TARGETS = [
  { arch: 'x64', target: 'x86_64-pc-windows-msvc', clang: false },
  { arch: 'arm64', target: 'aarch64-pc-windows-msvc', clang: true },
  { arch: 'x86', target: 'i686-pc-windows-msvc', clang: true },
]

const wanted = (process.argv[2] || TARGETS.map((t) => t.arch).join(',')).split(',')
for (const item of TARGETS) {
  if (!wanted.includes(item.arch)) continue
  console.log(`\n══ Windows ${item.arch}（${item.target}）══`)
  const env = { ...process.env }
  // aarch64/i686 走 clang 后端：cargo-xwin 默认 clang-cl 会传 /imsvc，clang 不认
  if (item.clang) env.XWIN_CROSS_COMPILER = 'clang'
  const r = spawnSync(tauri, ['build', '--target', item.target, '--runner', 'cargo-xwin', '--bundles', 'nsis'], {
    cwd: ROOT,
    env,
    stdio: 'inherit',
  })
  if (r.status !== 0) process.exit(r.status ?? 1)

  const outDir = path.join(ROOT, 'src-tauri', 'target', item.target, 'release', 'bundle', 'nsis')
  const exe = fs
    .readdirSync(outDir)
    .find((f) => f.endsWith('.exe') && f.includes(`_${version}_`))
  if (!exe) {
    console.error(`没找到 ${version} 安装包：${outDir}`)
    process.exit(1)
  }
  for (const dest of ['/mnt/g', path.join(ROOT, 'site', 'public', 'download')]) {
    if (!fs.existsSync(dest)) continue
    const target = path.join(dest, exe)
    fs.copyFileSync(path.join(outDir, exe), target)
    console.log(`投递 → ${target}`)
  }
}
