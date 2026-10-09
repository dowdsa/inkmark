import { getCurrentWindow } from '@tauri-apps/api/window'
import { basename } from './paths'

interface TitlebarProps {
  filePath: string | null
  dirty: boolean
  menuOpen: boolean
  onToggleMenu: () => void
  onError: (e: unknown) => void
  onClose: () => void
}

/**
 * Typora 式标题栏（参照 resources/window.html 的 #top-titlebar，height:24px）：
 * 左 = 三条杠菜单按钮 + 12px 灰色文件名（未保存时右上角一个 *），右 = 最小化/最大化/关闭。
 * 对比 Typora：这里**没有**大纲按钮、没有源码按钮——那些在状态栏与菜单面板里。
 */
export function Titlebar({
  filePath,
  dirty,
  menuOpen,
  onToggleMenu,
  onError,
  onClose,
}: TitlebarProps) {
  const win = getCurrentWindow()
  // Typora 用 Front.json 的 "Untitled" → 「未命名」
  const name = filePath ? basename(filePath) : '未命名'

  // 窗口操作失败必须显形，否则表现为「点了没反应」
  const act = (fn: () => Promise<unknown>) => () => {
    fn().catch(onError)
  }

  return (
    <div className="titlebar stopselect" id="top-titlebar">
      {/* 拖拽层单独铺底，避免吃掉按钮的点击 */}
      <div
        className="titlebar-drag"
        data-tauri-drag-region
        onDoubleClick={act(() => win.toggleMaximize())}
      />
      <span id="w-titlebar-left">
        <span
          className={`toolbar-icon ${menuOpen ? 'active' : ''}`}
          id="w-menu-btn"
          title="菜单"
          onClick={onToggleMenu}
        >
          <span className="ty-menu-btn-area">
            <span className="ty-menu-btn-area-sub ty-menu-btn-area-sub1" />
            <span className="ty-menu-btn-area-sub ty-menu-btn-area-sub2" />
            <span className="ty-menu-btn-area-sub ty-menu-btn-area-sub3" />
          </span>
        </span>
        <span className="title-text" id="title-text" data-dirty={dirty}>
          {name}
        </span>
      </span>
      <span id="w-traffic-lights">
        <span className="btn toolbar-icon" id="w-min" title="最小化" onClick={act(() => win.minimize())}>
          <svg width="10" height="10" viewBox="0 0 10 10">
            <rect x="0" y="4.5" width="10" height="1" fill="currentColor" />
          </svg>
        </span>
        <span className="btn toolbar-icon" id="w-max" title="最大化" onClick={act(() => win.toggleMaximize())}>
          <svg width="10" height="10" viewBox="0 0 10 10">
            <rect x="0.5" y="0.5" width="9" height="9" fill="none" stroke="currentColor" />
          </svg>
        </span>
        <span className="btn toolbar-icon" id="w-close" title="关闭" onClick={onClose}>
          <svg width="10" height="10" viewBox="0 0 10 10">
            <path d="M1 1l8 8M9 1L1 9" stroke="currentColor" fill="none" />
          </svg>
        </span>
      </span>
    </div>
  )
}
