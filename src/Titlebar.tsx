import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { MouseEvent as ReactMouseEvent } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { createPortal } from 'react-dom'
import { basename } from './paths'
import { useI18n } from './i18n'
import {
  MENU_KEYS,
  MENU_LABELS,
  buildMenu,
  type MenuCheckState,
  type MenuEntry,
  type MenuKey,
} from './menus'

/**
 * 顶部两行（2026-12-24 用户要求）：
 *   ① 功能导航栏 `.app-navbar`：把原生菜单的七个顶层项平铺成文字按钮；点开的**下拉菜单是自绘的**
 *      （src/menus.ts 镜像 menu.rs 的结构/id，风格跟随 UI 的卡片/圆角/配色；选中的菜单项仍走
 *      App 的 onMenu(id)，与原生菜单事件同一个入口）。右侧是查找、源代码开关和窗口控制。
 *   ② 打开的文件导航 `.app-tabbar`：文档标签胶囊 + 新建；放在正文卡片上方（与侧栏「文件/大纲」齐平）。
 * 两行都用画布背景色（--canvas-bg）；拖拽/双击最大化交给 Tauri 注入的 data-tauri-drag-region。
 */
export interface TabInfo {
  id: number
  path: string | null
  dirty: boolean
}

interface TitlebarProps {
  tabs: TabInfo[]
  activeId: number
  onSwitch: (id: number) => void
  onClose: (id: number) => void
  onNew: () => void
  sourceMode: boolean
  /** 查找面板是否打开：顶部搜索按钮再点一次就关掉 */
  searchOpen: boolean
  /** 下拉菜单的状态（勾选 / 禁用 / 主题列表 / 最近文件） */
  menuState: MenuCheckState
  /** 菜单动作（复用 App 的 onMenu：'find' / 'toggle-source' / 'save' …） */
  onMenu: (id: string) => void
  /** 前端先 freshMarkdown 再决定弹不弹确认（同 Alt+F4 的关窗路径），不能直接 win.close() */
  onRequestClose: () => void
  onError: (e: unknown) => void
}

/** 文件图标（标签页里那个小文档） */
function TabFileIcon() {
  return (
    <svg className="tab-item-file" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.2 1.8h6l3.6 3.6v8.8H3.2V1.8z" />
      <path d="M9.2 1.8v3.6h3.6" />
    </svg>
  )
}

/** 子菜单挂到 body，避免被主菜单的纵向滚动裁剪；同时按视口边界夹住位置 */
function SubmenuPanel({
  path,
  items,
  openSub,
  setOpenSub,
  onPick,
  rootPath,
  onKeyDown,
}: {
  path: string
  items: MenuEntry[]
  openSub: string | null
  setOpenSub: (key: string | null) => void
  onPick: (id: string) => void
  rootPath: string
  onKeyDown?: (event: React.KeyboardEvent<HTMLDivElement>) => void
}) {
  const ref = useRef<HTMLDivElement | null>(null)
  const [pos, setPos] = useState({ left: -9999, top: -9999 })

  useLayoutEffect(() => {
    const place = () => {
      const trigger = document.querySelector<HTMLElement>(`button[data-menu-path="${path}"]`)
      const panel = ref.current
      if (!trigger || !panel) return
      const rect = trigger.getBoundingClientRect()
      const width = panel.offsetWidth || 220
      const height = panel.offsetHeight || 200
      let left = rect.right + 4
      if (left + width > window.innerWidth - 8) left = Math.max(8, rect.left - width - 4)
      let top = rect.top - 6
      if (top + height > window.innerHeight - 8) top = window.innerHeight - 8 - height
      top = Math.max(8, Math.min(top, Math.max(8, window.innerHeight - 8)))
      setPos((prev) => (prev.left === left && prev.top === top ? prev : { left, top }))
    }
    place()
    const raf = requestAnimationFrame(place)
    const popup = document.querySelector<HTMLElement>('.menu-popup-scroll')
    const popupRoot = document.getElementById('menu-popup')
    window.addEventListener('resize', place)
    popup?.addEventListener('scroll', place, { passive: true })
    // 主菜单有 120ms 打开动画（translateY -3px）：动画结束位置变了，再量一次修正
    let animTimer: number | null = null
    const onAnimEnd = () => place()
    popupRoot?.addEventListener('animationend', onAnimEnd)
    animTimer = window.setTimeout(place, 160)
    return () => {
      cancelAnimationFrame(raf)
      if (animTimer !== null) window.clearTimeout(animTimer)
      popupRoot?.removeEventListener('animationend', onAnimEnd)
      window.removeEventListener('resize', place)
      popup?.removeEventListener('scroll', place)
    }
  }, [path])

  return createPortal(
    <div
      ref={ref}
      className="menu-subpanel menu-subpanel-portal"
      data-subpanel-path={path}
      style={{ left: pos.left, top: pos.top }}
      role="menu"
      onMouseDown={(e) => e.stopPropagation()}
      onKeyDown={onKeyDown}
    >
      <MenuList
        items={items}
        openSub={openSub}
        setOpenSub={setOpenSub}
        onPick={onPick}
        pathPrefix={path}
        rootPath={rootPath}
        onKeyDown={onKeyDown}
      />
    </div>,
    document.body,
  )
}

/** 一级/二级菜单列表（自绘弹层里的条目；子菜单展开在右侧） */
function MenuList({
  items,
  openSub,
  setOpenSub,
  onPick,
  pathPrefix,
  rootPath,
  onKeyDown,
}: {
  items: MenuEntry[]
  openSub: string | null
  setOpenSub: (key: string | null) => void
  onPick: (id: string) => void
  pathPrefix: string
  rootPath: string
  onKeyDown?: (event: React.KeyboardEvent<HTMLDivElement>) => void
}) {
  return (
    <ul className="menu-list" role="none">
      {items.map((it, i) => {
        const path = `${pathPrefix}/${i}`
        if (it.kind === 'sep') return <li key={path} className="menu-sep" role="separator" />
        if (it.kind === 'submenu') {
          const open = openSub === path || (openSub?.startsWith(path + '/') ?? false)
          return (
            <li
              key={path}
              className={`menu-li menu-li-sub ${open ? 'open' : ''}`}
              onMouseEnter={() => setOpenSub(path)}
            >
              <button
                type="button"
                className="menu-item"
                role="menuitem"
                aria-haspopup="menu"
                aria-expanded={open}
                data-menu-path={path}
                onClick={() => setOpenSub(open ? null : path)}
              >
                <span className="menu-check" aria-hidden="true" />
                <span className="menu-label">{it.label}</span>
                <span className="menu-arrow" aria-hidden="true">
                  ›
                </span>
              </button>
              {open && (
                <SubmenuPanel
                  path={path}
                  items={it.items}
                  openSub={openSub}
                  setOpenSub={setOpenSub}
                  onPick={onPick}
                  rootPath={rootPath}
                  onKeyDown={onKeyDown}
                />
              )}
            </li>
          )
        }
        return (
          <li key={path} className="menu-li" role="none">
            <button
              type="button"
              className={`menu-item ${it.disabled ? 'disabled' : ''} ${it.checked ? 'checked' : ''}`}
              role={it.checked !== undefined ? 'menuitemcheckbox' : 'menuitem'}
              aria-checked={it.checked}
              disabled={it.disabled}
              onMouseEnter={() => {
                // 只在鼠标进入「本级」普通条目时关本级子菜单；进入已展开子面板里的条目必须保持它开着
                if (openSub && openSub.startsWith(pathPrefix + '/')) {
                  setOpenSub(pathPrefix === rootPath ? null : pathPrefix)
                }
              }}
              onClick={() => {
                if (!it.disabled && it.id) onPick(it.id)
              }}
            >
              <span className="menu-check" aria-hidden="true">
                {it.checked ? '✓' : ''}
              </span>
              <span className="menu-label">{it.label}</span>
              {it.accel && <span className="menu-accel">{it.accel}</span>}
            </button>
          </li>
        )
      })}
    </ul>
  )
}

export function Titlebar({
  tabs,
  activeId,
  onSwitch,
  onClose,
  onNew,
  sourceMode,
  searchOpen,
  menuState,
  onMenu,
  onRequestClose,
  onError,
}: TitlebarProps) {
  const { t } = useI18n()
  const [maximized, setMaximized] = useState(false)
  // 自绘下拉菜单：哪个顶层菜单开着 + 面板左缘位置 + 展开的子菜单路径
  const [openNav, setOpenNav] = useState<MenuKey | null>(null)
  const [navX, setNavX] = useState(0)
  const [openSub, setOpenSub] = useState<string | null>(null)
  const popupRef = useRef<HTMLDivElement | null>(null)
  const popupScrollRef = useRef<HTMLDivElement | null>(null)
  const [scrollArrows, setScrollArrows] = useState({ up: false, down: false })
  const holdTimerRef = useRef<number | null>(null)
  const holdDelayRef = useRef<number | null>(null)
  const closeMenu = useCallback(() => {
    setOpenNav(null)
    setOpenSub(null)
  }, [])

  const updateScrollArrows = useCallback(() => {
    const el = popupScrollRef.current
    if (!el) return
    const up = el.scrollTop > 1
    const down = el.scrollTop + el.clientHeight < el.scrollHeight - 1
    setScrollArrows((prev) => (prev.up === up && prev.down === down ? prev : { up, down }))
  }, [])

  const stopHoldScroll = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearInterval(holdTimerRef.current)
      holdTimerRef.current = null
    }
    if (holdDelayRef.current !== null) {
      window.clearTimeout(holdDelayRef.current)
      holdDelayRef.current = null
    }
  }, [])

  const scrollMenuBy = useCallback((direction: 1 | -1, smooth = true) => {
    setOpenSub(null)
    const el = popupScrollRef.current
    if (!el) return
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    const step = Math.max(60, Math.round(el.clientHeight * 0.45))
    if (smooth && !reduce) el.scrollBy({ top: direction * step, behavior: 'smooth' })
    else el.scrollTop += direction * step
    updateScrollArrows()
  }, [updateScrollArrows])

  const startHoldScroll = useCallback((direction: 1 | -1) => {
    setOpenSub(null)
    const el = popupScrollRef.current
    if (!el) return
    stopHoldScroll()
    const step = Math.max(64, Math.round(el.clientHeight * 0.35))
    el.scrollTop += direction * step
    updateScrollArrows()
    holdDelayRef.current = window.setTimeout(() => {
      holdTimerRef.current = window.setInterval(() => {
        const node = popupScrollRef.current
        if (!node) return
        const before = node.scrollTop
        node.scrollTop += direction * 18
        updateScrollArrows()
        // 滚到顶/底后停止长按滚动，避免 interval 空转
        if (node.scrollTop === before) stopHoldScroll()
      }, 60)
    }, 320)
  }, [stopHoldScroll, updateScrollArrows])

  useEffect(() => () => stopHoldScroll(), [stopHoldScroll])
  // 菜单关闭时也停掉长按滚动 interval（closeMenu 不卸载组件，否则 interval 会继续空转/下次偷偷滚）
  useEffect(() => {
    if (!openNav) stopHoldScroll()
  }, [openNav, stopHoldScroll])

  useEffect(() => {
    const win = getCurrentWindow()
    let alive = true
    let raf = 0
    const sync = () => {
      win
        .isMaximized()
        .then((v) => {
          if (alive) setMaximized(Boolean(v))
        })
        .catch(() => {})
    }
    // 拖拽缩放时 resize 事件很密：每帧最多查一次 IPC，只在最大/还原状态真正变化时更新
    const scheduleSync = () => {
      if (raf) return
      raf = window.requestAnimationFrame(() => {
        raf = 0
        if (alive) sync()
      })
    }
    sync()
    const un = win.onResized(scheduleSync).catch(() => null)
    return () => {
      alive = false
      if (raf) window.cancelAnimationFrame(raf)
      void un.then((f) => f?.()).catch(() => {})
    }
  }, [])

  // 弹出后把焦点给第一个可用菜单项；切换菜单时回到顶部并刷新滚动箭头
  useEffect(() => {
    if (!openNav) return
    const scroll = popupScrollRef.current
    if (scroll) scroll.scrollTop = 0
    updateScrollArrows()
    const first = popupRef.current?.querySelector<HTMLButtonElement>('button.menu-item:not(:disabled)')
    first?.focus()
  }, [openNav, updateScrollArrows])

  // 窗口缩放或内容高度变化后重新判断箭头是否显示
  useLayoutEffect(() => {
    if (!openNav) return
    const raf = requestAnimationFrame(updateScrollArrows)
    const onResize = () => updateScrollArrows()
    window.addEventListener('resize', onResize)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', onResize)
    }
  }, [openNav, openSub, menuState, updateScrollArrows])

  // 弹层挂载/子菜单变化后测量宽度并夹在窗口内，窗口改尺寸时重新定位
  useLayoutEffect(() => {
    if (!openNav) return
    const reposition = () => {
      const popup = popupRef.current
      const trigger = document.getElementById(`menu-${openNav}`)
      if (!popup || !trigger) return
      const maxLeft = Math.max(0, window.innerWidth - popup.offsetWidth)
      const triggerLeft = trigger.getBoundingClientRect().left
      const next = Math.round(Math.min(Math.max(0, Number.isFinite(triggerLeft) ? triggerLeft : 0), maxLeft))
      if (!Number.isFinite(next)) return
      setNavX((prev) => (prev === next ? prev : next))
    }
    reposition()
    window.addEventListener('resize', reposition)
    return () => window.removeEventListener('resize', reposition)
  }, [openNav, openSub])

  // Esc 关菜单（焦点还给触发按钮）；窗口失焦也关
  useEffect(() => {
    if (!openNav) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        const trigger = document.getElementById(`menu-${openNav}`)
        closeMenu()
        trigger?.focus()
      }
    }
    const onBlur = () => closeMenu()
    document.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', onBlur)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      window.removeEventListener('blur', onBlur)
    }
  }, [openNav, closeMenu])

  // 点菜单外关闭：监听 pointerdown 而不是铺一层遮罩拦截点击——
  // 遮罩会把其他导航项/标签/正文的第一下点击吃掉（要先关菜单，第二下才生效）。
  // 导航项本身不在这里关，交给它的 onClick 无缝切换/关闭当前菜单。
  useEffect(() => {
    if (!openNav) return
    const onOutsidePointerDown = (e: PointerEvent) => {
      const target = e.target
      if (!(target instanceof Node)) return
      if (popupRef.current?.contains(target)) return
      if (target instanceof Element && target.closest('.menu-subpanel')) return
      if (target instanceof Element && target.closest('.menu-nav-item')) return
      closeMenu()
    }
    document.addEventListener('pointerdown', onOutsidePointerDown, true)
    return () => document.removeEventListener('pointerdown', onOutsidePointerDown, true)
  }, [openNav, closeMenu])

  const act = (fn: () => Promise<unknown>) => () => {
    fn().catch(onError)
  }
  const toggleMaximize = () => {
    const win = getCurrentWindow()
    win
      .toggleMaximize()
      .then(() => win.isMaximized())
      .then((v) => setMaximized(Boolean(v)))
      .catch(onError)
  }
  const openMenuAt = (name: MenuKey, el: HTMLElement | null) => {
    if (el) setNavX(Math.round(el.getBoundingClientRect().left))
    setOpenNav(name)
    setOpenSub(null)
  }
  const toggleNav = (name: MenuKey, e: ReactMouseEvent<HTMLButtonElement>) => {
    if (openNav === name) {
      closeMenu()
      return
    }
    openMenuAt(name, e.currentTarget)
  }
  const pickMenu = (id: string) => {
    closeMenu()
    onMenu(id)
  }
  const switchTopMenu = (delta: number) => {
    if (!openNav) return
    const idx = MENU_KEYS.indexOf(openNav)
    if (idx < 0) return
    const nextId = MENU_KEYS[(idx + delta + MENU_KEYS.length) % MENU_KEYS.length]
    openMenuAt(nextId, document.getElementById(`menu-${nextId}`))
  }
  const focusFirstInSubmenu = (path: string) => {
    const panel = document.querySelector<HTMLElement>(`.menu-subpanel[data-subpanel-path="${path}"]`)
    const first = panel?.querySelector<HTMLButtonElement>('button.menu-item:not(:disabled)')
    first?.focus()
  }
  const onPopupKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const current = document.activeElement as HTMLElement | null
    // 按焦点所在面板分别收集同级菜单项：主菜单和 portal 子菜单各自独立循环，不能混成一个数组
    const inSubpanel = current?.closest('.menu-subpanel-portal') ?? null
    const scopeRoot: ParentNode = inSubpanel ?? popupRef.current ?? document
    const items = Array.from(scopeRoot.querySelectorAll<HTMLButtonElement>('button.menu-item:not(:disabled)'))
    if (items.length === 0) return
    const currentIndex = current ? items.indexOf(current as HTMLButtonElement) : -1
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Home') {
        items[0]?.focus()
        return
      }
      if (e.key === 'End') {
        items[items.length - 1]?.focus()
        return
      }
      const step = e.key === 'ArrowDown' ? 1 : -1
      const nextIndex = currentIndex < 0 ? (step === 1 ? 0 : items.length - 1) : (currentIndex + step + items.length) % items.length
      items[nextIndex]?.focus()
      return
    }
    if (e.key === 'ArrowRight') {
      e.preventDefault()
      e.stopPropagation()
      const path = current?.dataset.menuPath
      if (!path) {
        switchTopMenu(1)
        return
      }
      setOpenSub(path)
      requestAnimationFrame(() => focusFirstInSubmenu(path))
      return
    }
    if (e.key === 'ArrowLeft') {
      e.preventDefault()
      e.stopPropagation()
      const subpanel = current?.closest<HTMLElement>('.menu-subpanel')
      if (!subpanel) {
        switchTopMenu(-1)
        return
      }
      const subPath = subpanel.dataset.subpanelPath
      const trigger = subPath
        ? document.querySelector<HTMLButtonElement>(`button[data-menu-path="${subPath}"]`)
        : null
      if (!trigger) return
      const triggerPath = trigger.dataset.menuPath
      if (triggerPath) {
        const parentPath = triggerPath.slice(0, triggerPath.lastIndexOf('/'))
        setOpenSub(parentPath === openNav ? null : parentPath)
      }
      trigger.focus()
    }
  }

  return (
    <>
      <header className="app-navbar stopselect" id="app-navbar" data-tauri-drag-region>
        <nav className="menu-nav" role="menubar" aria-label={t('应用菜单')}>
          {MENU_KEYS.map((id) => (
            <button
              key={id}
              type="button"
              className={`menu-nav-item ${openNav === id ? 'open' : ''}`}
              id={`menu-${id}`}
              data-menu={id}
              role="menuitem"
              aria-haspopup="menu"
              aria-expanded={openNav === id}
              onClick={(e) => toggleNav(id, e)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault()
                  openMenuAt(id, e.currentTarget)
                  return
                }
                if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
                e.preventDefault()
                const btns = Array.from(e.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('button.menu-nav-item') ?? [])
                const idx = btns.indexOf(e.currentTarget)
                if (idx < 0 || btns.length === 0) return
                const next = btns[(idx + (e.key === 'ArrowRight' ? 1 : -1) + btns.length) % btns.length]
                next.focus()
                if (openNav) {
                  const nextId = next.dataset.menu as MenuKey | undefined
                  if (nextId) openMenuAt(nextId, next)
                }
              }}
            >
              {t(MENU_LABELS[id])}
            </button>
          ))}
        </nav>
        <div className="nav-right" data-tauri-drag-region>
          <button
            type="button"
            className={`tb-btn ${searchOpen ? 'on' : ''}`}
            id="tb-search"
            title={searchOpen ? t('关闭查找（Esc）') : t('查找（Ctrl+F）')}
            aria-label={searchOpen ? t('关闭查找') : t('查找')}
            aria-pressed={searchOpen}
            onClick={() => onMenu(searchOpen ? 'close-find' : 'find')}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
              <circle cx="7" cy="7" r="4.4" />
              <path d="M10.4 10.4L13.6 13.6" />
            </svg>
          </button>
          <button
            type="button"
            className={`tb-btn ${sourceMode ? 'on' : ''}`}
            id="tb-source"
            title={t('源代码模式（Ctrl+/）')}
            aria-label={t('源代码模式')}
            aria-pressed={sourceMode}
            onClick={() => onMenu('toggle-source')}
          >
            <svg width="17" height="17" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round">
              <path d="M5.2 4.4L1.8 8l3.4 3.6M10.8 4.4L14.2 8l-3.4 3.6M9.3 3l-2.6 10" />
            </svg>
          </button>
          <div className="tb-window-controls">
            <button type="button" className="tb-win-btn" id="tb-min" title={t('最小化')} aria-label={t('最小化')} onClick={act(() => getCurrentWindow().minimize())}>
              <svg width="11" height="11" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1">
                <path d="M0.5 5.5h9" />
              </svg>
            </button>
            <button
              type="button"
              className="tb-win-btn"
              id="tb-max"
              title={maximized ? t('向下还原') : t('最大化')}
              aria-label={maximized ? t('向下还原') : t('最大化')}
              onClick={toggleMaximize}
            >
              {maximized ? (
                <svg width="11" height="11" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1">
                  <rect x="0.5" y="2.5" width="7" height="7" />
                  <path d="M2.5 2.5V0.5h7v7h-2" />
                </svg>
              ) : (
                <svg width="11" height="11" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1">
                  <rect x="0.5" y="0.5" width="9" height="9" />
                </svg>
              )}
            </button>
            <button type="button" className="tb-win-btn tb-close" id="tb-close" title={t('关闭')} aria-label={t('关闭')} onClick={onRequestClose}>
              <svg width="11" height="11" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round">
                <path d="M0.7 0.7l8.6 8.6M9.3 0.7L0.7 9.3" />
              </svg>
            </button>
          </div>
        </div>
      </header>

      <div className="app-tabbar stopselect" id="app-tabbar" data-tauri-drag-region>
        <div className="tab-strip" id="tab-strip" role="tablist" data-tauri-drag-region>
          {tabs.map((tab) => (
            <div
              key={tab.id}
              data-tab-id={tab.id}
              className={`tab-item ${tab.id === activeId ? 'active' : ''}`}
              role="tab"
              aria-selected={tab.id === activeId}
              tabIndex={tab.id === activeId ? 0 : -1}
              title={tab.path ?? t('未命名')}
              onClick={() => onSwitch(tab.id)}
              onAuxClick={(e) => {
                if (e.button === 1) onClose(tab.id) // 中键关闭
              }}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onSwitch(tab.id)
                  return
                }
                if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
                e.preventDefault()
                const idx = tabs.findIndex((x) => x.id === tab.id)
                if (idx < 0) return
                const next = tabs[(idx + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length]
                if (!next) return
                onSwitch(next.id)
                requestAnimationFrame(() => {
                  document.querySelector<HTMLElement>(`[data-tab-id="${next.id}"]`)?.focus()
                })
              }}
            >
              <TabFileIcon />
              <span className="tab-item-title">
                {tab.path ? basename(tab.path) : t('未命名')}
                {tab.dirty ? ' ●' : ''}
              </span>
              <button
                type="button"
                className="tab-item-close"
                title={t('关闭')}
                aria-label={t('关闭')}
                style={{ border: 0, background: 'transparent', padding: 0, cursor: 'pointer' }}
                onClick={(e) => {
                  e.stopPropagation()
                  onClose(tab.id)
                }}
              >
                <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round">
                  <path d="M1.2 1.2l7.6 7.6M8.8 1.2L1.2 8.8" />
                </svg>
              </button>
            </div>
          ))}
          <button type="button" className="tab-item tab-new" title={t('新建标签页')} aria-label={t('新建标签页')} onClick={onNew}>
            <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
              <path d="M8 3.2v9.6M3.2 8h9.6" />
            </svg>
          </button>
        </div>
      </div>

      {openNav && (
        <div
          ref={popupRef}
          className="menu-popup stopselect"
          id="menu-popup"
          role="menu"
          data-menu={openNav}
          style={{ left: navX, top: 'var(--navbar-h)' }}
          onMouseDown={(e) => e.stopPropagation()}
          onKeyDown={onPopupKeyDown}
        >
          {scrollArrows.up && (
            <button
              type="button"
              className="menu-scroll-arrow top"
              aria-label={t('向上滚动菜单')}
              title={t('向上滚动菜单')}
              onPointerDown={(e) => {
                if (e.button !== 0) return
                e.preventDefault()
                startHoldScroll(-1)
              }}
              onPointerUp={stopHoldScroll}
              onPointerLeave={stopHoldScroll}
              onPointerCancel={stopHoldScroll}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  scrollMenuBy(-1)
                }
              }}
            >
              <svg viewBox="0 0 12 12" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M2.5 7.5 6 4l3.5 3.5" />
              </svg>
            </button>
          )}
          <div
            ref={popupScrollRef}
            className="menu-popup-scroll"
            onScroll={updateScrollArrows}
            onWheel={() => {
              // 滚轮滚动主菜单时收起二级菜单：否则触发项滚出可视区后子菜单浮层会钉在视口顶部盖住导航栏
              if (openSub) setOpenSub(null)
              updateScrollArrows()
            }}
          >
            <MenuList
              items={buildMenu(openNav, menuState)}
              openSub={openSub}
              setOpenSub={setOpenSub}
              onPick={pickMenu}
              pathPrefix={openNav}
              rootPath={openNav}
              onKeyDown={onPopupKeyDown}
            />
          </div>
          {scrollArrows.down && (
            <button
              type="button"
              className="menu-scroll-arrow bottom"
              aria-label={t('向下滚动菜单')}
              title={t('向下滚动菜单')}
              onPointerDown={(e) => {
                if (e.button !== 0) return
                e.preventDefault()
                startHoldScroll(1)
              }}
              onPointerUp={stopHoldScroll}
              onPointerLeave={stopHoldScroll}
              onPointerCancel={stopHoldScroll}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  scrollMenuBy(1)
                }
              }}
            >
              <svg viewBox="0 0 12 12" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M2.5 4.5 6 8l3.5-3.5" />
              </svg>
            </button>
          )}
        </div>
      )}
    </>
  )
}
