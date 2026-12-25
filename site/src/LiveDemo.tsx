import { useMemo, useState } from 'react'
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

const INLINE_TOKEN = /(\*\*[^*]+\*\*|~~[^~]+~~|==[^=]+==|`[^`]+`|\*[^*]+\*|\[[^\]]+\]\([^)]+\))/g

function safeHref(url: string): string | null {
  const trimmed = url.trim()
  if (/^(https?:|mailto:|#)/i.test(trimmed)) return trimmed
  return null
}

function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = []
  let last = 0
  let key = 0
  for (const match of text.matchAll(INLINE_TOKEN)) {
    const index = match.index ?? 0
    if (index > last) nodes.push(text.slice(last, index))
    const token = match[0]
    if (token.startsWith('**')) {
      nodes.push(<strong key={key++}>{renderInline(token.slice(2, -2))}</strong>)
    } else if (token.startsWith('~~')) {
      nodes.push(<del key={key++}>{renderInline(token.slice(2, -2))}</del>)
    } else if (token.startsWith('==')) {
      nodes.push(<mark key={key++}>{renderInline(token.slice(2, -2))}</mark>)
    } else if (token.startsWith('`')) {
      nodes.push(<code key={key++}>{token.slice(1, -1)}</code>)
    } else if (token.startsWith('*')) {
      nodes.push(<em key={key++}>{renderInline(token.slice(1, -1))}</em>)
    } else {
      const link = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/)
      const href = link ? safeHref(link[2]) : null
      if (link && href) {
        nodes.push(
          <a key={key++} href={href} target={href.startsWith('#') ? undefined : '_blank'} rel="noreferrer">
            {renderInline(link[1])}
          </a>,
        )
      } else {
        nodes.push(token)
      }
    }
    last = index + token.length
  }
  if (last < text.length) nodes.push(text.slice(last))
  return nodes
}

function splitRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim())
}

function renderMarkdown(source: string): ReactNode[] {
  const lines = source.replace(/\r\n/g, '\n').split('\n')
  const nodes: ReactNode[] = []
  let i = 0
  let key = 0
  const isTableSep = (line: string | undefined) => Boolean(line && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(line))
  const isBlockStart = (line: string) =>
    /^(#{1,6}\s|>\s?|```|---+\s*$|[-*+]\s|\d+\.\s)/.test(line) || line.includes('|')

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
      const items: { checked: boolean; text: string }[] = []
      while (i < lines.length) {
        const item = lines[i].match(/^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/)
        if (!item) break
        items.push({ checked: item[1].toLowerCase() === 'x', text: item[2] })
        i += 1
      }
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
      const items: string[] = []
      while (i < lines.length) {
        const item = lines[i].match(/^\s*[-*+]\s+(.*)$/)
        if (!item) break
        items.push(item[1])
        i += 1
      }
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
      const items: string[] = []
      while (i < lines.length) {
        const item = lines[i].match(/^\s*\d+\.\s+(.*)$/)
        if (!item) break
        items.push(item[1])
        i += 1
      }
      nodes.push(
        <ol key={key++}>
          {items.map((item, index) => (
            <li key={index}>{renderInline(item)}</li>
          ))}
        </ol>,
      )
      continue
    }

    if (line.includes('|') && isTableSep(lines[i + 1])) {
      const head = splitRow(line)
      i += 2
      const rows: string[][] = []
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        rows.push(splitRow(lines[i]))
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
    while (i < lines.length && lines[i].trim() && !isBlockStart(lines[i])) {
      paragraph.push(lines[i])
      i += 1
    }
    nodes.push(<p key={key++}>{renderInline(paragraph.join(' '))}</p>)
  }

  return nodes
}

export default function LiveDemo() {
  const [activeId, setActiveId] = useState(DOCS[0].id)
  const activeDoc = DOCS.find((doc) => doc.id === activeId) ?? DOCS[0]
  const [text, setText] = useState(DOCS[0].text)
  const preview = useMemo(() => renderMarkdown(text), [text])

  const selectDoc = (id: string) => {
    const doc = DOCS.find((item) => item.id === id)
    if (!doc) return
    setActiveId(id)
    setText(doc.text)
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
