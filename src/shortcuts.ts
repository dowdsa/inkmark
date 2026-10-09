/**
 * 编辑器快捷键表。
 *
 * 原生菜单里写了加速键（如「粗体 Ctrl+B」），Tauri 在 Windows 上会走
 * TranslateAcceleratorW 把按键截走再派发菜单事件 —— 但那是 Windows 专属行为，
 * Linux/GTK 下不保证，而且菜单事件可能因为各种原因没到。所以这里保留一张前端表做兜底：
 * 同一个动作两条路径都能到，**且不会重复触发**（被系统截走时 webview 收不到 keydown）。
 *
 * command id 和 src-tauri/src/menu.rs 的 mod id 保持一致。
 */
export const EDITOR_KEYS: Record<string, string> = {
  'mod+b': 'strong',
  'mod+i': 'emphasis',
  'alt+shift+5': 'strikethrough',
  'mod+`': 'inline-code',
  'mod+1': 'heading-1',
  'mod+2': 'heading-2',
  'mod+3': 'heading-3',
  'mod+4': 'heading-4',
  'mod+5': 'heading-5',
  'mod+6': 'heading-6',
  'mod+0': 'paragraph',
  'mod+shift+q': 'blockquote',
  'mod+shift+k': 'code-block',
  'mod+shift+]': 'bullet-list',
  'mod+shift+[': 'ordered-list',
  'mod+t': 'table',
  'mod+\\': 'clear-format',
}

/** 数字/符号键在 Shift、Alt 下 e.key 会变（Shift+5 → '%'），一律用 e.code 取真实按键 */
const CODE_KEYS: Record<string, string> = {
  Backquote: '`',
  Backslash: '\\',
  BracketLeft: '[',
  BracketRight: ']',
  Digit0: '0',
  Digit1: '1',
  Digit2: '2',
  Digit3: '3',
  Digit4: '4',
  Digit5: '5',
  Digit6: '6',
}

export function eventKey(e: KeyboardEvent): string {
  const parts: string[] = []
  if (e.ctrlKey || e.metaKey) parts.push('mod')
  if (e.altKey) parts.push('alt')
  if (e.shiftKey) parts.push('shift')
  parts.push(CODE_KEYS[e.code] ?? e.key.toLowerCase())
  return parts.join('+')
}
