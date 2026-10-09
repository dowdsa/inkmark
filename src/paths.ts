// Windows 用 \ 分隔、Unix 用 /，统一处理
export function basename(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path
}

export function dirname(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean)
  parts.pop()
  // 绝对路径要保留根：Unix 的开头 / 不能被 filter(Boolean) 吃掉，Windows 盘符同理
  const absolute = /^[\\/]/.test(path)
  return (absolute ? '/' : '') + parts.join('/')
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
