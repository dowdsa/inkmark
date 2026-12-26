#!/usr/bin/env node
// Linux x64 安装包构建（deb / AppImage）。用法：node scripts/build-linux.cjs [deb,appimage]
// 产物投递到 site/public/download/ 与 LINUX_DIST_DIRS（可选，多个目录用 path.delimiter 分隔）。
const { spawnSync } = require('child_process')
const fs = require('fs')
const path = require('path')

if (process.platform !== 'linux') {
  console.error('build:linux 只能在 Linux 上运行')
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
const KNOWN = ['deb', 'appimage']
const wanted = (process.argv[2] || 'deb,appimage')
  .split(',')
  .map((s) => s.trim().toLowerCase())
  .filter(Boolean)
if (wanted.length === 0) {
  console.error('没有指定要构建的包类型（可选：deb,appimage）')
  process.exit(1)
}
const unknown = wanted.filter((x) => !KNOWN.includes(x))
if (unknown.length) {
  console.error(`未知包类型：${unknown.join(', ')}（可选：deb,appimage）`)
  process.exit(1)
}
const bundles = []
if (wanted.includes('deb')) bundles.push({ name: 'deb', dir: path.join(ROOT, 'src-tauri/target/release/bundle/deb') })
if (wanted.includes('appimage')) bundles.push({ name: 'appimage', dir: path.join(ROOT, 'src-tauri/target/release/bundle/appimage') })
if (bundles.length === 0) {
  console.error('没有匹配的 Linux 安装包类型')
  process.exit(1)
}

const r = spawnSync(tauri, ['build', '--bundles', bundles.map((b) => b.name).join(',')], {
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

const extraDests = (process.env.LINUX_DIST_DIRS || '').split(path.delimiter).filter(Boolean)
const siteDest = path.join(ROOT, 'site/public/download')
fs.mkdirSync(siteDest, { recursive: true })
const destDirs = [siteDest]
for (const dest of extraDests) {
  if (!fs.existsSync(dest)) {
    console.warn(`跳过投递（目录不存在）：${dest}`)
    continue
  }
  destDirs.push(dest)
}

for (const bundle of bundles) {
  const dir = bundle.dir
  if (!fs.existsSync(dir)) {
    console.error(`没找到 ${bundle.name} 产物目录：${dir}`)
    process.exit(1)
  }
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(bundle.name === 'deb' ? '.deb' : '.AppImage') && f.includes(`_${version}_`))
  if (files.length === 0) {
    console.error(`没找到版本 ${version} 的 ${bundle.name} 安装包：${dir}`)
    process.exit(1)
  }
  for (const file of files) {
    for (const dest of destDirs) {
      const target = path.join(dest, file)
      fs.copyFileSync(path.join(dir, file), target)
      if (file.endsWith('.AppImage')) fs.chmodSync(target, 0o755)
      console.log(`投递 → ${target}`)
    }
  }
}
