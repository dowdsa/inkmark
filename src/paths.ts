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
  if (/^[\\/]{2}[^\\/]/.test(path)) {
    const body = path
      .replace(/\\/g, '/')
      .replace(/\/{2,}/g, '/')
      .replace(/^\/+/, '')
      .replace(/\/+$/, '')
    return body === '' ? '/' : `//${body}`
  }
  const s = path.replace(/\\/g, '/').replace(/\/{2,}/g, '/').replace(/\/+$/, '')
  return s === '' && /^[\\/]/.test(path) ? '/' : s
}

/** Windows 风格路径（盘符、反斜杠或 UNC）比较时不区分大小写 */
function windowsStyle(...paths: string[]): boolean {
  return paths.some((p) => /^[A-Za-z]:/.test(p) || p.includes('\\') || p.startsWith('//'))
}

/** 两条路径是不是同一个位置（跨分隔符风格；Windows 风格不区分大小写） */
export function samePath(a: string, b: string): boolean {
  const na = norm(a)
  const nb = norm(b)
  if (na === nb) {
    return true
  }
  return windowsStyle(a, b) && na.toLowerCase() === nb.toLowerCase()
}

/** child 就是 parent 本身、或在 parent 里面 —— 「目录不能拖进自己/后代」那条守卫 */
export function isSameOrInside(child: string, parent: string): boolean {
  const p = norm(parent)
  if (!p) {
    return false
  }
  const c = norm(child)
  const win = windowsStyle(child, parent)
  const pp = win ? p.toLowerCase() : p
  const cc = win ? c.toLowerCase() : c
  // 根目录的 norm 是 '/'，再拼一个 '/' 会变成 '//'，永远匹配不上
  return cc === pp || cc.startsWith(pp === '/' ? '/' : `${pp}/`)
}

/** 把 path 里位于 oldPrefix 下的部分替换成 newPrefix（文件夹重命名/移动时同步已打开文件） */
export function replacePathPrefix(path: string, oldPrefix: string, newPrefix: string): string {
  if (samePath(path, oldPrefix)) {
    return newPrefix
  }
  if (!isSameOrInside(path, oldPrefix)) {
    return path
  }
  const rel = relativePath(oldPrefix, path)
  if (rel === null) {
    return path
  }
  if (!rel) {
    return newPrefix
  }
  const nativeRel = sep(newPrefix) === '\\' ? rel.split('/').join('\\') : rel
  return joinPath(newPrefix, nativeRel)
}

/** 用 dir 自己的分隔符接一段名字（保持原生风格，比较和展示才不会分叉） */
export function joinPath(dir: string, name: string): string {
  if (!dir) {
    return name
  }
  const s = sep(dir)
  return dir.endsWith('/') || dir.endsWith('\\') ? dir + name : dir + s + name
}

export function basename(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path
}

/** 父目录，**保持输入路径自己的分隔符风格**（返回 `/` 风格会让 Windows 上的比较全部失配） */
export function dirname(path: string): string {
  const s = sep(path)
  // 盘符根（C:\）的父目录还是它自己；先拦住，否则被 pop 成空串
  const driveRoot = /^[A-Za-z]:[\\/]$/.exec(path)
  if (driveRoot) {
    return path.slice(0, 2) + s
  }
  // UNC 共享根（\\server\share 或 //server/share）同样返回根本身
  if (/^[\\/]{2}[^\\/]+[\\/][^\\/]+[\\/]?$/.test(path)) {
    const rootParts = path.slice(2).split(/[\\/]/).filter(Boolean)
    if (rootParts.length === 2) {
      return (path.startsWith('//') ? '//' : '\\\\') + rootParts.join(s)
    }
  }
  const parts = path.split(/[\\/]/).filter(Boolean)
  parts.pop()
  // UNC 网络路径：\\server\share\a.md → \\server\share（不能压成单反斜杠，否则 Windows 当成当前盘根路径）
  let unc: string | null = null
  if (path.startsWith('\\\\')) {
    unc = '\\\\'
  } else if (path.startsWith('//')) {
    unc = '//'
  }
  if (unc) {
    return unc + parts.join(s)
  }
  // 绝对路径要保留根：Unix 的开头 / 不能被 filter(Boolean) 吃掉，Windows 盘符同理
  const absolute = /^[\\/]/.test(path)
  if (/^[A-Za-z]:$/.test(parts[0] ?? '')) {
    return parts.length === 1 ? parts[0] + s : parts.join(s) // C:\a.md → C:\
  }
  return (absolute ? s : '') + parts.join(s)
}

/** from 目录到 to 的相对路径（POSIX 风格 / 分隔）；Windows 跨盘 / 跨 UNC 共享返回 null（没法相对）。
    Windows 路径按大小写不敏感比较（\\.\\server\\share 和 \\server\\share 的段都按小写比），
    Linux 路径保持大小写敏感。 */
export function relativePath(fromDir: string, to: string): string | null {
  const normDir = (p: string) => p.replace(/\\/g, '/').replace(/\/{2,}/g, '/')
  const aRaw = normDir(fromDir).split('/').filter(Boolean)
  const bRaw = normDir(to).split('/').filter(Boolean)
  const rootOf = (p: string, parts: string[]): { kind: string; key: string; rest: string[] } => {
    const drive = /^[A-Za-z]:$/.test(parts[0] ?? '') ? parts[0].toLowerCase() : ''
    if (drive) {
      return { kind: 'drive', key: drive, rest: parts.slice(1) }
    }
    if (/^(?:\\\/|\\\\|\/\/)/.test(p)) {
      // UNC: \\server\share 是根；POSIX // 合并后按普通绝对路径处理（没有 server/share 语义）
      const unc = /^\\\\([^\\/]+)\\([^\\/]+)/.exec(p) ?? /^\/\/([^/]+)\/([^/]+)/.exec(p)
      if (unc) {
        const rest = parts.slice(2)
        return { kind: 'unc', key: `//${unc[1].toLowerCase()}/${unc[2].toLowerCase()}`, rest }
      }
    }
    return { kind: p.startsWith('/') ? 'posix' : 'rel', key: '', rest: parts }
  }
  const windows = windowsStyle(fromDir, to)
  const ra = rootOf(fromDir, aRaw)
  const rb = rootOf(to, bRaw)
  if (ra.kind !== rb.kind || ra.key !== rb.key) {
    return null
  }
  const a = windows ? ra.rest.map((x) => x.toLowerCase()) : ra.rest
  const b = windows ? rb.rest.map((x) => x.toLowerCase()) : rb.rest
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) {
    i++
  }
  return [...Array(a.length - i).fill('..'), ...rb.rest.slice(i)].join('/')
}

/** 把 Markdown 图片的 src 变成要加载的本地路径：远程/data/协议 URL 原样返回（null），
    绝对路径原样返回，相对路径按文档目录拼好。 */
export function resolveImagePath(src: string, docDir: string | null): string | null {
  if (!src) {
    return null
  }
  // 偏好设置 → 图像 → 「转义图片路径中的空格」会把空格写成 %20（URL 转义）；解析本地文件时解回来
  let local = src
  try {
    if (/%[0-9a-fA-F]{2}/.test(src)) local = decodeURIComponent(src)
  } catch {
    /* 非法转义序列就按原文处理 */
  }
  if (/^[A-Za-z]:[\\/]/.test(local) || local.startsWith('/') || local.startsWith('\\\\') || local.startsWith('//')) {
    return local
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(local)) {
    return null // http:, https:, data:, blob:, asset:, file: …
  }
  if (!docDir) {
    return null
  }
  return joinPath(docDir, local.replace(/^\.\//, ''))
}
