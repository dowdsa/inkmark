const PAGEVIEW_API = '/api/track/pageview'
const DOWNLOAD_API = '/api/track/download'

let lastPageviewPath: string | null = null

function logDeliveryFailure(message: string, error?: unknown) {
  if (import.meta.env?.DEV) console.debug(`[analytics] ${message}`, error)
}

function send(path: string, payload: Record<string, string>, onFailure?: () => void): boolean {
  const body = JSON.stringify(payload)
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([body], { type: 'application/json' })
      if (navigator.sendBeacon(path, blob)) return true
    }
  } catch (error) {
    /* 回退到 fetch keepalive */
    logDeliveryFailure(`sendBeacon failed for ${path}`, error)
  }
  if (typeof fetch !== 'function') {
    logDeliveryFailure(`no fetch fallback for ${path}`)
    onFailure?.()
    return false
  }
  void fetch(path, {
    method: 'POST',
    keepalive: true,
    headers: { 'Content-Type': 'application/json' },
    body,
  }).then(
    (response) => {
      if (!response.ok) {
        logDeliveryFailure(`${path} responded ${response.status}`)
        onFailure?.()
      }
    },
    (error: unknown) => {
      logDeliveryFailure(`fetch failed for ${path}`, error)
      onFailure?.()
    },
  )
  return true
}

export function trackPageview(path: string) {
  const normalized = path === '/index.html' ? '/' : path
  if (lastPageviewPath === normalized) return
  lastPageviewPath = normalized
  const delivered = send(PAGEVIEW_API, { path: normalized }, () => {
    if (lastPageviewPath === normalized) lastPageviewPath = null
  })
  if (!delivered && lastPageviewPath === normalized) lastPageviewPath = null
}

export function trackDownload(platform: string, variant: string) {
  send(DOWNLOAD_API, { platform, variant })
}
