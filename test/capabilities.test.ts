import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const read = (path: string) => readFileSync(join(root, path), 'utf8')

test('caps 权限包含 opener:allow-open-path，状态栏目录才能调用 openPath', () => {
  const caps = JSON.parse(read('src-tauri/capabilities/default.json'))
  const permissions: string[] = caps.permissions
  assert.ok(caps.windows.includes('main'))
  assert.ok(permissions.includes('opener:default'))
  // opener:default 只含 open-url / reveal-item-in-dir，不含 open_path
  assert.ok(permissions.includes('opener:allow-open-path'))
})
