#!/usr/bin/env node
// Windows 三架构（x64 / ARM64 / x86）NSIS 安装包构建。
// 用法：node scripts/build-windows.cjs [x64,arm64,x86]
// 产物自动投递到 site/public/download/ 与 WIN_DIST_DIRS（可选，多个目录用 path.delimiter 分隔）。
const { spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')

const ROOT = path.join(__dirname, '..')
const tauri = path.join(ROOT, 'node_modules', '.bin', 'tauri')
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))
const tauriConf = JSON.parse(fs.readFileSync(path.join(ROOT, 'src-tauri', 'tauri.conf.json'), 'utf8'))
const version = String(tauriConf.version ?? '')
if (!version || version !== pkg.version) {
  console.error(`版本不一致：package.json=${pkg.version}，src-tauri/tauri.conf.json=${version || '(空)'}`)
  process.exit(1)
}
const TARGETS = [
  { arch: 'x64', target: 'x86_64-pc-windows-msvc', clang: false },
  { arch: 'arm64', target: 'aarch64-pc-windows-msvc', clang: true },
  { arch: 'x86', target: 'i686-pc-windows-msvc', clang: true },
]
const wanted = (process.argv[2] || TARGETS.map((t) => t.arch).join(','))
  .split(',')
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean)
if (wanted.length === 0) {
  console.error('没有指定要构建的架构（可选：x64,arm64,x86）')
  process.exit(1)
}
const unknown = wanted.filter((a) => !TARGETS.some((t) => t.arch === a))
if (unknown.length) {
  console.error(`未知架构：${unknown.join(', ')}（可选：x64,arm64,x86）`)
  process.exit(1)
}

const extraDests = (process.env.WIN_DIST_DIRS || '').split(path.delimiter).filter(Boolean)
const siteDest = path.join(ROOT, 'site', 'public', 'download')
fs.mkdirSync(siteDest, { recursive: true })
const destDirs = [siteDest]
for (const dest of extraDests) {
  if (!fs.existsSync(dest)) {
    console.warn(`跳过投递（目录不存在）：${dest}`)
    continue
  }
  destDirs.push(dest)
}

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
  if (r.error) {
    console.error(`无法启动 tauri CLI（${tauri}）：${r.error.message}，请先执行 npm install`)
    process.exit(1)
  }
  if (r.status !== 0) {
    if (r.signal) console.error(`tauri build 被信号中止：${r.signal}`)
    process.exit(r.status ?? 1)
  }

  const outDir = path.join(ROOT, 'src-tauri', 'target', item.target, 'release', 'bundle', 'nsis')
  if (!fs.existsSync(outDir)) {
    console.error(`没找到安装包目录：${outDir}`)
    process.exit(1)
  }
  const exe = fs
    .readdirSync(outDir)
    .find((f) => f.endsWith('.exe') && f.includes(`_${version}_`))
  if (!exe) {
    console.error(`没找到 ${version} 安装包：${outDir}`)
    process.exit(1)
  }
  for (const dest of destDirs) {
    const target = path.join(dest, exe)
    fs.copyFileSync(path.join(outDir, exe), target)
    console.log(`投递 → ${target}`)
  }
}
