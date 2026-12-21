/** 保存/导出待落盘图片后，按 save_image 返回的实际相对路径改写 Markdown 图片引用 */
export function remapPendingImagePaths(
  markdown: string,
  remap: ReadonlyMap<string, string>,
): string {
  let out = markdown
  for (const [name, rel] of remap) {
    const oldRef = `assets/${name}`
    if (rel && rel !== oldRef) {
      out = out.split(oldRef).join(rel)
    }
  }
  return out
}
