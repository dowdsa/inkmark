/**
 * 导出 HTML 的装配（思路抄 MarkText 的 `muya/lib/utils/exportHtml.js`）。
 *
 * 用途：把编辑器序列化出来的 body HTML 补成「公式与图表已经渲染好」的内容 ——
 * 否则导出的文件里公式只剩一个空 span、图表根本不在（AGENTS.md 6.5.6）。
 *
 * 我们和 MarkText 的差别：它是 markdown → marked 重新渲染一遍（顺便挂钩子渲图），
 * 我们是直接序列化 ProseMirror 文档（结构本来就对），所以只做后半段：
 * 就地替换公式与图表。图表走的是**编辑器里同一套渲染函数**，避免两处逻辑漂移。
 */
import katex from 'katex'
import katexCss from 'katex/dist/katex.css?inline'
import { renderFenceSvg, renderMermaidSvg } from './editor/syntaxExtensions.ts'
import { t } from './i18n.ts'
import { applySmartPunctuationToText } from './smartPunctuation.ts'

/** 会被渲染成图的围栏语言（与编辑器里的图表 widget 一致） */
const DIAGRAM_LANGS = ['mermaid', 'flow', 'sequence']

/** KaTeX 样式（内联进导出文件，做到单文件自包含；字体文件不在旁边会回退系统字体） */
export const KATEX_CSS = katexCss

/**
 * body HTML → 公式与图表渲染好的 body HTML（异步：图表渲染是异步的）。
 * 用 DOMParser 解析而不是 innerHTML：它不执行脚本。
 */
export async function renderExportBody(
  bodyHtml: string,
  opts: { diagrams?: boolean; smartQuotes?: boolean; smartDashes?: boolean } = {},
): Promise<string> {
  const doc = new DOMParser().parseFromString(bodyHtml, 'text/html')
  const body = doc.body
  // 导入的 HTML 可能带着脚本/内联事件处理器：导出文件会被浏览器直接打开，序列化前先清掉
  for (const s of body.querySelectorAll('script')) s.remove()
  for (const el of body.querySelectorAll('*')) {
    for (const attr of [...el.attributes]) {
      if (/^on/i.test(attr.name)) el.removeAttribute(attr.name)
    }
  }

  // ⓪ 智能标点“渲染时转换”模式：编辑器靠装饰伪元素显示，导出的静态 HTML 要落成真字符
  if (opts.smartQuotes || opts.smartDashes) {
    const skipTags = new Set(['CODE', 'PRE', 'KBD', 'SAMP', 'SCRIPT', 'STYLE', 'TEXTAREA'])
    const blocks = new Set(['P', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'TD', 'TH', 'DT', 'DD'])
    // 元素 + 文本都要走：<br> 是行内元素，只遍历文本节点时看不到它，下一行行首引号会被判成右引号
    const walker = doc.createTreeWalker(body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
    let state = { lastChar: '' }
    let currentBlock: Element | null = null
    let node: Node | null
    while ((node = walker.nextNode())) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        if ((node as Element).tagName === 'BR') state = { lastChar: '' }
        continue
      }
      const parent = node.parentElement
      if (!parent) continue
      let skipped = false
      for (let el: Element | null = parent; el && el !== body; el = el.parentElement) {
        // 原始 HTML atom（`<span data-type="html">` 里存的是 Markdown 里的 HTML 源码文本）、
        // 脚注 label（显示文本与 data-label 属性要一致）都不做标点转换
        const dataType = el.getAttribute('data-type') ?? ''
        if (
          skipTags.has(el.tagName) ||
          dataType === 'html' ||
          dataType === 'footnote_reference' ||
          dataType === 'footnote_definition'
        ) {
          skipped = true
          break
        }
      }
      if (skipped) continue
      let block: Element | null = parent
      while (block && block !== body && !blocks.has(block.tagName)) block = block.parentElement
      if (block !== currentBlock) {
        currentBlock = block
        state = { lastChar: '' }
      }
      const raw = node.nodeValue ?? ''
      const next = applySmartPunctuationToText(raw, {
        quotes: Boolean(opts.smartQuotes),
        dashes: Boolean(opts.smartDashes),
      }, state)
      if (next !== raw) node.nodeValue = next
    }
  }

  // ① 公式：编辑器里是 node view 渲染的，序列化出来只有 data-value 空壳
  for (const el of body.querySelectorAll<HTMLElement>('.math-inline, .math-block')) {
    const host = doc.createElement(el.classList.contains('math-block') ? 'div' : 'span')
    host.className = el.classList.contains('math-block') ? 'math-block' : 'math-inline'
    const value = el.dataset.value ?? ''
    try {
      katex.render(value, host, {
        displayMode: el.classList.contains('math-block'),
        throwOnError: true,
      })
    } catch {
      host.textContent = value // 坏公式显示源码，不炸整个导出
    }
    el.replaceWith(host)
  }

  // ② 图表围栏：序列化出来是 <pre data-language="mermaid"><code>…</code></pre>
  // （Milkdown 把语言放在 pre 的 data-language 属性上，不是 <code class="language-…">），
  // 两种形状都兼容一下。用户关闭了图表语法开关时保持代码块原样，不偷偷渲染成图。
  if (opts.diagrams !== false) {
    const replacements = await Promise.all(
      [...body.querySelectorAll('pre')].map(async (pre) => {
        const code = pre.querySelector('code')
        const lang = (
          pre.getAttribute('data-language')?.trim() ||
          DIAGRAM_LANGS.find((l) => code?.classList.contains(`language-${l}`)) ||
          ''
        ).toLowerCase()
        if (!DIAGRAM_LANGS.includes(lang)) return null
        const source = code?.textContent ?? pre.textContent ?? ''
        const host = doc.createElement('div')
        host.className = 'mermaid-diagram'
        try {
          const svg =
            lang === 'mermaid' ? await renderMermaidSvg(source) : await renderFenceSvg(lang, source)
          if (svg) host.replaceChildren(svg)
          else host.textContent = source // 解析不出 SVG：退回源码，不丢内容
        } catch (e) {
          host.classList.add('mermaid-error')
          const note = doc.createElement('div')
          note.textContent = t('图表渲染失败：{message}', { message: String(e).slice(0, 120) })
          // 失败也保留原始代码块，别把导出文件里的图源弄丢
          host.replaceChildren(note, pre.cloneNode(true))
        }
        return { pre, host }
      }),
    )
    // 所有图表并行渲染，全部完成后再按原顺序替换，保持 DOM 结果确定
    for (const item of replacements) {
      if (item) item.pre.replaceWith(item.host)
    }
  }

  return body.innerHTML
}
