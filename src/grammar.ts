/**
 * 语法提示规则（所见即所得与源码模式共用同一套，避免两处漂移）。
 * 只做提示（装饰下划线 + title 说明），不修改文档；规则保守，不误报常见写法。
 * ① 英文重复词：`the the`；
 * ② 中文标点连用：`， ` 后紧跟标点；
 * ③ 中文标点前多余空格：`中文 ，`。
 */
export interface GrammarHint {
  start: number
  end: number
  reason: string
}

export const GRAMMAR_RULES: ReadonlyArray<{ re: RegExp; reason: string }> = [
  { re: /\b([A-Za-z]{2,})\s+\1\b/g, reason: '重复词' },
  { re: /([，。；：！？、])\s+([，。；：！？、])/g, reason: '标点连用' },
  { re: /[\u4e00-\u9fff]\s+([，。；：！？、）】》])/g, reason: '标点前多余空格' },
]

/** 在一段纯文本里找语法提示区间（相对偏移）；WYSIWYG 与源码模式共用 */
export function findGrammarHints(text: string): GrammarHint[] {
  const out: GrammarHint[] = []
  for (const { re, reason } of GRAMMAR_RULES) {
    re.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = re.exec(text))) {
      if (!m[0].length) {
        re.lastIndex += 1
        continue
      }
      out.push({ start: m.index, end: m.index + m[0].length, reason })
    }
  }
  return out
}
