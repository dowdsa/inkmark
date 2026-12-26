#!/usr/bin/env node
// macOS 安装包构建（Apple Silicon / Intel）。必须在 macOS 主机上运行：
// Linux 无法提供 Apple SDK / hdiutil / codesign，不能在别的系统上交叉编译 DMG。
// 用法：node scripts/build-macos.cjs [arm64|x64|arm64,x64]（默认两个架构都构建）
const { spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')

if (process.platform !== 'darwin') {
  console.error('build:mac 只能在 macOS 上运行：Tauri 的 macOS 打包依赖 Apple SDK / hdiutil / codesign，不能在 Linux 交叉编译。')
  process.exit(1)
}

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
  { arch: 'arm64', target: 'aarch64-apple-darwin' },
  { arch: 'x64', target: 'x86_64-apple-darwin' },
]
const rawWanted = (process.argv[2] || TARGETS.map((t) => t.arch).join(','))
  .split(',')
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean)
if (rawWanted.length === 0) {
  console.error('没有指定要构建的架构（可选：arm64,x64）')
  process.exit(1)
}
const unknown = rawWanted.filter((a) => !TARGETS.some((t) => t.arch === a))
if (unknown.length) {
  console.error(`未知架构：${unknown.join(', ')}（可选：arm64,x64）`)
  process.exit(1)
}
const wanted = rawWanted

for (const item of TARGETS) {
  if (!wanted.includes(item.arch)) continue
  console.log(`\n══ macOS ${item.arch}（${item.target}）══`)
  const r = spawnSync(tauri, ['build', '--target', item.target, '--bundles', 'app,dmg'], {
    cwd: ROOT,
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
  const dir = path.join(ROOT, 'src-tauri', 'target', item.target, 'release', 'bundle', 'dmg')
  if (!fs.existsSync(dir)) {
    console.error(`没找到 DMG 目录：${dir}`)
    process.exit(1)
  }
  const dmgs = fs.readdirSync(dir).filter((f) => f.endsWith('.dmg') && f.includes(`_${version}_`))
  if (dmgs.length === 0) {
    console.error(`没找到版本 ${version} 的 DMG：${dir}（请确认 tauri.conf.json 与 package.json 的版本一致）`)
    process.exit(1)
  }
  const destDir = path.join(ROOT, 'site', 'public', 'download')
  fs.mkdirSync(destDir, { recursive: true })
  for (const file of dmgs) {
    fs.copyFileSync(path.join(dir, file), path.join(destDir, file))
    console.log(`投递 → ${path.join(destDir, file)}`)
  }
}
