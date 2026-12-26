import { getCurrentWebview } from '@tauri-apps/api/webview'

/**
 * 缩放（视图 → 放大 / 缩小 / 实际大小）。
 * 用 webview 自己的 zoom（等价于浏览器缩放，和 Typora 的做法一致），
 * **不是**给 #write 加 font-size —— 那样只会缩放正文、外壳不跟着动。
 */
const ZOOM_KEY = 'inkmark.zoom'
const STEPS = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3]
const MIN_ZOOM = STEPS[0]
const MAX_ZOOM = STEPS[STEPS.length - 1]

function clamp(z: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z))
}

function loadZoom(): number {
  try {
    const saved = Number(localStorage.getItem(ZOOM_KEY))
    return Number.isFinite(saved) && saved > 0 ? clamp(saved) : 1
  } catch {
    return 1
  }
}

function persistZoom(z: number): void {
  try {
    localStorage.setItem(ZOOM_KEY, String(z))
  } catch (err) {
    console.warn('failed to persist zoom', err)
  }
}

function applyZoom(z: number): void {
  void getCurrentWebview()
    .setZoom(z)
    .catch((err) => console.warn('setZoom failed', err))
}

let current = loadZoom()

function apply(z: number): void {
  current = clamp(z)
  persistZoom(current)
  applyZoom(current)
}

export function zoomIn(): void {
  apply(STEPS.find((s) => s > current + 0.001) ?? MAX_ZOOM)
}

export function zoomOut(): void {
  let next = MIN_ZOOM
  for (let i = STEPS.length - 1; i >= 0; i--) {
    if (STEPS[i] < current - 0.001) {
      next = STEPS[i]
      break
    }
  }
  apply(next)
}

export function zoomReset(): void {
  apply(1)
}

/** 启动时把上次的缩放应用上 */
export function initZoom(): void {
  applyZoom(current)
}
