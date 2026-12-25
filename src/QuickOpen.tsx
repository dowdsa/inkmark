import { useEffect, useMemo, useRef, useState } from 'react'
import { basename, dirname, relativePath } from './paths.ts'
import { isImeComposing } from './ime.ts'
import { useI18n } from './i18n'

/**
 * 快速打开（Ctrl+P）：Typora 的 Open Quickly。
 * 顶部居中的搜索面板，模糊匹配当前文件夹（没开文件夹时是最近文件列表）里的 Markdown 文件，
 * ↑↓ 选择、Enter 打开、Esc 关闭。
 */

interface QuickOpenProps {
  files: string[]
  /** 文件太多被截断（只列出前 5000 个） */
  truncated?: boolean
  /** 显示相对路径用的根目录（没开文件夹时为 null，显示完整路径） */
  root: string | null
  onOpen: (path: string) => void
  onClose: () => void
}

/** 子序列模糊匹配：匹配不上返回 null；分数越低越好（连续匹配、靠前匹配得分高） */
function fuzzyScore(query: string, target: string): number | null {
  if (!query) return 0
  const q = query.toLowerCase()
  const t = target.toLowerCase()
  let ti = 0
  let score = 0
  let last = -2
  for (let qi = 0; qi < q.length; qi++) {
    const found = t.indexOf(q[qi], ti)
    if (found < 0) return null
    // 连续性奖励：贴着上一个匹配的不加分，跳得越远分越高
    score += found === last + 1 ? 0 : found - ti + 2
    last = found
    ti = found + 1
  }
  return score
}

const MAX_ROWS = 12

export function QuickOpen({ files, truncated, root, onOpen, onClose }: QuickOpenProps) {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const overlayRef = useRef<HTMLDivElement>(null)

  useEffect(() => inputRef.current?.focus(), [])

  useEffect(() => {
    const overlay = overlayRef.current
    if (!overlay) return
    const onMouseDown = (event: MouseEvent) => {
      if (event.target === overlay) onClose()
    }
    overlay.addEventListener('mousedown', onMouseDown)
    return () => overlay.removeEventListener('mousedown', onMouseDown)
  }, [onClose])

  const matches = useMemo(() => {
    const scored: { path: string; score: number }[] = []
    for (const path of files) {
      // 文件名匹配优先于目录路径匹配（+1000 罚分）；路径匹配用相对当前文件夹的路径，
      // 不拿绝对路径（否则父目录名里的字符会让一堆无关文件都 fuzzy 命中）
      const nameScore = fuzzyScore(query, basename(path))
      let pathScore: number | null = null
      if (nameScore == null) {
        const rel = root ? relativePath(root, path) : null
        pathScore = fuzzyScore(query, rel ?? path)
      }
      let score: number | null = null
      if (nameScore != null) {
        score = nameScore
      } else if (pathScore != null) {
        score = pathScore + 1000
      }
      if (score != null) scored.push({ path, score })
    }
    scored.sort((a, b) => a.score - b.score || a.path.localeCompare(b.path))
    return scored.slice(0, MAX_ROWS).map((s) => s.path)
  }, [files, query, root])

  // 查询变了，高亮回第一行
  useEffect(() => setActive(0), [query])

  // 高亮行滚进可视区
  useEffect(() => {
    listRef.current
      ?.querySelector('.active')
      ?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const open = (path: string | undefined) => {
    if (path) onOpen(path)
  }

  const display = (path: string) => {
    const name = basename(path)
    const dir = root ? relativePath(root, dirname(path)) : dirname(path)
    return { name, dir: dir && dir !== '.' ? dir : './' }
  }

  return (
    <div className="quick-open-overlay" ref={overlayRef}>
      <div className="quick-open-panel">
        <input
          ref={inputRef}
          className="quick-open-input"
          placeholder={t('按名称搜索文件…')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (isImeComposing(e)) return
            if (e.key === 'Escape') {
              e.stopPropagation()
              onClose()
            } else if (e.key === 'ArrowDown') {
              e.preventDefault()
              setActive((i) => Math.min(i + 1, matches.length - 1))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setActive((i) => Math.max(i - 1, 0))
            } else if (e.key === 'Enter') {
              open(matches[active])
            }
          }}
        />
        <ul className="quick-open-list" ref={listRef}>
          {matches.map((path, i) => {
            const d = display(path)
            return (
              <li
                key={path}
                role="option"
                aria-selected={i === active}
                tabIndex={-1}
                className={`quick-open-item ${i === active ? 'active' : ''}`}
                onMouseEnter={() => setActive(i)}
                onClick={() => open(path)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    open(path)
                  }
                }}
              >
                <span className="quick-open-name">{d.name}</span>
                <span className="quick-open-dir">{d.dir}</span>
              </li>
            )
          })}
          {matches.length === 0 && <li className="quick-open-empty">{t('无匹配文件')}</li>}
          {truncated && <li className="quick-open-empty">{t('文件太多，只显示前 5000 个')}</li>}
        </ul>
      </div>
    </div>
  )
}
