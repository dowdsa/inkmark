import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const read = (path: string) => readFileSync(join(root, path), 'utf8')

test('caps 权限允许 opener open_path 并放开路径 scope，状态栏目录才能打开', () => {
  const caps = JSON.parse(read('src-tauri/capabilities/default.json'))
  const config = JSON.parse(read('src-tauri/tauri.conf.json'))
  const permissions: unknown[] = caps.permissions
  assert.ok(caps.windows.includes('main'))
  assert.ok(permissions.includes('opener:default'))
  // opener:default 只含 open-url / reveal-item-in-dir；allow-open-path 还必须带路径 scope
  const allow = permissions.find(
    (p): p is { identifier: string; allow: { path: string }[] } =>
      typeof p === 'object' && p !== null && 'identifier' in p &&
      p.identifier === 'opener:allow-open-path',
  )
  assert.ok(allow)
  assert.ok(allow.allow.some((entry) => entry.path === '**'))
  // Unix 默认不匹配以 . 开头的路径段，目录里可能有隐藏目录/文件，统一放开
  assert.equal(config.plugins.opener.requireLiteralLeadingDot, false)
})
