import { useEffect, useMemo, useState } from 'react'
import { parseHeadings, type Heading } from './headings.ts'

export type { Heading } from './headings.ts'

interface OutlineProps {
  content: string
  onJump: (index: number) => void
}

export function Outline({ content, onJump }: OutlineProps) {
  const headings = useMemo(() => parseHeadings(content), [content])
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set())

  // collapsed 是 headings 的位置下标，换文档/正文变化后必须清空，否则会折叠到另一份内容的下标
  useEffect(() => {
    setCollapsed(new Set())
  }, [content])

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
      {visible.map(({ heading, index }) => {
        const next = headings[index + 1]
        const hasChildren = heading.level < 6 && next !== undefined && next.level > heading.level
        const isCollapsed = collapsed.has(index)
        return (
          <div
            key={index}
            className={`outline-item outline-level-${heading.level}`}
            style={{ paddingLeft: (heading.level - 1) * 12 + 8 }}
            onClick={() => onJump(index)}
          >
            <button
              type="button"
              tabIndex={hasChildren ? 0 : -1}
              aria-hidden={hasChildren ? undefined : true}
              aria-expanded={hasChildren ? !isCollapsed : undefined}
              aria-label={heading.text}
              className={`outline-toggle ${hasChildren ? 'has-children' : ''} ${isCollapsed ? 'closed' : ''}`}
              onClick={(e) => {
                e.stopPropagation()
                toggle(index)
              }}
              onKeyDown={(e) => {
                // 只拦下本按钮真正消费的键，Ctrl+S / Ctrl+P 等全局快捷键仍需冒泡
                if (e.key === 'Enter' || e.key === ' ') e.stopPropagation()
              }}
            >
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M6 3.5 10.5 8 6 12.5" />
              </svg>
            </button>
            <button
              type="button"
              className="outline-text"
              style={{
                flex: 1,
                minWidth: 0,
                padding: 0,
                border: 0,
                background: 'transparent',
                color: 'inherit',
                font: 'inherit',
                textAlign: 'left',
                cursor: 'pointer',
              }}
              onClick={(e) => {
                e.stopPropagation()
                onJump(index)
              }}
            >
              {heading.text}
            </button>
          </div>
        )
      })}
    </div>
  )
}
