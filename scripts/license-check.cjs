#!/usr/bin/env node
// 许可红线机器检查。动机：AGENTS.md 第 2 节规矩 3 是「不许再引入 Typora 专有资源、
// 这个仓库要能公开分发」——过去这条只靠人记（三个提交手工拆完就没下文了），
// 一次 `npm i` 顺手装进个 GPL 依赖、或者又从别处拷来一份 Typora CSS 都不会被发现。
//
//   npm run license:check        平时/pre-push 跑
//
// 三件事：
//  1. 依赖许可：扫主应用 package-lock.json，分「宽松 / 弱 copyleft / 需显式豁免 / 违规」四档；
//     并从根 dependencies 做可达性分析，区分「会进安装包」和「只在开发期」——红线主要卡前者。
//  2. 专有资源路径：src/typora/、diagram.min.js、*.asar 这类东西一旦回来就报错。
//  3. 专有版权文本：src/ 与 public/ 下的源文件里出现 Typora 版权声明/官网地址就报错。
//
// 零依赖，只用 node 内置模块。
const fs = require('fs')
const path = require('path')
const { execFileSync } = require('child_process')

const ROOT = path.join(__dirname, '..')
const readJson = (p) => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'))

// ── 许可分类 ──
// 宽松：可直接随二进制分发
const OK_IDS = new Set([
  'MIT', 'ISC', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'BSD', '0BSD',
  'CC0-1.0', 'CC-BY-4.0', 'Unlicense', 'Python-2.0', 'Zlib', 'BlueOak-1.0.0',
])
// 弱 copyleft（文件级）：允许，但分发时要保留其许可声明，单独列出来让人知情
const WEAK = /MPL-2\.0|EPL-2\.0|LGPL-2\.[01]|CECILL/i
// 明确违规：强 copyleft / 非商业 / 源码可见但不可分发（LGPL-2.x 属弱 copyleft，见 WEAK）
const FORBIDDEN = /AGPL|(?<!L)GPL|LGPL(?!-2\.[01])|CPOL|SSPL|BEESLY|NonCommercial|CommonsClause|Attribution-NonCommercial/i
// 需要显式豁免的：登记了理由才放行（宁可让人手动加一行，也不要静默放过一个非 OSI 许可）
const EXCEPTIONS = {}
const exceptionFor = (name) => {
  if (EXCEPTIONS[name]) return EXCEPTIONS[name]
  const own = Object.keys(EXCEPTIONS).find((k) => name.startsWith(k + '/'))
  return own ? EXCEPTIONS[own] : null
}

// LICENSE 文件兜底：lock 与 package.json 都没写 license 字段时，按正文关键词判。
// 顺序要紧：AGPL/LGPL 要在 GPL 之前判（正文里都含 "GENERAL PUBLIC LICENSE"）。
const LICENSE_FILE_PATTERNS = [
  [/^\s*(the )?MIT licen[cs]e/i, 'MIT'],
  [/permission is hereby granted, free of charge/i, 'MIT'],
  [/apache licen[cs]e version 2/i, 'Apache-2.0'],
  [/internet software consortium/i, 'ISC'],
  [/mozilla public license version 2/i, 'MPL-2.0'],
  [/gnu Affero general public license/i, 'AGPL-3.0'],
  [/gnu lesser general public license/i, 'LGPL'],
  [/gnu general public license/i, 'GPL'],
  [/redistribution and use in source and binary forms/i, 'BSD'],
  [/the unlicense|cc0 1\.0 universal/i, 'Unlicense'],
]

/** "MIT OR Apache-2.0" / "(MPL-2.0 OR Apache-2.0)" / "MIT AND ISC" / "MIT/Apache-2.0" → 拆成候选，全部宽松才算宽松 */
function licenseParts(s) {
  return s
    .replace(/[()]/g, '')
    .split(/\s+OR\s+|\s*\|\|\s*|\s+AND\s+|\s*&&\s*|\s*\/\s*/i)
    .map((x) => x.trim())
    .filter(Boolean)
}

function classify(license) {
  const s = String(license || '').trim()
  if (!s) return 'UNKNOWN'
  if (/^SEE LICENSE IN/i.test(s)) return 'MUST_READ'
  const parts = licenseParts(s)
  if (parts.length === 0) return 'UNKNOWN'
  // 按候选逐项判：任一项违规即违规；宽松 + 弱 copyleft 混合算 WEAK；有判不出的项则 UNKNOWN
  let hasWeak = false
  let hasUnknown = false
  for (const part of parts) {
    if (FORBIDDEN.test(part)) return 'FORBIDDEN'
    if (WEAK.test(part)) {
      hasWeak = true
      continue
    }
    if (!OK_IDS.has(part)) hasUnknown = true
  }
  if (hasUnknown) return 'UNKNOWN'
  if (hasWeak) return 'WEAK'
  return 'PERMISSIVE'
}

// ── 1. 依赖许可 ──
function scanLock(lockRel, label, runtimeRoots) {
  const lockPath = path.join(ROOT, lockRel)
  if (!fs.existsSync(lockPath)) return { rows: [], reachable: 0, skipped: lockRel + ' 不存在（未安装？）' }
  const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'))
  const pkgs = lock.packages || {}
  const nmDir = path.join(path.dirname(lockPath), 'node_modules')

  // 从根 dependencies 做可达性：能走到的包会进安装包，走不到的只在开发期
  // 嵌套安装时取最后一段作为包名（够用：只为分档，不做精确 hoist 模拟）
  const leafOf = (key) => key.split('node_modules/').pop()
  const byLeaf = new Map()
  for (const [k, v] of Object.entries(pkgs)) {
    const leaf = leafOf(k)
    const list = byLeaf.get(leaf)
    if (list) list.push(v)
    else byLeaf.set(leaf, [v])
  }
  const reachable = new Set()
  const queue = [...runtimeRoots]
  let qi = 0
  while (qi < queue.length) {
    const name = queue[qi++]
    if (reachable.has(name)) continue
    reachable.add(name)
    for (const v of byLeaf.get(name) || []) {
      for (const d of Object.keys(v.dependencies || {})) queue.push(d)
      for (const d of Object.keys(v.optionalDependencies || {})) queue.push(d)
    }
  }

  const rows = []
  for (const [key, v] of Object.entries(pkgs)) {
    if (key === '' || !key.startsWith('node_modules/')) continue
    const name = leafOf(key)
    let lic = v.license
    if (lic && typeof lic === 'object') lic = lic.type
    let src = 'lock'
    if (!lic) {
      const pj = path.join(nmDir, name, 'package.json')
      if (fs.existsSync(pj)) {
        const meta = JSON.parse(fs.readFileSync(pj, 'utf8'))
        // 老包把许可写成对象 license: { type: 'MIT' }，或 licenses: [{ type: 'MIT' }] 数组
        const metaLic = typeof meta.license === 'string' ? meta.license : meta.license?.type
        lic = metaLic ?? (Array.isArray(meta.licenses)
          ? meta.licenses.map((x) => (typeof x === 'string' ? x : x?.type)).filter(Boolean).join(' OR ')
          : undefined)
        src = 'package.json'
      }
    }
    if (!lic) {
      for (const f of ['LICENSE', 'license', 'LICENSE.md', 'license.md', 'LICENCE']) {
        const p = path.join(nmDir, name, f)
        if (!fs.existsSync(p)) continue
        const head = fs.readFileSync(p, 'utf8').replace(/\s+/g, ' ').slice(0, 1500)
        const hit = LICENSE_FILE_PATTERNS.find(([re]) => re.test(head))
        if (hit) { lic = hit[1]; src = f; break }
      }
    }
    rows.push({ name, label, lic: String(lic || ''), src, tier: classify(lic), runtime: reachable.has(name) })
  }
  return { rows, reachable: reachable.size }
}

const app = readJson('package.json')
const runtimeRoots = Object.keys(app.dependencies || {})
const main = scanLock('package-lock.json', '应用', runtimeRoots)

const all = [...(main.rows || [])]
const problems = []
const notes = []
if (main.skipped) notes.push(`跳过依赖许可扫描：${main.skipped}`)
const byTier = { PERMISSIVE: [], WEAK: [], FORBIDDEN: [], MUST_READ: [], UNKNOWN: [] }
const exempted = []

for (const r of all) {
  const exc = exceptionFor(r.name)
  if (exc) {
    exempted.push(r.name)
    continue
  }
  byTier[r.tier].push(r)
}
if (exempted.length) notes.push(`登记的豁免依赖 ${exempted.length} 个：${exempted.join(', ')}`)
for (const r of byTier.FORBIDDEN)
  problems.push(`强 copyleft/非商业许可：${r.label} → ${r.name}@${r.lic}${r.runtime ? '（会进安装包）' : ''}`)
for (const r of byTier.MUST_READ)
  problems.push(`许可写着「SEE LICENSE IN …」，没登记豁免理由：${r.label} → ${r.name}`)
for (const r of byTier.UNKNOWN) {
  if (r.runtime) problems.push(`许可判不出来且会进安装包：${r.label} → ${r.name}`)
  else notes.push(`许可判不出来（仅开发期）：${r.label} → ${r.name}`)
}
if (byTier.WEAK.length)
  notes.push(
    `弱 copyleft（MPL/EPL，文件级；分发时要保留其许可声明）${byTier.WEAK.length} 个：` +
      byTier.WEAK.map((r) => r.name).slice(0, 6).join(', ') +
      (byTier.WEAK.length > 6 ? ' …' : '')
  )

// ── 2. 专有资源路径 ──
const FORBIDDEN_PATH = [/^src\/typora\//, /diagram\.min\.js$/, /\.asar$/, /^src\/typora$/]
let tracked = []
try {
  tracked = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean)
} catch (e) {
  // 红线检查不能 fail-open：拿不到文件清单就无法证明没有专有资源/版权文本，按违规处理
  problems.push(`git ls-files 不可用，无法检查专有资源路径/版权文本：${e.message}`)
}
for (const f of tracked) {
  for (const re of FORBIDDEN_PATH)
    if (re.test(f)) problems.push(`专有资源路径回来了：${f}`)
}

// ── 3. 专有版权文本（只看会分发的源文件，不看 docs/ 与 AGENTS.md —— 那里提 Typora 是正常的对标说明）──
const SCANNABLE = /\.(css|js|cjs|mjs|ts|tsx|rs|html)$/i
const COPYRIGHT_MARKERS = [/Copyright[^\n]{0,60}Typora/i, /typora\.io/i, /Typora.{0,20}proprietary/i]
for (const f of tracked) {
  if (!SCANNABLE.test(f)) continue
  if (!/^(src|public)\//.test(f)) continue
  let text
  try { text = fs.readFileSync(path.join(ROOT, f), 'utf8') } catch { continue }
  for (const re of COPYRIGHT_MARKERS)
    if (re.test(text)) problems.push(`${f} 里出现专有版权标记 ${re}`)
}

// ── 输出 ──
const hist = {}
for (const r of all) hist[r.lic || '(判不出)'] = (hist[r.lic || '(判不出)'] || 0) + 1
console.log(`许可检查：${all.length} 个依赖（应用 ${main.rows.length}）`)
for (const [l, n] of Object.entries(hist).sort((a, b) => b[1] - a[1]).slice(0, 10))
  console.log(`   ${String(n).padStart(4)}  ${l}`)
console.log(`分档：宽松 ${byTier.PERMISSIVE.length} · 弱 copyleft ${byTier.WEAK.length} · 豁免 ${exempted.length} · 判不出 ${byTier.UNKNOWN.length} · 违规 ${byTier.FORBIDDEN.length}`)
console.log(`会进安装包的运行时依赖：${runtimeRoots.length} 个直接依赖，可达 ${main.reachable || 0} 个包`)
for (const n of notes) console.log(`· ${n}`)
if (problems.length) {
  console.log(`\n✗ ${problems.length} 条违反红线：`)
  for (const p of problems) console.log('  ! ' + p)
  console.log('\n处理方式：许可问题可换成许可干净的依赖，或在 scripts/license-check.cjs 的 EXCEPTIONS 里登记理由（要写清它不进运行时/安装包）；专有资源/版权文本必须移除。')
  process.exit(1)
}
console.log('\n✓ 许可红线通过（无专有资源、无强 copyleft/非商业许可进入分发物）')
