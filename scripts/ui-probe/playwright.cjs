// 共用 playwright 解析：项目依赖 → 显式环境变量 → 本机 npx 缓存（纯 Node API，跨平台）
const fs = require('fs')
const os = require('os')
const path = require('path')

function loadPlaywright() {
  const candidates = ['playwright']
  if (process.env.INKMARK_PLAYWRIGHT_PATH) {
    candidates.unshift(process.env.INKMARK_PLAYWRIGHT_PATH)
  }
  const npxDir = path.join(os.homedir(), '.npm', '_npx')
  try {
    for (const name of fs.readdirSync(npxDir)) {
      candidates.push(path.join(npxDir, name, 'node_modules', 'playwright'))
    }
  } catch (e) {
    if (e.code !== 'ENOENT') console.warn(`扫描 npx 缓存失败，忽略: ${e.message}`)
  }
  const failures = []
  for (const c of candidates) {
    try {
      return require(c)
    } catch (e) {
      failures.push(`${c}: ${e.message}`)
    }
  }
  throw new Error(
    '没找到 playwright。装一个：npm i -D playwright（浏览器已经在 ~/.cache/ms-playwright）\n' +
      failures.join('\n'),
  )
}

module.exports = { loadPlaywright }
