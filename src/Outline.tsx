import { useMemo, useState } from 'react'

export interface Heading {
  level: number
  text: string
}

/** 从 markdown 源文本提取标题（跳过代码围栏内的 #） */
export function parseHeadings(markdown: string): Heading[] {
  const headings: Heading[] = []
  let inFence = false
  for (const line of markdown.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence
    if (inFence) continue
    const m = /^(#{1,6})\s+(.*)$/.exec(line)
    if (m) headings.push({ level: m[1].length, text: m[2].trim() })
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
      next.has(i) ? next.delete(i) : next.add(i)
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
    <aside className="outline-panel">
      <div className="outline-title">大纲</div>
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
              ▸
            </span>
            <span className="outline-text">{heading.text}</span>
          </div>
        ))}
      </div>
    </aside>
  )
}
