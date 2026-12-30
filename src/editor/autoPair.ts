/** 所见即所得括号/引号自动配对（纯逻辑，供 PM input 处理与单测共用） */
export interface AutoPairAction {
  /** 需要插入的文本；空串表示不插入、只移动光标 */
  insert: string
  /** 插入后光标相对原位置的前进量 */
  cursorOffset: number
}

const PAIRS: Record<string, string> = {
  '(': ')',
  '[': ']',
  '{': '}',
  '"': '"',
  "'": "'",
}
const CLOSERS = new Set([')', ']', '}', '"', "'"])

export function autoPairAction(text: string, nextChar: string): AutoPairAction | null {
  // 光标前已有自动插入的闭合符号：再输入同一闭合字符时跳过它，不重复插入
  if (CLOSERS.has(text) && nextChar === text) return { insert: '', cursorOffset: 1 }
  const close = PAIRS[text]
  if (close) return { insert: text + close, cursorOffset: 1 }
  return null
}
