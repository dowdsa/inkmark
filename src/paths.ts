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
