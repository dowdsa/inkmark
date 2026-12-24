import { useEffect, useRef } from 'react'
import type { UpdateInfo } from './ipc'
import { useI18n } from './i18n'

export type UpdateDownloadState = {
  state: 'idle' | 'downloading' | 'done' | 'error'
  downloaded: number
  total: number | null
  percent: number | null
  path?: string
  error?: string
}

type Props = {
  info: UpdateInfo
  currentVersion: string
  download: UpdateDownloadState
  onDownload: () => void
  onRestart: () => void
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

export function UpdateDialog({ info, currentVersion, download, onDownload, onRestart, onClose }: Props) {
  const { t } = useI18n()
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
        <button ref={closeRef} className="update-close" onClick={onClose} aria-label={t('关闭')} title={t('关闭')}>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <path d="m4 4 8 8m0-8-8 8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
        <h2 id="update-dialog-title">{t('发现新版本 {version}', { version: info.version })}</h2>
        <p className="update-version">{t('当前版本 {version}', { version: currentVersion })}</p>
        <h3 className="update-notes-title">{t('更新日志')}</h3>
        <div className="update-notes" role="region" aria-label={t('更新日志')} tabIndex={0}>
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
            <p className="update-notes-empty">{t('此版本没有提供更新日志。')}</p>
          )}
        </div>
        {download.state !== 'idle' && (
          <div className="update-progress">
            <div
              className="update-progress-track"
              role="progressbar"
              aria-label={t('更新进度')}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={download.percent !== null ? Math.round(download.percent) : undefined}
            >
              <div
                className="update-progress-fill"
                style={download.percent !== null ? { width: `${Math.max(0, Math.min(100, download.percent))}%` } : undefined}
              />
            </div>
            <div className="update-progress-text">
              {download.state === 'error'
                ? t('下载失败：{message}', { message: download.error || '' })
                : download.state === 'done'
                  ? t('下载完成，可重启更新')
                  : download.percent !== null
                    ? t('正在下载更新… {percent}%', { percent: Math.floor(download.percent) })
                    : t('正在下载更新…')}
            </div>
          </div>
        )}
        <div className="update-actions">
          <button className="update-later" onClick={onClose} disabled={download.state === 'downloading'}>
            {t('下次提醒')}
          </button>
          {download.state === 'done' ? (
            <button className="update-download update-restart" onClick={onRestart}>
              {t('重启更新')}
            </button>
          ) : (
            <button className="update-download" onClick={onDownload} disabled={download.state === 'downloading'}>
              {download.state === 'downloading' ? t('正在更新…') : t('立即更新')}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
