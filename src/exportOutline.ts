/**
 * 导出 HTML 时附加可折叠大纲侧边栏（偏好设置 → 导出 → HTML 与图片 → 保留大纲侧边栏）。
 * 用原生 <details>/<summary> 做折叠（不注入任何脚本，导出文件更安全）。
 * 初始状态：twoLevels = 前两级展开，expanded = 全部展开，collapsed = 全部折叠。
 */
import { t } from './i18n.ts'

export type OutlineMode = 'twoLevels' | 'expanded' | 'collapsed'

interface OutlineItem {
  level: number
  /** 在大纲树里的深度（根节点为 0） */
  depth: number
  text: string
  id: string
  children: OutlineItem[]
}

const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export const OUTLINE_CSS = `
.export-layout{display:flex;align-items:flex-start}
#export-outline{position:sticky;top:0;flex:0 0 260px;max-height:100vh;overflow:auto;padding:24px 12px 24px 20px;border-right:1px solid rgba(128,128,128,.22);font:13px/1.5 system-ui,-apple-system,"Segoe UI","Microsoft YaHei",sans-serif;color:inherit;box-sizing:border-box}
#export-outline .outline-title{font-weight:600;margin-bottom:8px;opacity:.9}
#export-outline ul{list-style:none;margin:0;padding-left:0}
#export-outline ul ul{padding-left:14px}
#export-outline li{margin:2px 0}
#export-outline li.outline-branch{position:relative;padding-left:14px}
#export-outline li.outline-branch>a{font-weight:500}
#export-outline summary{cursor:pointer}
#export-outline summary::-webkit-details-marker{display:none;list-style:none}
#export-outline li.outline-branch>details>summary{position:absolute;top:0;left:0;width:14px;height:1.5em}
#export-outline summary::before{content:'▸';display:inline-block;width:12px;opacity:.55;transition:transform .15s}
#export-outline details[open]>summary::before{transform:rotate(90deg)}
#export-outline a{color:inherit;text-decoration:none}
#export-outline a:hover{text-decoration:underline}
#export-content{flex:1 1 auto;min-width:0;padding:0 24px;box-sizing:border-box}
@media print{#export-outline{display:none}#export-content{padding:0}}
`

/** 给内容 HTML 加带大纲的布局；没有标题时原样返回（不加侧栏） */
export function addHtmlOutline(
  contentHtml: string,
  mode: OutlineMode,
): { html: string; css: string } {
  const doc = new DOMParser().parseFromString(`<div id="__root__">${contentHtml}</div>`, 'text/html')
  const root = doc.querySelector('#__root__')
  if (!root) return { html: contentHtml, css: '' }
  const heads = [...root.querySelectorAll('h1,h2,h3,h4,h5,h6')]
  if (!heads.length) return { html: contentHtml, css: '' }
  const top: OutlineItem[] = []
  const stack: OutlineItem[] = []
  heads.forEach((el, i) => {
    // 保留已有标题 id（避免破坏文档内锚点跳转），缺失时才生成
    const id = el.id || `inkmark-h-${i + 1}`
    el.id = id
    const level = Number(el.tagName[1])
    while (stack.length && stack[stack.length - 1].level >= level) stack.pop()
    const item: OutlineItem = {
      level,
      depth: stack.length,
      text: el.textContent ?? '',
      id,
      children: [],
    }
    if (stack.length) stack[stack.length - 1].children.push(item)
    else top.push(item)
    stack.push(item)
  })
  const render = (items: OutlineItem[]): string =>
    items
      .map((it) => {
        const link = `<a href="#${escapeHtml(it.id)}">${escapeHtml(it.text)}</a>`
        if (!it.children.length) return `<li>${link}</li>`
        const open = mode === 'expanded' || (mode === 'twoLevels' && it.depth < 2)
        // 链接放到 summary 外：避免点标题时既跳转又折叠，也避免交互元素嵌在 disclosure 按钮里
        return `<li class="outline-branch">${link}<details${open ? ' open' : ''}><summary aria-label="${escapeHtml(it.text)}"></summary><ul>${render(it.children)}</ul></details></li>`
      })
      .join('')
  const outline = `<aside id="export-outline"><div class="outline-title">${escapeHtml(t('大纲'))}</div><ul>${render(top)}</ul></aside>`
  return {
    html: `<div class="export-layout">${outline}<main id="export-content"><div id="write">${root.innerHTML}</div></main></div>`,
    css: OUTLINE_CSS,
  }
}
