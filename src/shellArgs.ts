/**
 * 解析偏好设置 → 导出里的 Pandoc 额外参数：按空白拆词，支持单/双引号
 * （可出现在词中间，如 `title="My Doc"`）。
 *
 * 反斜杠只在真正表示转义的场合生效：引号内的 `\"` / `\\`、引号外的 `\"` / `\'` / `\\` / 空白，
 * 其余一律原样保留 —— 否则 Windows 路径 `C:\docs\tpl.docx` 会被吃成 `C:docstpl.docx`。
 */
export function parseShellArgs(input: string): string[] {
  const out: string[] = []
  let cur = ''
  let quote: '"' | "'" | null = null
  let hasToken = false
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]
    if (quote === "'") {
      if (ch === "'") quote = null
      else cur += ch
      continue
    }
    if (quote === '"') {
      if (ch === '\\' && i + 1 < input.length) {
        const next = input[i + 1]
        if (next === '"' || next === '\\') {
          cur += next
          i++
        } else {
          cur += ch
        }
        continue
      }
      if (ch === '"') {
        quote = null
      } else {
        cur += ch
      }
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      hasToken = true
      continue
    }
    if (ch === '\\' && i + 1 < input.length) {
      const next = input[i + 1]
      if (next === '"' || next === "'" || next === '\\' || /\s/.test(next)) {
        cur += next
        i++
      } else {
        cur += ch
      }
      hasToken = true
      continue
    }
    if (/\s/.test(ch)) {
      if (hasToken || cur.length) {
        out.push(cur)
        cur = ''
        hasToken = false
      }
      continue
    }
    cur += ch
    hasToken = true
  }
  if (hasToken || cur.length) out.push(cur)
  return out
}
