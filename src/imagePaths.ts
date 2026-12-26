/** 保存/导出待落盘图片后，按 save_image 返回的实际相对路径改写 Markdown 图片引用 */

/** 从 Markdown 图片引用中取出 pendingImages 里的文件名（兼容 ./ 前缀与 URL 转义） */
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

function rewriteImageRef(raw: string, targets: ReadonlyMap<string, string>): string | null {
  const name = pendingImageName(raw)
  if (name === null) return null
  const rel = targets.get(name)
  if (!rel) return null
  const prefix = raw.startsWith('./') ? './' : ''
  const bare = raw.startsWith('./') ? raw.slice(2) : raw
  // 引用本身带 URL 转义（%xx）时，写回的新路径也按段转义
  const encoded = bare !== `assets/${name}`
  const next = encoded
    ? rel
        .split('/')
        .map((seg) => encodeURIComponent(seg))
        .join('/')
    : rel
  return prefix + next
}

// 只改 Markdown 链接/图片的目标地址，避免误伤正文、代码块、URL 或更长文件名
const INLINE_DEST = /(!?\[(?:[^\]\\]|\\.)*\]\(\s*)(?:<([^>\n]*)>|([^\s)>]+))/g
const REF_DEST = /(^[ \t]{0,3}\[[^\]\n]+\]:[ \t]*)(?:<([^>\n]*)>|((?:\.\/)?assets\/[^\s>]+))/gm

export function remapPendingImagePaths(
  markdown: string,
  remap: ReadonlyMap<string, string>,
): string {
  const targets = new Map<string, string>()
  for (const [name, rel] of remap) {
    const currentRef = `assets/${name}`
    if (!rel || rel === currentRef) continue
    targets.set(name, rel)
  }
  if (targets.size === 0) return markdown
  const replaceDest = (
    whole: string,
    head: string,
    angle: string | undefined,
    bare: string | undefined,
  ): string => {
    const raw = angle ?? bare ?? ''
    if (!raw) return whole
    const next = rewriteImageRef(raw, targets)
    if (next === null) return whole
    return angle !== undefined ? `${head}<${next}>` : `${head}${next}`
  }
  const withInline = markdown.replace(INLINE_DEST, replaceDest)
  return withInline.replace(REF_DEST, replaceDest)
}
