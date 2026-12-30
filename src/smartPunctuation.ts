/** 智能标点纯文本转换（导出 HTML 时补上“渲染时转换”模式；与编辑器输入时转换同规则） */
export interface SmartPunctuationOptions {
  quotes: boolean
  dashes: boolean
}

export interface SmartPunctuationState {
  lastChar: string
}

export function applySmartPunctuationToText(
  text: string,
  opts: SmartPunctuationOptions,
  state: SmartPunctuationState,
): string {
  let out = ''
  let i = 0
  while (i < text.length) {
    if (opts.dashes && text.startsWith('---', i)) {
      out += '—'
      state.lastChar = '—'
      i += 3
      continue
    }
    if (opts.dashes && text.startsWith('--', i)) {
      out += '–'
      state.lastChar = '–'
      i += 2
      continue
    }
    const ch = text[i]
    if (opts.quotes && (ch === '"' || ch === "'")) {
      const opening = state.lastChar === '' || /[\s([{"'“‘\-–—]/.test(state.lastChar)
      const converted =
        ch === '"' ? (opening ? '“' : '”') : opening ? '‘' : '’'
      out += converted
      state.lastChar = converted
      i += 1
      continue
    }
    out += ch
    state.lastChar = ch
    i += 1
  }
  return out
}
