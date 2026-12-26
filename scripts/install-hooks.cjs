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

if (!fs.existsSync(SRC)) {
  console.error(`钩子源目录不存在：${SRC}`)
  process.exit(1)
}

let hooksDir
try {
  // --git-path 返回相对当前目录的路径，且 worktree 会指到 .git/worktrees/<名>/hooks
  hooksDir = path.resolve(ROOT, execFileSync('git', ['rev-parse', '--git-path', 'hooks'], { cwd: ROOT, encoding: 'utf8' }).trim())
} catch (e) {
  console.error('拿不到 hooks 目录（不在 git 仓库里？）：' + String(e).slice(0, 120))
  process.exit(1)
}
fs.mkdirSync(hooksDir, { recursive: true })

// Git 认得的钩子名；README.md、.DS_Store 之类的说明文件不装。
const HOOK_NAMES = new Set([
  'applypatch-msg', 'pre-applypatch', 'post-applypatch', 'pre-commit', 'pre-merge-commit',
  'prepare-commit-msg', 'commit-msg', 'post-commit', 'pre-rebase', 'post-checkout',
  'post-merge', 'pre-push', 'pre-receive', 'update', 'proc-receive', 'post-receive',
  'post-update', 'reference-transaction', 'push-to-checkout', 'pre-auto-gc', 'post-rewrite',
  'sendemail-validate', 'fsmonitor-watchman', 'p4-changelist', 'p4-prepare-changelist',
  'p4-post-changelist', 'p4-pre-submit', 'post-index-change',
])

let changed = 0
for (const entry of fs.readdirSync(SRC, { withFileTypes: true })) {
  if (!entry.isFile()) continue
  const name = entry.name
  if (!HOOK_NAMES.has(name)) {
    console.warn(`跳过非钩子文件：${name}`)
    continue
  }
  const src = path.join(SRC, name)
  const dst = path.join(hooksDir, name)
  const want = fs.readFileSync(src)
  if (fs.existsSync(dst) && !fs.readFileSync(dst).equals(want)) {
    if (!FORCE) {
      console.log(`跳过 ${name}：目标已存在且内容不同（要覆盖加 --force）\n  ${dst}`)
      continue
    }
    const backup = dst + '.before-inkmark'
    if (fs.existsSync(backup)) {
      console.log(`备份已存在，保留原始备份 → ${backup}`)
    } else {
      fs.copyFileSync(dst, backup)
      console.log(`已备份旧钩子 → ${backup}`)
    }
  }
  fs.writeFileSync(dst, want, { mode: 0o755 })
  fs.chmodSync(dst, 0o755)
  console.log(`已安装 ${name} → ${dst}`)
  changed++
}
console.log(changed ? `\n下一步：git push 前会自动跑许可红线检查。` : '\n没有安装任何钩子。')
