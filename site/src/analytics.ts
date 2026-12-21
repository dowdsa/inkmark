const PAGEVIEW_API = '/api/track/pageview'
const DOWNLOAD_API = '/api/track/download'

let pageviewSent = false

function send(path: string, payload: Record<string, string>) {
  const body = JSON.stringify(payload)
  try {
    if (typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([body], { type: 'application/json' })
      if (navigator.sendBeacon(path, blob)) return
    }
  } catch {
    /* 回退到 fetch keepalive */
  }
  void fetch(path, {
    method: 'POST',
    keepalive: true,
    headers: { 'Content-Type': 'application/json' },
    body,
  }).catch(() => {})
}

export function trackPageview(path: string) {
  if (pageviewSent) return
  pageviewSent = true
  const normalized = path === '/index.html' ? '/' : path
  send(PAGEVIEW_API, { path: normalized })
}

export function trackDownload(platform: string, variant: string) {
  send(DOWNLOAD_API, { platform, variant })
}
