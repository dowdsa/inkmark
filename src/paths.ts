// Windows 用 \ 分隔、Unix 用 /。关键事实：Rust 侧（read_dir_tree 的 to_string_lossy）返回的是
// **原生分隔符**，所以任何「拿一条路径去比/拼另一条」的地方都必须先归一 ——
// 以前 dirname() 把结果统一成 / 风格，Windows 上就变成「dirname(树里的路径) 永远 !== 目录本身」，
// 侧栏文件树顶层直接空掉（2026-10-12 修，回归锁在 test/path-separators.test.ts）。
// 规则：**比较一律走 samePath / isSameOrInside，拼一段名字一律走 joinPath**，别手写 `+ '/'`。

/** 这条路径自己在用哪种分隔符（混合时按 / 算，那是 POSIX 的写法） */
export function sep(path: string): '/' | '\\' {
  return path.includes('\\') && !path.includes('/') ? '\\' : '/'
}

/** 比较用的归一化：统一成 / 、压掉重复斜杠与结尾斜杠（根目录本身要留成 /，别抹成空串）。
    只用于比较，别拿去写盘或展示 */
function norm(path: string): string {
  const s = path.replace(/\\/g, '/').replace(/\/{2,}/g, '/').replace(/\/+$/, '')
  return s === '' && /^[\\/]/.test(path) ? '/' : s
}

/** 两条路径是不是同一个位置（跨分隔符风格） */
export function samePath(a: string, b: string): boolean {
  return norm(a) === norm(b)
}

/** child 就是 parent 本身、或在 parent 里面 —— 「目录不能拖进自己/后代」那条守卫 */
export function isSameOrInside(child: string, parent: string): boolean {
  const p = norm(parent)
  if (!p) return false
  const c = norm(child)
  // 根目录的 norm 是 '/'，再拼一个 '/' 会变成 '//'，永远匹配不上
  return c === p || c.startsWith(p === '/' ? '/' : p + '/')
}

/** 用 dir 自己的分隔符接一段名字（保持原生风格，比较和展示才不会分叉） */
export function joinPath(dir: string, name: string): string {
  if (!dir) return name
  const s = sep(dir)
  return dir.endsWith('/') || dir.endsWith('\\') ? dir + name : dir + s + name
}

export function basename(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path
}

/** 父目录，**保持输入路径自己的分隔符风格**（返回 `/` 风格会让 Windows 上的比较全部失配） */
export function dirname(path: string): string {
  const s = sep(path)
  const parts = path.split(/[\\/]/).filter(Boolean)
  parts.pop()
  // 绝对路径要保留根：Unix 的开头 / 不能被 filter(Boolean) 吃掉，Windows 盘符同理
  const absolute = /^[\\/]/.test(path)
  if (/^[A-Za-z]:$/.test(parts[0] ?? '')) return parts.length === 1 ? parts[0] + s : parts.join(s) // C:\a.md → C:\
  return (absolute ? s : '') + parts.join(s)
}

/** from 目录到 to 的相对路径（POSIX 风格 / 分隔）；Windows 跨盘返回 null（没法相对）。
    比较区分大小写：Linux 上大小写不同就是不同文件，Windows 上带着原始大小写也能解析。 */
export function relativePath(fromDir: string, to: string): string | null {
  const a = fromDir.replace(/\\/g, '/').split('/').filter(Boolean)
  const b = to.replace(/\\/g, '/').split('/').filter(Boolean)
  const driveA = /^[A-Za-z]:$/.test(a[0] ?? '') ? a[0].toLowerCase() : ''
  const driveB = /^[A-Za-z]:$/.test(b[0] ?? '') ? b[0].toLowerCase() : ''
  if (driveA !== driveB) return null
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  return [...Array(a.length - i).fill('..'), ...b.slice(i)].join('/')
}
