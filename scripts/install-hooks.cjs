#!/usr/bin/env node
// 把 scripts/git-hooks/ 下的钩子装进本仓库的 hooks 目录（git worktree 也认）。
// 已存在且内容不同的钩子默认不覆盖 —— 那可能是你自己写的东西（--force 才覆盖）。
//
//   npm run hooks:install
const { execFileSync } = require('child_process')
const fs = require('fs')
const path = require('path')

const ROOT = path.join(__dirname, '..')
const SRC = path.join(ROOT, 'scripts', 'git-hooks')
const FORCE = process.argv.includes('--force')

let hooksDir
try {
  // --git-path 返回相对当前目录的路径，且 worktree 会指到 .git/worktrees/<名>/hooks
  hooksDir = path.resolve(ROOT, execFileSync('git', ['rev-parse', '--git-path', 'hooks'], { cwd: ROOT, encoding: 'utf8' }).trim())
} catch (e) {
  console.error('拿不到 hooks 目录（不在 git 仓库里？）：' + String(e).slice(0, 120))
  process.exit(1)
}
fs.mkdirSync(hooksDir, { recursive: true })

let changed = 0
for (const name of fs.readdirSync(SRC)) {
  const src = path.join(SRC, name)
  const dst = path.join(hooksDir, name)
  const want = fs.readFileSync(src)
  if (fs.existsSync(dst) && !fs.readFileSync(dst).equals(want)) {
    if (!FORCE) {
      console.log(`跳过 ${name}：目标已存在且内容不同（要覆盖加 --force）\n  ${dst}`)
      continue
    }
    fs.copyFileSync(dst, dst + '.before-inkmark')
    console.log(`已备份旧钩子 → ${dst}.before-inkmark`)
  }
  fs.writeFileSync(dst, want, { mode: 0o755 })
  fs.chmodSync(dst, 0o755)
  console.log(`已安装 ${name} → ${dst}`)
  changed++
}
console.log(changed ? `\n下一步：git push 前会自动跑许可红线检查。` : '\n没有安装任何钩子。')
