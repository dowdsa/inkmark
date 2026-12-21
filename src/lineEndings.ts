/** 文档行尾序列：内部编辑器始终用 LF，写盘时按当前选择转换 */
export type LineEnding = 'lf' | 'crlf'

export function detectLineEnding(text: string): LineEnding {
  return text.includes('\r\n') ? 'crlf' : 'lf'
}

export function normalizeLineEndings(text: string): string {
  return text.replace(/\r\n?/g, '\n')
}

export function applyLineEnding(text: string, ending: LineEnding): string {
  return ending === 'crlf' ? text.replace(/\n/g, '\r\n') : text
}
