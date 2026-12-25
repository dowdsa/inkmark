import { useMemo, useState } from 'react'
import { parseHeadings, type Heading } from './headings.ts'

export type { Heading } from './headings.ts'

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
            role="button"
            tabIndex={0}
            className={`outline-item outline-level-${heading.level}`}
            style={{ paddingLeft: (heading.level - 1) * 12 + 8 }}
            onClick={() => onJump(index)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                onJump(index)
              }
            }}
          >
            <span
              role="button"
              tabIndex={0}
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
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  toggle(index)
                }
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
