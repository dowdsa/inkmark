import { basename } from './paths'

/**
 * 标签页条（Typora 的多标签）：只在多于一个标签时显示。
 * 点标题切换、中键或 ✕ 关闭、末尾 ＋ 新建。脏标签标题后带 ●（Typora 是圆点）。
 */
export interface TabInfo {
  id: number
  path: string | null
  dirty: boolean
}

interface TabbarProps {
  tabs: TabInfo[]
  activeId: number
  onSwitch: (id: number) => void
  onClose: (id: number) => void
  onNew: () => void
}

export function Tabbar({ tabs, activeId, onSwitch, onClose, onNew }: TabbarProps) {
  return (
    <div className="tab-strip" id="tab-strip">
      {tabs.map((t) => (
        <div
          key={t.id}
          className={`tab-item ${t.id === activeId ? 'active' : ''}`}
          title={t.path ?? '未命名'}
          onClick={() => onSwitch(t.id)}
          onAuxClick={(e) => {
            if (e.button === 1) onClose(t.id) // 中键关闭（同 Typora/浏览器）
          }}
        >
          <span className="tab-item-title">
            {t.path ? basename(t.path) : '未命名'}
            {t.dirty ? ' ●' : ''}
          </span>
          <span
            className="tab-item-close"
            title="关闭"
            onClick={(e) => {
              e.stopPropagation()
              onClose(t.id)
            }}
          >
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.3">
              <path d="M1 1l8 8M9 1L1 9" />
            </svg>
          </span>
        </div>
      ))}
      <span className="tab-item tab-new" title="新建标签页" onClick={onNew}>
        <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
          <path d="M8 3v10M3 8h10" />
        </svg>
      </span>
    </div>
  )
}
