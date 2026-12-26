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

/** 子序列模糊匹配（query/target 均已小写）：匹配不上返回 null；分数越低越好 */
function fuzzyScore(q: string, t: string): number | null {
  if (!q) return 0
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

interface QuickEntry {
  path: string
  name: string
  lowerName: string
  lowerRel: string | null
  lowerPath: string
  dir: string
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

  // 按 files/root 预计算展示字段与匹配用的字符串，避免每次按键都为几千个文件重复 basename/toLowerCase
  const entries = useMemo<QuickEntry[]>(
    () =>
      files.map((path) => {
        const name = basename(path)
        const rel = root ? relativePath(root, path) : null
        const dirPath = (root ? relativePath(root, dirname(path)) : null) ?? dirname(path)
        return {
          path,
          name,
          lowerName: name.toLowerCase(),
          lowerRel: rel === null ? null : rel.toLowerCase(),
          lowerPath: path.toLowerCase(),
          dir: dirPath && dirPath !== '.' ? dirPath : './',
        }
      }),
    [files, root],
  )

  const matches = useMemo(() => {
    // 空查询保持传入顺序（无文件夹时是最近文件顺序），不要按路径重排
    if (!query) return entries.slice(0, MAX_ROWS)
    const q = query.toLowerCase()
    const scored: { entry: QuickEntry; score: number }[] = []
    for (const entry of entries) {
      // 文件名匹配优先于目录路径匹配（+1000 罚分）；路径匹配用相对当前文件夹的路径，
      // 不拿绝对路径（否则父目录名里的字符会让一堆无关文件都 fuzzy 命中）
      const nameScore = fuzzyScore(q, entry.lowerName)
      let pathScore: number | null = null
      if (nameScore === null) {
        pathScore = fuzzyScore(q, entry.lowerRel ?? entry.lowerPath)
      }
      let score: number | null = null
      if (nameScore !== null) {
        score = nameScore
      } else if (pathScore !== null) {
        score = pathScore + 1000
      }
      if (score !== null) scored.push({ entry, score })
    }
    scored.sort((a, b) => {
      if (a.score !== b.score) return a.score - b.score
      if (a.entry.path < b.entry.path) return -1
      if (a.entry.path > b.entry.path) return 1
      return 0
    })
    return scored.slice(0, MAX_ROWS).map((s) => s.entry)
  }, [entries, query])

  // 查询变了，高亮回第一行
  useEffect(() => setActive(0), [query])

  // 结果集变化时把高亮夹回有效范围（例如 files 更新导致 matches 缩短）
  useEffect(() => {
    setActive((i) => Math.min(Math.max(i, 0), Math.max(matches.length - 1, 0)))
  }, [matches.length])

  // 高亮行滚进可视区（结果集变化后也要重新对齐）
  useEffect(() => {
    listRef.current
      ?.querySelector('.active')
      ?.scrollIntoView({ block: 'nearest' })
  }, [active, matches])

  const open = (entry: QuickEntry | undefined) => {
    if (entry) onOpen(entry.path)
  }

  return (
    <div className="quick-open-overlay" ref={overlayRef}>
      <div className="quick-open-panel">
        <input
          ref={inputRef}
          className="quick-open-input"
          placeholder={t('按名称搜索文件…')}
          role="combobox"
          aria-expanded={matches.length > 0}
          aria-controls="quick-open-listbox"
          aria-autocomplete="list"
          aria-activedescendant={matches[active] ? `quick-open-option-${active}` : undefined}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            // 面板内的按键不要冒泡到全局快捷键（Ctrl+B/Ctrl+S 等会作用到后面的编辑器）
            e.stopPropagation()
            if (isImeComposing(e)) return
            if (e.key === 'Escape') {
              onClose()
            } else if (e.key === 'ArrowDown') {
              e.preventDefault()
              setActive((i) => Math.min(i + 1, Math.max(matches.length - 1, 0)))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setActive((i) => Math.max(i - 1, 0))
            } else if (e.key === 'Enter') {
              e.preventDefault()
              const index = Math.max(0, Math.min(active, matches.length - 1))
              open(matches[index])
            }
          }}
        />
        <ul
          id="quick-open-listbox"
          className="quick-open-list"
          role="listbox"
          aria-label={t('快速打开…')}
          ref={listRef}
        >
          {matches.map((entry, i) => {
            return (
              <li
                key={entry.path}
                id={`quick-open-option-${i}`}
                role="option"
                aria-selected={i === active}
                tabIndex={-1}
                className={`quick-open-item ${i === active ? 'active' : ''}`}
                onMouseEnter={() => setActive(i)}
                onClick={() => open(entry)}
              >
                <span className="quick-open-name">{entry.name}</span>
                <span className="quick-open-dir">{entry.dir}</span>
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
