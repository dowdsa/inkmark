import { useMemo, useState } from 'react'

export interface Heading {
  level: number
  text: string
  /** 1-based 行号，供源码模式定位用 */
  line: number
}

/** 从 markdown 源文本提取标题（跳过代码围栏内的 #） */
export function parseHeadings(markdown: string): Heading[] {
  const headings: Heading[] = []
  const lines = markdown.split('\n')
  let inFence = false
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*(```|~~~)/.test(lines[i])) inFence = !inFence
    if (inFence) continue
    const m = /^(#{1,6})\s+(.*)$/.exec(lines[i])
    if (m) headings.push({ level: m[1].length, text: m[2].trim(), line: i + 1 })
  }
  return headings
}

interface OutlineProps {
  content: string
  onJump: (index: number) => void
}

export function Outline({ content, onJump }: OutlineProps) {
  const headings = useMemo(() => parseHeadings(content), [content])
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set())

  if (headings.length === 0) return null

  const toggle = (i: number) => {
    setCollapsed((prev) => {
      const next = new Set(prev)
      // shortcut: 纯前端小状态，浅拷贝足够
      if (next.has(i)) {
        next.delete(i)
      } else {
        next.add(i)
      }
      return next
    })
  }

  // 折叠：隐藏被折叠标题之后、层级不大于它的标题
  const visible: { heading: Heading; index: number }[] = []
  let skipDeeperThan: number | null = null
  headings.forEach((h, i) => {
    if (skipDeeperThan !== null) {
      if (h.level > skipDeeperThan) return // 在被折叠区间内
      skipDeeperThan = null // 遇到不深于折叠起点的标题，区间结束
    }
    visible.push({ heading: h, index: i })
    if (collapsed.has(i)) skipDeeperThan = h.level
  })

  return (
    <div className="outline-list">
        {visible.map(({ heading, index }) => (
          <div
            key={index}
            className="outline-item"
            style={{ paddingLeft: (heading.level - 1) * 14 + 8 }}
            onClick={() => onJump(index)}
          >
            <span
              className={`outline-toggle ${
                heading.level < 6 &&
                headings[index + 1] &&
                headings[index + 1].level > heading.level
                  ? 'has-children'
                  : ''
              } ${collapsed.has(index) ? 'closed' : ''}`}
              onClick={(e) => {
                e.stopPropagation()
                toggle(index)
              }}
            >
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M6 3.5 10.5 8 6 12.5" />
              </svg>
            </span>
            <span className="outline-text">{heading.text}</span>
          </div>
      ))}
    </div>
  )
}
