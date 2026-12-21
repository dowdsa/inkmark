/**
 * 主题系统（对应「主题」菜单 / 偏好设置 → 外观）。
 *
 * Typora 换主题是换一个 <link> 指向 themes/<name>.css；我们用同一个思路：
 * 把主题 CSS 以 `?inline` 取成字符串，写到 head 里唯一一个 <style id="inkmark-theme"> 上。
 * 不能用静态 `import './styles/theme-x.css'`，那样每个主题会各自注入一个 <style>，切不回去。
 *
 * 前提：这个 <style> 必须晚于 content.css / chrome.css / App.css 注入才生效 —— main.tsx 里放在 `import App` 之后调用。
 */
// 内容层与主题都自写（src/styles/）—— 公开分发不能再带 Typora 的专有 CSS
import content from './styles/content.css?inline'
import github from './styles/theme-github.css?inline'
import night from './styles/theme-night.css?inline'
import { listUserThemes } from './ipc/index.ts'

/** 内置主题：两个（浅色 / 深色）。id 保持不变，老用户 localStorage 里的主题偏好仍能对上；
    Typora 那 5 套主题是它的专有资源，已换成自写的，所以数量少了（用户主题不受影响） */
export const BUILTIN_THEMES = [
  { id: 'github', label: 'Github（浅色）', css: github },
  { id: 'night', label: 'Night（深色）', css: night },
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

function setThemeCss(id: string): Theme {
  const theme = find(id)
  let el = document.querySelector(`#${STYLE_ID}`) as HTMLStyleElement | null
  if (!el) {
    el = document.createElement('style')
    el.id = STYLE_ID
    document.head.append(el)
  }
  el.textContent = theme.css
  return theme
}

export function applyTheme(id: string): void {
  const theme = setThemeCss(id)
  localStorage.setItem(STORAGE_KEY, theme.id)
}

/** 启动时用户主题还没加载完，应用主题但不写 localStorage（别拿回退的 github 覆盖 user:xxx 偏好） */
export function applyThemeTransient(id: string): void {
  setThemeCss(id)
}

/** 基础排版 + 主题：导出 HTML 与主题预览 iframe 共用 */
export function themeCss(id: string): string {
  return `${content}\n${find(id).css}`
}

/** 主题预览：Typora 每个预览格是一个 150×200 的 iframe（.theme-preview-content），同款做法 */
export function themePreviewDoc(id: string): string {
  // 预览格只有 150×200，按编辑器整页度量（#write 上边距 36 / 左右 30、h1 2rem）会挤爆；
  // 这段只收紧预览文档的排版，配色/字体仍全部来自被测主题
  return `<!doctype html><html><head><meta charset="utf-8"><style>${themeCss(id)}#write{max-width:none!important;padding:14px 12px!important;box-sizing:border-box;min-height:0}#write h1{font-size:18px!important;margin:0 0 8px!important;padding-bottom:4px!important}#write p{font-size:11px!important;margin:0 0 6px!important;line-height:1.5!important}#write blockquote{font-size:10px!important;margin:6px 0!important;padding:2px 8px!important}#write pre{font-size:9px!important;margin:6px 0!important;padding:4px 6px!important}</style></head><body><div id="write"><h1>标题</h1><p>正文 Typography</p><blockquote><p>引用</p></blockquote><pre><code>code</code></pre></div></body></html>`
}
