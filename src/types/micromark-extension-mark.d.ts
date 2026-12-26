// micromark-extension-mark 没有类型声明（也没有 @types），本地补一份最小声明。
// 不 import micromark-util-types（不是直接依赖，且 hoist 的 v2 与包内 v1 形状不一致）：
// 我们只用 pandocMark() 把扩展对象推进 remark 的 data 数组，不需要它的内部形状。
declare module 'micromark-extension-mark' {
  export function pandocMark(): unknown
  // 真实包导出的是 html 处理器常量对象（不是函数），且目前代码只用 pandocMark
  export const pandocMarkHtml: unknown
}
