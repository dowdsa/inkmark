import { useEffect, useRef } from 'react'
import type { UpdateInfo } from './ipc'

type Props = {
  info: UpdateInfo
  currentVersion: string
  onDownload: () => void
  onSkip: () => void
  onClose: () => void
}

type NoteSection = { title?: string; items: string[] }

function parseNotes(notes: string): NoteSection[] {
  const sections: NoteSection[] = []
  let current: NoteSection | null = null
  for (const raw of notes.split('\n')) {
    const line = raw.trim()
    if (!line) continue
    const heading = line.match(/^#{1,6}\s+(.*)$/)
    if (heading) {
      current = { title: heading[1].trim(), items: [] }
      sections.push(current)
      continue
    }
    if (!current) {
      current = { items: [] }
      sections.push(current)
    }
    current.items.push(line.replace(/^[-*•]\s*/, ''))
  }
  return sections.filter((s) => s.title || s.items.length)
}

export function UpdateDialog({ info, currentVersion, onDownload, onSkip, onClose }: Props) {
  const closeRef = useRef<HTMLButtonElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const sections = info.notes ? parseNotes(info.notes) : []

  useEffect(() => {
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
        return
      }
      if (e.key !== 'Tab') return
      const nodes = dialogRef.current?.querySelectorAll<HTMLElement>('button:not([disabled])')
      if (!nodes?.length) return
      const first = nodes[0]
      const last = nodes[nodes.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [onClose])

  return (
    <div className="modal-overlay update-overlay" onMouseDown={onClose}>
      <div
        ref={dialogRef}
        className="modal update-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="update-dialog-title"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <button ref={closeRef} className="update-close" onClick={onClose} aria-label="关闭" title="关闭">
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <path d="m4 4 8 8m0-8-8 8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
        <h2 id="update-dialog-title">发现新版本 {info.version}</h2>
        <p className="update-version">当前版本 {currentVersion}</p>
        <h3 className="update-notes-title">更新日志</h3>
        <div className="update-notes" role="region" aria-label="更新日志" tabIndex={0}>
          {sections.length > 0 ? (
            sections.map((section, i) => (
              <section key={i}>
                {section.title && <h4>{section.title}</h4>}
                {section.items.length > 0 && (
                  <ul>
                    {section.items.map((item, j) => (
                      <li key={j}>{item}</li>
                    ))}
                  </ul>
                )}
              </section>
            ))
          ) : (
            <p className="update-notes-empty">此版本没有提供更新日志。</p>
          )}
        </div>
        <div className="update-actions">
          <button className="update-later" onClick={onClose}>稍后提醒</button>
          <button className="update-skip" onClick={onSkip}>跳过此版本</button>
          <button className="update-download" onClick={onDownload}>前往下载</button>
        </div>
      </div>
    </div>
  )
}
