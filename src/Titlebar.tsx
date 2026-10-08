import { getCurrentWindow } from '@tauri-apps/api/window'
import { FileMenu } from './FileMenu'
import { basename } from './paths'

interface TitlebarProps {
  filePath: string | null
  dirty: boolean
  outlineVisible: boolean
  onOpen: () => void
  onNew: () => void
  onOpenPath: (path: string) => void
  onToggleOutline: () => void
  onToggleSource: () => void
  onError: (e: unknown) => void
  onClose: () => void
}

/** Typora 式无边框自绘标题栏：左菜单 / 居中文件名 / 右大纲开关 + 窗口控制 */
export function Titlebar({
  filePath,
  dirty,
  outlineVisible,
  onOpen,
  onNew,
  onOpenPath,
  onToggleOutline,
  onToggleSource,
  onError,
  onClose,
}: TitlebarProps) {
  const win = getCurrentWindow()
  const name = filePath ? basename(filePath) : '未命名文档'

  // 窗口操作失败必须显形，否则表现为「点了没反应」
  const act = (fn: () => Promise<unknown>) => () => {
    fn().catch(onError)
  }

  return (
    <header className="titlebar">
      {/* 拖拽层单独铺底，避免吃掉按钮的点击 */}
      <div
        className="titlebar-drag"
        data-tauri-drag-region
        onDoubleClick={act(() => win.toggleMaximize())}
      />
      <FileMenu
        onOpen={onOpen}
        onNew={onNew}
        onOpenPath={onOpenPath}
        outlineVisible={outlineVisible}
        onToggleOutline={onToggleOutline}
        onToggleSource={onToggleSource}
      />
      <div className="titlebar-title">
        {name}
        {dirty ? ' *' : ''}
      </div>
      <div className="titlebar-right">
        <button
          className={`titlebar-icon ${outlineVisible ? 'active' : ''}`}
          title="大纲 Ctrl+Shift+1"
          onClick={onToggleOutline}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
            <path d="M2 3h8v1.5H2V3zm0 4h12v1.5H2V7zm0 4h8v1.5H2V11z" />
          </svg>
        </button>
        <div className="win-controls">
          <button title="最小化" onClick={act(() => win.minimize())}>
            <svg width="10" height="10" viewBox="0 0 10 10">
              <rect x="0" y="4.5" width="10" height="1" fill="currentColor" />
            </svg>
          </button>
          <button title="最大化" onClick={act(() => win.toggleMaximize())}>
            <svg width="10" height="10" viewBox="0 0 10 10">
              <rect x="0.5" y="0.5" width="9" height="9" fill="none" stroke="currentColor" />
            </svg>
          </button>
          <button className="close" title="关闭" onClick={onClose}>
            <svg width="10" height="10" viewBox="0 0 10 10">
              <path d="M1 1l8 8M9 1L1 9" stroke="currentColor" fill="none" />
            </svg>
          </button>
        </div>
      </div>
    </header>
  )
}
