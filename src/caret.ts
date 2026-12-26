/**
 * 源码模式 ↔ 所见即所得 的光标近似映射。
 *
 * 两边共用同一份 markdown 文本，但渲染成 ProseMirror 文档后标记已经丢了
 * （`**粗体**` 只剩“粗体”），拿不到精确的位置对应关系，所以用「文本片段互相查找」定位。
 * shortcut: 片段匹配，重复内容或大量富文本会退化到附近位置；精确映射要 serializer 级位置表，
 * 等 M3 的性能/IME 那轮再评估。
 */

/** 在 haystack 里找 key 的最长可匹配后缀，返回该后缀结束处的偏移 */
export function findOffset(haystack: string, key: string): number | null {
  // 从长到短逐字试：富文本场景（`**粗体**` 在文档里只剩“粗体”）只有短片段能匹配上，
  // 下限 2 是为了避开单字误匹配
  for (let n = Math.min(key.length, 40); n >= 2; n--) {
    const frag = key.slice(key.length - n)
    const i = haystack.indexOf(frag)
    if (i >= 0) return i + frag.length
  }
  return null
}

/** 取 offset 之前最后一个词（含中日韩），用于反向定位 */
export function wordAt(text: string, offset: number): string | null {
  const end = Math.min(Math.max(0, offset), text.length)
  const head = text.slice(Math.max(0, end - 24), end)
  // 允许词后跟空白：光标在行末（文档尾部有个 \n）时也要能取到词
  return /([\p{L}\p{N}]+)\s*$/u.exec(head)?.[1] ?? null
}
