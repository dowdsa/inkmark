import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const read = (path: string) => readFileSync(join(root, path), 'utf8')

test('NSIS 安装包升级时跳过卸载页面直接覆盖安装', () => {
  const config = JSON.parse(read('src-tauri/tauri.conf.json'))
  assert.equal(config.bundle.windows.nsis.template, 'nsis/installer.nsi')

  const template = read('src-tauri/nsis/installer.nsi')
  const start = template.indexOf('Function PageReinstall\n')
  const end = template.indexOf('Function PageReinstallUpdateSelection', start)
  assert.notEqual(start, -1)
  assert.notEqual(end, -1)
  const page = template.slice(start, end)

  // 仅升级（$R0 = 1）且不是从 WiX 迁移时跳过页面；同版本仍保留维护页
  assert.match(page, /\$\{If\} \$R0 = 1\s*\n\s*\$\{AndIf\} \$WixMode <> 1\s*\n\s*Abort/)
  assert.match(page, /\$\{If\} \$R0 = 0/)
})
