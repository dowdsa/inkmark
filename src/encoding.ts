export type TextEncoding = 'utf8' | 'utf8-bom' | 'gb18030'

export const ENCODINGS: { id: TextEncoding; label: string; menuLabel: string }[] = [
  { id: 'utf8', label: 'UTF-8', menuLabel: 'UTF-8' },
  { id: 'utf8-bom', label: 'UTF-8 BOM', menuLabel: 'UTF-8 BOM' },
  { id: 'gb18030', label: 'GB18030', menuLabel: 'GB18030（GBK）' },
]

export function normalizeEncoding(value: unknown): TextEncoding {
  return value === 'utf8-bom' || value === 'gb18030' ? value : 'utf8'
}

export function encodingLabel(value: TextEncoding): string {
  return ENCODINGS.find((item) => item.id === value)?.label ?? 'UTF-8'
}
