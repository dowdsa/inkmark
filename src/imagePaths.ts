/** 保存/导出待落盘图片后，按 save_image 返回的实际相对路径改写 Markdown 图片引用 */

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** 从 Markdown 图片引用中取出 pendingImages 里的文件名（兼容 ./ 前缀与 %20 等 URL 转义） */
export function pendingImageName(src: string): string | null {
  let value = src.trim()
  if (value.startsWith('./')) value = value.slice(2)
  try {
    value = decodeURIComponent(value)
  } catch {
    // 非法转义序列按原文匹配
  }
  const match = /^assets\/([^/]+)$/.exec(value)
  return match ? match[1] : null
}

export function remapPendingImagePaths(
  markdown: string,
  remap: ReadonlyMap<string, string>,
): string {
  const replacements = new Map<string, string>()
  for (const [name, rel] of remap) {
    const rawRef = `assets/${name}`
    if (!rel || rel === rawRef) continue
    replacements.set(rawRef, rel)
    // 偏好设置 → 图像 → 空格转义可能把引用写成 %20：重写后仍保持 %20，避免写出带裸空格的链接
    const escapedRef = `assets/${name.replace(/ /g, '%20')}`
    replacements.set(escapedRef, rel.replace(/ /g, '%20'))
  }
  if (replacements.size === 0) return markdown
  const pattern = [...replacements.keys()]
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp)
    .join('|')
  return markdown.replace(new RegExp(pattern, 'g'), (ref) => replacements.get(ref) ?? ref)
}
