/**
 * 主题系统（对应 Typora 的 ☰ → 主题 / 偏好设置 → 外观）。
 *
 * Typora 换主题是换一个 <link> 指向 themes/<name>.css；我们用同一个思路：
 * 把主题 CSS 以 `?inline` 取成字符串，写到 head 里唯一一个 <style id="inkmark-theme"> 上。
 * 不能用静态 `import './themes/x.css'`，那样五个主题会各自注入一个 <style>，切不回去。
 *
 * 前提：这个 <style> 必须晚于 base.css / App.css 注入才生效 —— main.tsx 里放在 `import App` 之后调用。
 */
import base from './typora/base.css?inline'
import github from './typora/themes/github.css?inline'
import newsprint from './typora/themes/newsprint.css?inline'
import night from './typora/themes/night.css?inline'
import pixyll from './typora/themes/pixyll.css?inline'
import whitey from './typora/themes/whitey.css?inline'
import { listUserThemes } from './ipc'

/** 内置主题：列表与顺序照 Typora 的主题面板（resources/style/themes/，5 个） */
export const BUILTIN_THEMES = [
  { id: 'github', label: 'Github', css: github },
  { id: 'newsprint', label: 'Newsprint', css: newsprint },
  { id: 'night', label: 'Night', css: night },
  { id: 'pixyll', label: 'Pixyll', css: pixyll },
  { id: 'whitey', label: 'Whitey', css: whitey },
] as const

export type ThemeId = string

export interface Theme {
  id: string
  label: string
  css: string
}

/** 用户主题：丢在「打开主题文件夹」里的 *.css，启动时读一次 */
let userThemes: Theme[] = []

export function allThemes(): Theme[] {
  return [...BUILTIN_THEMES, ...userThemes]
}

/** 重新读用户主题目录，返回读到的数量（App 靠它触发重渲染） */
export async function refreshUserThemes(): Promise<number> {
  try {
    const list = await listUserThemes()
    userThemes = list.map((t) => ({ id: t.id, label: t.label, css: t.css }))
  } catch {
    userThemes = []
  }
  return userThemes.length
}

const STORAGE_KEY = 'inkmark.theme'
const STYLE_ID = 'inkmark-theme'

const find = (id: string): Theme =>
  allThemes().find((t) => t.id === id) ?? BUILTIN_THEMES[0]

export function currentThemeId(): string {
  const saved = localStorage.getItem(STORAGE_KEY)
  return allThemes().some((t) => t.id === saved) ? (saved as string) : 'github'
}

export function applyTheme(id: string): void {
  const theme = find(id)
  let el = document.getElementById(STYLE_ID) as HTMLStyleElement | null
  if (!el) {
    el = document.createElement('style')
    el.id = STYLE_ID
    document.head.appendChild(el)
  }
  el.textContent = theme.css
  localStorage.setItem(STORAGE_KEY, theme.id)
}

/** 基础排版 + 主题：导出 HTML 与主题预览 iframe 共用 */
export function themeCss(id: string): string {
  return `${base}\n${find(id).css}`
}

/** 主题预览：Typora 每个预览格是一个 150×200 的 iframe（.theme-preview-content），同款做法 */
export function themePreviewDoc(id: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><style>${themeCss(id)}</style></head><body><div id="write"><h1>标题</h1><p>正文 Typography</p><blockquote><p>引用</p></blockquote><pre><code>code</code></pre></div></body></html>`
}
