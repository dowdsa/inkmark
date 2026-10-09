/**
 * 查找/替换的公共部分。
 * 匹配在**纯文本**上做（编辑器把文档摊平成文本块再调这里），
 * 这样 WYSIWYG（ProseMirror）和源码模式（CodeMirror）能用同一套规则。
 */

export interface SearchOpts {
  query: string
  caseSensitive: boolean
  /** 全字：两侧不能是词字符。中文没有词边界概念，这里按 [A-Za-z0-9_] 判定 */
  wholeWord: boolean
  regex: boolean
}

export interface TextMatch {
  start: number
  end: number
}

export const EMPTY_SEARCH: SearchOpts = {
  query: '',
  caseSensitive: false,
  wholeWord: false,
  regex: false,
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function searchRegex(o: SearchOpts): RegExp | null {
  if (!o.query) return null
  try {
    return new RegExp(o.regex ? o.query : escapeRegExp(o.query), o.caseSensitive ? 'g' : 'gi')
  } catch {
    // 正则只写了一半（用户正在输入）时会抛，别让它把界面炸了
    return null
  }
}

function isWordChar(c: string | undefined): boolean {
  return !!c && /[A-Za-z0-9_]/.test(c)
}

export function findMatchesInText(text: string, o: SearchOpts): TextMatch[] {
  const re = searchRegex(o)
  if (!re) return []
  const out: TextMatch[] = []
  let m: RegExpExecArray | null
  while ((m = re.exec(text)) !== null) {
    if (m[0].length === 0) {
      re.lastIndex += 1 // 空匹配会让 exec 原地打转
      continue
    }
    if (!o.wholeWord || (!isWordChar(text[m.index - 1]) && !isWordChar(text[m.index + m[0].length]))) {
      out.push({ start: m.index, end: m.index + m[0].length })
    }
  }
  return out
}

/** 第几个匹配（从 0 起）落在哪一行（1-based）——侧栏全局搜索点结果时用 */
export function matchLine(text: string, index: number): number {
  return text.slice(0, index).split('\n').length
}
