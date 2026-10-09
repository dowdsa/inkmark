// micromark-extension-mark 没有类型声明（也没有 @types），本地补一份最小声明。
// 我们只用 pandocMark() 造 micromark 扩展对象，具体形状不需要知道（推进 remark 的 data 数组而已）。
declare module 'micromark-extension-mark' {
  import type { Extension } from 'micromark-util-types'
  export function pandocMark(): Extension
  export function pandocMarkHtml(options?: unknown): unknown
}
