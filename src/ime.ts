type KeyLike = {
  keyCode?: number
  isComposing?: boolean
  nativeEvent?: { isComposing?: boolean }
}

/** 输入法组合期间的按键不能当成快捷键/提交（不同浏览器分别放在 isComposing 或 keyCode 229） */
export function isImeComposing(event: KeyLike): boolean {
  // keyCode 已废弃，但部分浏览器在输入法组合期只有 229 这一个可靠信号。
  const legacyKeyCode = event['keyCode']
  return legacyKeyCode === 229 || Boolean(event.nativeEvent?.isComposing ?? event.isComposing)
}
