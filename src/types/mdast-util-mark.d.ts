// mdast-util-mark 把 .ts 源文件当类型发布，和我们装的 mdast-util-to-markdown 版本对不上
// （skipLibCheck 管不了 .ts 源文件）。我们只把这两个值推进 remark 的 data 数组，
// 用不上它的精确类型，本地覆盖成 unknown。
declare module 'mdast-util-mark' {
  export const pandocMarkFromMarkdown: unknown
  export const pandocMarkToMarkdown: unknown
}
