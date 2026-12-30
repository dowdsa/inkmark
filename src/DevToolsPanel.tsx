import { useEffect, useRef } from 'react'

/**
 * 左侧边栏里的开发者工具（Eruda：Console / Elements / Network / Sources / Resources / Info / Settings）。
 *
 * 为什么不用 WebView 原生 DevTools：wry/WebView2 的 `open_devtools()` 只能弹独立窗口
 * （Windows WebView2 的 `OpenDevToolsWindow` 不支持停靠回宿主窗口，微软已明确不做该功能，
 * WebKitGTK 的 inspector.show() 也是独立窗口），所以「左侧边栏」用可嵌入 DOM 的 Eruda 实现。
 * 动态 import：只在打开侧栏这个 tab 时加载约 150KB gzip 的脚本，不影响首屏启动。
 */
export function DevToolsPanel() {
  const hostRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    let disposed = false
    let erudaInstance: { destroy: () => void } | null = null
    void import('eruda').then(({ default: eruda }) => {
      if (disposed) return
      // eruda 会把传入的 container 直接改成 #eruda（内部样式与全屏定位靠它），
      // 所以给一个自己创建的子节点，避免它改动 React 管理的 DOM 属性/节点
      const mount = document.createElement('div')
      host.appendChild(mount)
      eruda.init({
        container: mount,
        tool: ['console', 'elements', 'network', 'sources', 'resources', 'info'],
        useShadowDom: false,
        autoScale: false,
        inline: true,
        defaults: { theme: isDarkSurface() ? 'Dark' : 'Light', transparency: 1 },
      })
      eruda.show()
      erudaInstance = eruda
    })
    return () => {
      disposed = true
      if (erudaInstance) {
        try {
          erudaInstance.destroy()
        } catch {
          /* 忽略销毁期异常 */
        }
        erudaInstance = null
      }
      host.replaceChildren()
    }
  }, [])

  return <div id="devtools-panel" className="inkmark-devtools-host" ref={hostRef} />
}

/** 用画布底色判断当前主题深浅（内置/用户主题都跟着 --canvas-bg 走） */
function isDarkSurface(): boolean {
  const raw = getComputedStyle(document.documentElement).getPropertyValue('--canvas-bg').trim()
  let r = 255
  let g = 255
  let b = 255
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(raw)
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].replace(/./g, (c) => c + c) : hex[1]
    r = parseInt(h.slice(0, 2), 16)
    g = parseInt(h.slice(2, 4), 16)
    b = parseInt(h.slice(4, 6), 16)
  } else {
    const rgb = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/.exec(raw)
    if (rgb) {
      r = Number(rgb[1])
      g = Number(rgb[2])
      b = Number(rgb[3])
    }
  }
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128
}
