/**
 * 块级懒渲染观察器：重内容块（块级公式、图表）只在靠近视口时才加载/渲染 DOM。
 * 所有块共用一个 IntersectionObserver，避免每块一个观察器的开销；无 IO 环境立即触发。
 * 另外提供 `flushLazyBlocks()`：导出/打印前强制触发所有仍在等待的块（打印不会触发 IntersectionObserver）。
 */
type LazyCallback = (visible: boolean) => void

let sharedObserver: IntersectionObserver | null = null
const callbacks = new WeakMap<Element, LazyCallback>()
const pending = new Set<Element>()

function getObserver(): IntersectionObserver | null {
  if (typeof IntersectionObserver === 'undefined') return null
  if (!sharedObserver) {
    sharedObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const cb = callbacks.get(entry.target)
          if (cb) cb(entry.isIntersecting)
        }
      },
      { rootMargin: '400px' },
    )
  }
  return sharedObserver
}

/** 观察一个块元素；可见性变化时回调。返回停止观察函数 */
export function observeLazyBlock(el: Element, cb: LazyCallback): () => void {
  const observer = getObserver()
  if (!observer) {
    cb(true)
    return () => {}
  }
  callbacks.set(el, cb)
  pending.add(el)
  observer.observe(el)
  return () => {
    pending.delete(el)
    callbacks.delete(el)
    observer.unobserve(el)
  }
}

/**
 * 强制触发所有仍在等待可见的懒渲染块（同步调用回调；回调里会启动异步渲染）。
 * 之后用方等各块渲染完成（见 syntaxExtensions.ts 的 flushLazyRenders）。
 */
export function flushLazyBlocks(): void {
  for (const el of [...pending]) {
    const cb = callbacks.get(el)
    pending.delete(el)
    if (cb) cb(true)
  }
}
