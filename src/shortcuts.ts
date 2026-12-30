/**
 * 编辑器快捷键表。
 *
 * 原生菜单里写了加速键（如「粗体 Ctrl+B」），Tauri 在 Windows 上会走
 * TranslateAcceleratorW 把按键截走再派发菜单事件 —— 但那是 Windows 专属行为，
 * Linux/GTK 下不保证，而且菜单事件可能因为各种原因没到。所以这里保留一张前端表做兜底：
 * 同一个动作两条路径都能到，**且不会重复触发**（被系统截走时 webview 收不到 keydown）。
 *
 * command id 和 src-tauri/src/menu.rs 的 mod id、src/menus.ts 的菜单项 id 保持一致。
 *
 * EDITOR_SHORTCUTS 同时是菜单里显示的加速键文案的唯一来源（menus.ts 通过 editorAccel 读取），
 * 改按键/加速键时只改这一张表，再和 menu.rs 的原生加速键核对。
 */
const EDITOR_SHORTCUTS: readonly (readonly [key: string, id: string, accel: string])[] = [
  ['mod+b', 'strong', 'Ctrl+B'],
  ['mod+i', 'emphasis', 'Ctrl+I'],
  ['alt+shift+5', 'strikethrough', 'Alt+Shift+5'],
  ['mod+`', 'inline-code', 'Ctrl+`'],
  ['mod+1', 'heading-1', 'Ctrl+1'],
  ['mod+2', 'heading-2', 'Ctrl+2'],
  ['mod+3', 'heading-3', 'Ctrl+3'],
  ['mod+4', 'heading-4', 'Ctrl+4'],
  ['mod+5', 'heading-5', 'Ctrl+5'],
  ['mod+6', 'heading-6', 'Ctrl+6'],
  ['mod+0', 'paragraph', 'Ctrl+0'],
  ['mod+shift+q', 'blockquote', 'Ctrl+Shift+Q'],
  ['mod+shift+k', 'code-block', 'Ctrl+Shift+K'],
  ['mod+shift+]', 'bullet-list', 'Ctrl+Shift+]'],
  ['mod+shift+[', 'ordered-list', 'Ctrl+Shift+['],
  ['mod+t', 'table', 'Ctrl+T'],
  ['mod+k', 'link', 'Ctrl+K'],
  ['mod+shift+i', 'image', 'Ctrl+Shift+I'],
  ['mod+\\', 'clear-format', 'Ctrl+\\'],
  ['mod+u', 'underline', 'Ctrl+U'],
  ['mod+=', 'heading-up', 'Ctrl+='],
  ['mod+-', 'heading-down', 'Ctrl+-'],
  ['mod+shift+x', 'task-list', 'Ctrl+Shift+X'],
  ['f3', 'find-next', 'F3'],
  ['shift+f3', 'find-prev', 'Shift+F3'],
  ['f8', 'focus-mode', 'F8'],
  ['f9', 'typewriter-mode', 'F9'],
]

export const EDITOR_KEYS: Record<string, string> = {}
const ACCEL_BY_ID: Record<string, string> = {}
for (const [key, id, accel] of EDITOR_SHORTCUTS) {
  EDITOR_KEYS[key] = id
  ACCEL_BY_ID[id] = accel
}

/** 菜单里显示的加速键文案（与 EDITOR_KEYS 同源） */
export function editorAccel(id: string): string | undefined {
  return ACCEL_BY_ID[id]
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
  Equal: '=',
  Minus: '-',
}

export function eventKey(e: KeyboardEvent): string {
  const parts: string[] = []
  // macOS 上菜单加速键的 CmdOrCtrl 只对应 Cmd；Ctrl 是文本编辑的 emacs 绑定，不能当 mod
  const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent)
  if (mac ? e.metaKey : e.ctrlKey) parts.push('mod')
  if (e.altKey) parts.push('alt')
  if (e.shiftKey) parts.push('shift')
  const letter = /^Key([A-Z])$/.exec(e.code)?.[1].toLowerCase()
  parts.push(CODE_KEYS[e.code] ?? letter ?? e.key.toLowerCase())
  return parts.join('+')
}
