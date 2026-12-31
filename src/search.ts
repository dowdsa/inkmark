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
  /** 正则模式下的原始匹配文本（供替换串 `$&` 展开；非正则模式不带） */
  raw?: string
  /** 正则模式下的捕获组（下标 0 对应 `$1`；供替换串 `$1` 展开） */
  groups?: (string | undefined)[]
}

export const EMPTY_SEARCH: SearchOpts = Object.freeze({
  query: '',
  caseSensitive: false,
  wholeWord: false,
  regex: false,
})

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** 匹配 source[index] 处的量词，返回结束位置与最大重复次数（无上限为 Infinity） */
function quantifierAt(source: string, index: number): { end: number; max: number } | null {
  const ch = source[index]
  if (ch === '*' || ch === '+' || ch === '?') {
    return { end: index + 1, max: Number.POSITIVE_INFINITY }
  }
  if (ch !== '{') return null
  const match = /^\{(\d+)(?:,(\d*))?\}/.exec(source.slice(index))
  if (!match) return null
  let max = Number(match[1])
  if (match[2] === '') {
    max = Number.POSITIVE_INFINITY
  } else if (match[2] !== undefined) {
    max = Number(match[2])
  }
  return { end: index + match[0].length, max }
}

/**
 * 查找框的正则直接跑在主线程上；拒绝典型回溯爆炸模式（嵌套量词、回溯引用、超长/超大重复上限），
 * 避免用户输入 `(a+)+$` / `(.*a){20}` 之类把界面卡死。
 */
function isUnsafeRegexSource(source: string): boolean {
  if (source.length > 500) return true
  if (/\\[1-9]/.test(source)) return true
  // 量化的分组里出现重叠分支（如 (a|aa)+、(a|a)+）同样会回溯爆炸；正常 (foo|bar)+ 不拦
  for (const match of source.matchAll(/\((?:\?:)?([^()]*)\)\s*(?:[+*]|\{\d+,\})/g)) {
    const body = match[1]
    if (!body.includes('|')) continue
    const alts = body.split('|')
    for (let a = 0; a < alts.length; a++) {
      if (!alts[a]) return true
      for (let b = 0; b < alts.length; b++) {
        if (a !== b && alts[b].startsWith(alts[a])) return true
      }
    }
  }
  const stack: { danger: boolean }[] = [{ danger: false }]
  let i = 0
  while (i < source.length) {
    const ch = source[i]
    if (ch === '\\') {
      i += 2
      continue
    }
    if (ch === '[') {
      i += 1
      if (source[i] === '^') i += 1
      if (source[i] === ']') i += 1
      while (i < source.length && source[i] !== ']') {
        if (source[i] === '\\') i += 1
        i += 1
      }
      i += 1
      continue
    }
    if (ch === '(') {
      stack.push({ danger: false })
      i += 1
      if (source[i] === '?') {
        if (source[i + 1] === '<' && source[i + 2] !== '=' && source[i + 2] !== '!') {
          const end = source.indexOf('>', i + 2)
          i = end >= 0 ? end + 1 : i + 2
        } else {
          i += source[i + 1] === '<' ? 3 : 2
        }
      }
      continue
    }
    if (ch === ')') {
      if (stack.length <= 1) {
        i += 1
        continue
      }
      const frame = stack.pop() ?? { danger: false }
      i += 1
      const q = quantifierAt(source, i)
      if (q) {
        if (frame.danger || (Number.isFinite(q.max) && q.max > 1000)) return true
        i = q.end
      }
      const parent = stack[stack.length - 1]
      if (parent && (frame.danger || q !== null)) parent.danger = true
      continue
    }
    if (ch === '|') {
      i += 1
      continue
    }
    const q = quantifierAt(source, i)
    if (q) {
      if (Number.isFinite(q.max) && q.max > 1000) return true
      stack[stack.length - 1].danger = true
      i = q.end
      continue
    }
    i += 1
  }
  return false
}

export function searchRegex(o: SearchOpts): RegExp | null {
  if (!o.query) return null
  if (o.regex && isUnsafeRegexSource(o.query)) return null
  try {
    // 标志与 CodeMirror 的 RegExpQuery 对齐（gmu + i）：`\p{...}` 等 Unicode 正则两种模式语义一致。
    // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp -- 查找框的正则开关就是让用户输入本地正则
    return new RegExp(o.regex ? o.query : escapeRegExp(o.query), o.caseSensitive ? 'gmu' : 'gimu')
  } catch {
    // 正则只写了一半（用户正在输入）时会抛，别让它把界面炸了
    return null
  }
}

// 与 CodeMirror 的 charCategorizer 一致：Unicode 字母/数字/下划线都算词字符（中文也按词字符处理）
const WORD_CHAR_RE = /[\p{Alphabetic}\p{Number}_]/u

function isWordChar(c: string | undefined): boolean {
  return c !== undefined && c.length > 0 && WORD_CHAR_RE.test(c)
}

export function findMatchesInText(text: string, o: SearchOpts): TextMatch[] {
  const re = searchRegex(o)
  if (!re) return []
  const out: TextMatch[] = []
  let m = re.exec(text)
  while (m !== null) {
    if (m[0].length === 0) {
      re.lastIndex += 1 // 空匹配会让 exec 原地打转
    } else if (!o.wholeWord || (!isWordChar(text[m.index - 1]) && !isWordChar(text[m.index + m[0].length]))) {
      const match: TextMatch = { start: m.index, end: m.index + m[0].length }
      if (o.regex) {
        match.raw = m[0]
        match.groups = m.slice(1)
      }
      out.push(match)
    }
    m = re.exec(text)
  }
  return out
}

/**
 * 展开替换串：正则模式支持 CodeMirror 同样的 `$$` / `$&` / `$1`…（`$n` 优先取最长有效组号，
 * 例如只有 2 组时 `$12` 展开为第 1 组 + "2"）；非正则模式原样返回（与 CodeMirror 的 StringQuery 一致）。
 */
export function expandReplacement(
  replacement: string,
  match: Pick<TextMatch, 'raw' | 'groups'>,
  regexp: boolean,
): string {
  if (!regexp) return replacement
  const raw = match.raw ?? ''
  const groups = match.groups ?? []
  return replacement.replace(/\$([$&]|\d+)/g, (token: string, group: string) => {
    if (group === '&') return raw
    if (group === '$') return '$'
    for (let len = group.length; len > 0; len--) {
      const n = Number(group.slice(0, len))
      if (n > 0 && n <= groups.length) {
        return (groups[n - 1] ?? '') + group.slice(len)
      }
    }
    return token
  })
}
