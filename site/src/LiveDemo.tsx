import { useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'

const DOCS = [
  {
    id: 'inspiration',
    name: '写作灵感.md',
    text: `# 写作，本该很轻

把注意力留给文字。**inkmark** 会处理好排版，你只需要继续写。

> 好的工具，应该让你忘记它的存在。

## 今天想写下的

- 中文输入流畅，长文也不卡
- 左边写原文，右边看排版
- 文件都在本地，安静可靠

- [x] 打开 inkmark
- [ ] 写下第一段

\`\`\`ts
const idea = "先写下来，再慢慢改"
\`\`\`

| 特性 | 体验 |
| --- | --- |
| 分栏预览 | 左边写，右边看 |
| 文档列表 | 标题、摘要、日期一目了然 |
`,
  },
  {
    id: 'notes',
    name: '产品笔记.md',
    text: `# 产品笔记

把复杂留给自己，把简单留给写作者。

## 三条原则

1. 打开就能写，不打断思路
2. 所有文件都在本地
3. 中文输入跟手，长文不卡

## 下一步

- [x] 分栏预览
- [x] 文档列表
- [ ] 写完这篇周报

> 先完成，再完美。
`,
  },
  {
    id: 'weekly',
    name: '周报草稿.md',
    text: `# 本周小结

这一周主要做了三件事：

- 整理了 **Markdown** 工作流
- 把常用文件收进一个文件夹
- 用 ==分栏预览== 检查了排版

## 数据

| 项目 | 数量 |
| --- | --- |
| 完成文档 | 12 |
| 新增笔记 | 8 |
| 待办事项 | 3 |

\`\`\`bash
open ~/Documents/notes
\`\`\`
`,
  },
]

function safeHref(url: string): string | null {
  const trimmed = url.trim()
  if (/^(https?:|mailto:|#)/i.test(trimmed)) return trimmed
  return null
}

function findBacktickEnd(text: string, start: number): number {
  let runEnd = start
  while (runEnd < text.length && text[runEnd] === '`') runEnd += 1
  const ticks = text.slice(start, runEnd)
  const close = text.indexOf(ticks, runEnd)
  return close === -1 ? -1 : close + ticks.length
}

function findClosingMarker(text: string, from: number, marker: string): number {
  const char = marker[0]
  const len = marker.length
  let i = from
  while (i < text.length) {
    if (text[i] === '\\') {
      i += 2
      continue
    }
    if (text[i] === '`') {
      const end = findBacktickEnd(text, i)
      if (end !== -1) {
        i = end
        continue
      }
      while (i < text.length && text[i] === '`') i += 1
      continue
    }
    if (text[i] === char) {
      let runEnd = i
      while (runEnd < text.length && text[runEnd] === char) runEnd += 1
      const runLen = runEnd - i
      const prev = i > 0 ? text[i - 1] : ''
      const next = text[runEnd] ?? ''
      if (prev && !/\s/.test(prev) && next !== char && runLen >= len && runLen < len * 2) {
        return runEnd - len
      }
      i = runEnd
      continue
    }
    i += 1
  }
  return -1
}

function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = []
  let plain = ''
  let i = 0
  let key = 0

  const flushPlain = () => {
    if (!plain) return
    nodes.push(plain)
    plain = ''
  }

  while (i < text.length) {
    const char = text[i]

    if (char === '\\' && i + 1 < text.length) {
      const next = text[i + 1]
      if ('\\`*~=[]()'.includes(next)) {
        plain += next
        i += 2
        continue
      }
    }

    if (char === '`') {
      const end = findBacktickEnd(text, i)
      if (end !== -1) {
        let openEnd = i
        while (text[openEnd] === '`') openEnd += 1
        const closeStart = end - (openEnd - i)
        flushPlain()
        nodes.push(<code key={key++}>{text.slice(openEnd, closeStart)}</code>)
        i = end
        continue
      }
      let runEnd = i
      while (text[runEnd] === '`') runEnd += 1
      plain += text.slice(i, runEnd)
      i = runEnd
      continue
    }

    if (char === '*' || char === '~' || char === '=') {
      let runEnd = i
      while (text[runEnd] === char) runEnd += 1
      const runLen = runEnd - i
      let markerLen = 0
      if (char === '*') {
        if (runLen >= 1 && runLen <= 3) markerLen = runLen
      } else if (runLen === 2) {
        markerLen = 2
      }
      if (markerLen > 0) {
        const marker = char.repeat(markerLen)
        const afterOpen = text[runEnd] ?? ''
        const close = afterOpen && !/\s/.test(afterOpen) ? findClosingMarker(text, runEnd, marker) : -1
        if (close > runEnd) {
          const inner = text.slice(runEnd, close)
          flushPlain()
          if (char === '*') {
            if (markerLen === 3) {
              nodes.push(
                <strong key={key++}>
                  <em>{renderInline(inner)}</em>
                </strong>,
              )
            } else if (markerLen === 2) {
              nodes.push(<strong key={key++}>{renderInline(inner)}</strong>)
            } else {
              nodes.push(<em key={key++}>{renderInline(inner)}</em>)
            }
          } else if (char === '~') {
            nodes.push(<del key={key++}>{renderInline(inner)}</del>)
          } else {
            nodes.push(<mark key={key++}>{renderInline(inner)}</mark>)
          }
          i = close + markerLen
          continue
        }
      }
      plain += text.slice(i, runEnd)
      i = runEnd
      continue
    }

    if (char === '[') {
      let depth = 0
      let close = -1
      for (let j = i; j < text.length; j += 1) {
        if (text[j] === '\\') {
          j += 1
          continue
        }
        if (text[j] === '[') depth += 1
        else if (text[j] === ']') {
          depth -= 1
          if (depth === 0) {
            close = j
            break
          }
        }
      }
      if (close !== -1 && text[close + 1] === '(') {
        let parenDepth = 0
        let end = -1
        for (let j = close + 1; j < text.length; j += 1) {
          if (text[j] === '\\') {
            j += 1
            continue
          }
          if (text[j] === '(') parenDepth += 1
          else if (text[j] === ')') {
            parenDepth -= 1
            if (parenDepth === 0) {
              end = j
              break
            }
          }
        }
        if (end !== -1) {
          const label = text.slice(i + 1, close)
          const href = safeHref(text.slice(close + 2, end))
          if (href && label) {
            flushPlain()
            nodes.push(
              <a key={key++} href={href} target={href.startsWith('#') ? undefined : '_blank'} rel="noopener noreferrer">
                {renderInline(label)}
              </a>,
            )
            i = end + 1
            continue
          }
        }
      }
    }

    plain += char
    i += 1
  }

  flushPlain()
  return nodes
}

function splitRow(line: string): string[] {
  let trimmed = line.trim()
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1)
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) trimmed = trimmed.slice(0, -1)
  const cells: string[] = []
  let current = ''
  let inCode = false
  for (let i = 0; i < trimmed.length; i += 1) {
    const char = trimmed[i]
    if (char === '\\' && trimmed[i + 1] === '|') {
      current += '|'
      i += 1
      continue
    }
    if (char === '`') {
      inCode = !inCode
      current += char
      continue
    }
    if (char === '|' && !inCode) {
      cells.push(current.trim())
      current = ''
      continue
    }
    current += char
  }
  cells.push(current.trim())
  return cells
}

function collectList<T>(
  lines: string[],
  start: number,
  parse: (line: string) => T | null,
): { items: T[]; next: number } {
  const items: T[] = []
  let i = start
  while (i < lines.length) {
    const item = parse(lines[i])
    if (item === null) break
    items.push(item)
    i += 1
  }
  return { items, next: i }
}

function renderMarkdown(source: string): ReactNode[] {
  const lines = source.replace(/\r\n/g, '\n').split('\n')
  const nodes: ReactNode[] = []
  let i = 0
  let key = 0
  const isTableSep = (line: string | undefined) =>
    Boolean(line && line.includes('|') && /^\s*\|?\s*:?-{2,}:?\s*(?:\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line))
  const isTableRow = (line: string | undefined): line is string => Boolean(line && /^\s*\|/.test(line))
  const isBlockStart = (index: number) => {
    const candidate = lines[index] ?? ''
    return (
      /^(#{1,6}\s|>\s?|```|---+\s*$|[-*+]\s|\d+\.\s)/.test(candidate) ||
      (isTableRow(lines[index]) && isTableSep(lines[index + 1]))
    )
  }

  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) {
      i += 1
      continue
    }

    if (line.startsWith('```')) {
      const code: string[] = []
      i += 1
      while (i < lines.length && !lines[i].startsWith('```')) {
        code.push(lines[i])
        i += 1
      }
      i += 1
      nodes.push(
        <pre key={key++}>
          <code>{code.join('\n')}</code>
        </pre>,
      )
      continue
    }

    const heading = line.match(/^(#{1,6})\s+(.*)$/)
    if (heading) {
      const level = Math.min(heading[1].length, 4)
      const content = renderInline(heading[2])
      if (level === 1) nodes.push(<h1 key={key++}>{content}</h1>)
      else if (level === 2) nodes.push(<h2 key={key++}>{content}</h2>)
      else if (level === 3) nodes.push(<h3 key={key++}>{content}</h3>)
      else nodes.push(<h4 key={key++}>{content}</h4>)
      i += 1
      continue
    }

    if (/^---+\s*$/.test(line)) {
      nodes.push(<hr key={key++} />)
      i += 1
      continue
    }

    if (/^>\s?/.test(line)) {
      const quote: string[] = []
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        quote.push(lines[i].replace(/^>\s?/, ''))
        i += 1
      }
      nodes.push(<blockquote key={key++}>{renderInline(quote.join(' '))}</blockquote>)
      continue
    }

    if (/^\s*[-*+]\s+\[[ xX]\]\s+/.test(line)) {
      const { items, next } = collectList(lines, i, (candidate) => {
        const item = candidate.match(/^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/)
        return item ? { checked: item[1].toLowerCase() === 'x', text: item[2] } : null
      })
      i = next
      nodes.push(
        <ul className="demo-task-list" key={key++}>
          {items.map((item, index) => (
            <li key={index}>
              <input type="checkbox" checked={item.checked} readOnly tabIndex={-1} />
              <span>{renderInline(item.text)}</span>
            </li>
          ))}
        </ul>,
      )
      continue
    }

    if (/^\s*[-*+]\s+/.test(line)) {
      const { items, next } = collectList(lines, i, (candidate) => {
        const item = candidate.match(/^\s*[-*+]\s+(.*)$/)
        return item ? item[1] : null
      })
      i = next
      nodes.push(
        <ul key={key++}>
          {items.map((item, index) => (
            <li key={index}>{renderInline(item)}</li>
          ))}
        </ul>,
      )
      continue
    }

    if (/^\s*\d+\.\s+/.test(line)) {
      const { items, next } = collectList(lines, i, (candidate) => {
        const item = candidate.match(/^\s*\d+\.\s+(.*)$/)
        return item ? item[1] : null
      })
      i = next
      nodes.push(
        <ol key={key++}>
          {items.map((item, index) => (
            <li key={index}>{renderInline(item)}</li>
          ))}
        </ol>,
      )
      continue
    }

    if (isTableRow(line) && isTableSep(lines[i + 1])) {
      const head = splitRow(line)
      const normalizeRow = (cells: string[]): string[] => {
        const normalized = cells.slice(0, head.length)
        while (normalized.length < head.length) normalized.push('')
        return normalized
      }
      i += 2
      const rows: string[][] = []
      while (i < lines.length && isTableRow(lines[i])) {
        rows.push(normalizeRow(splitRow(lines[i])))
        i += 1
      }
      nodes.push(
        <table key={key++}>
          <thead>
            <tr>
              {head.map((cell, index) => (
                <th key={index}>{renderInline(cell)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {row.map((cell, index) => (
                  <td key={index}>{renderInline(cell)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>,
      )
      continue
    }

    const paragraph: string[] = [line]
    i += 1
    while (i < lines.length && lines[i].trim() && !isBlockStart(i)) {
      paragraph.push(lines[i])
      i += 1
    }
    nodes.push(<p key={key++}>{renderInline(paragraph.join(' '))}</p>)
  }

  return nodes
}

const DRAFT_STORAGE_KEY = 'inkmark-site-demo-drafts'
const DOC_IDS = new Set(DOCS.map((doc) => doc.id))
const DEFAULT_TEXTS: Record<string, string> = Object.fromEntries(DOCS.map((doc) => [doc.id, doc.text]))

function readDrafts(): Record<string, string> | null {
  try {
    const raw = localStorage.getItem(DRAFT_STORAGE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    const drafts: Record<string, string> = {}
    for (const [id, value] of Object.entries(parsed)) {
      if (DOC_IDS.has(id) && typeof value === 'string') drafts[id] = value
    }
    return Object.keys(drafts).length ? drafts : null
  } catch {
    return null
  }
}

export default function LiveDemo() {
  const [activeId, setActiveId] = useState(DOCS[0].id)
  const activeDoc = DOCS.find((doc) => doc.id === activeId) ?? DOCS[0]
  // 每篇文档各自保留草稿：切换文档与刷新页面都不应丢掉用户已经输入的内容
  const [texts, setTexts] = useState<Record<string, string>>(() => ({ ...DEFAULT_TEXTS }))
  const [hydrated, setHydrated] = useState(false)
  const text = texts[activeDoc.id] ?? activeDoc.text
  const preview = useMemo(() => renderMarkdown(text), [text])
  const setText = (value: string) => {
    setTexts((prev) => ({ ...prev, [activeDoc.id]: value }))
  }

  useEffect(() => {
    const drafts = readDrafts()
    if (drafts) setTexts((prev) => ({ ...prev, ...drafts }))
    setHydrated(true)
  }, [])

  useEffect(() => {
    if (!hydrated) return
    try {
      localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(texts))
    } catch {
      /* 隐私模式下无法写入时只保留当前会话 */
    }
  }, [hydrated, texts])

  const selectDoc = (id: string) => {
    if (id === activeId) return
    if (!DOCS.some((item) => item.id === id)) return
    setActiveId(id)
  }

  return (
    <div className="demo-shell" aria-label="在线试写演示">
      <div className="demo-topbar">
        <div className="demo-brand">
          <span className="demo-logo" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none">
              <path d="M5 18c3.5-1.2 5.6-4 6.2-8.4C11.8 6 13.3 4.5 15.5 4c-.3 4.7-1.8 8.4-4.5 10.7-1.5 1.3-3.5 2.3-6 3.3Z" fill="currentColor" />
              <path d="M7 18c2.8-.6 5.6-2 7.8-4.2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
            </svg>
          </span>
          inkmark
        </div>
        <div className="demo-menus" aria-hidden="true">
          <span>文件</span>
          <span>编辑</span>
          <span>视图</span>
        </div>
        <div className="demo-top-actions">
          <span className="demo-live">
            <i aria-hidden="true" />
            在线试写
          </span>
          <button type="button" className="demo-reset" onClick={() => setText(activeDoc.text)}>
            重置
          </button>
        </div>
      </div>
      <div className="demo-body">
        <aside className="demo-sidebar" aria-label="示例文档">
          <div className="demo-side-head">文件</div>
          {DOCS.map((doc) => (
            <button
              key={doc.id}
              type="button"
              className={`demo-doc${doc.id === activeId ? ' active' : ''}`}
              aria-pressed={doc.id === activeId}
              onClick={() => selectDoc(doc.id)}
            >
              <span className="demo-doc-mark" aria-hidden="true">
                #
              </span>
              {doc.name}
            </button>
          ))}
          <div className="demo-side-foot">{DOCS.length} 篇文档</div>
        </aside>
        <div className="demo-pane demo-source-pane">
          <div className="demo-pane-head">
            <span>Markdown</span>
            <span>{text.split('\n').length} 行</span>
          </div>
          <textarea
            className="demo-source"
            aria-label="Markdown 原文"
            spellCheck={false}
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
        </div>
        <div className="demo-pane demo-preview-pane">
          <div className="demo-pane-head">
            <span>排版预览</span>
            <span>实时更新</span>
          </div>
          <div className="demo-preview" aria-label="排版预览">
            {preview}
          </div>
        </div>
      </div>
      <div className="demo-statusbar">
        <span>{text.length} 字符</span>
        <span>UTF-8</span>
        <span>本地保存</span>
      </div>
    </div>
  )
}
