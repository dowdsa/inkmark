import { useEffect, useState } from 'react'
import type { ReactElement } from 'react'

/**
 * ☰ 菜单面板（参照 resources/window.html 的 #megamenu-menu-sidebar + style/megamenu.css）：
 * 240px 从左侧滑入、行高 44px、图标 + 文案、13 项含 3 条分隔线；子面板（偏好设置）从右侧推入。
 * 文案取自 locales/zh-Hans.lproj/Menu.json，未实现的功能一律禁用并标注，不做点了没反应的假按钮。
 */
const AUTOSAVE_OPTIONS: [number, string][] = [
  [0, '关闭'],
  [10_000, '每 10 秒'],
  [30_000, '每 30 秒'],
  [60_000, '每 1 分钟'],
]

const ICONS: Record<string, ReactElement> = {
  new: <path d="M3 1h6l4 4v10H3V1zm6 0v4h4" />,
  open: <path d="M1 3h5l1.5 2H15v8H1V3z" />,
  save: <path d="M2 2h10l2 2v10H2V2zm3 0v5h6V2M4 14v-5h8v5" />,
  saved: <path d="M8 1a7 7 0 100 14A7 7 0 008 1zm3.5 5L7.5 11 5 8.5" />,
  saveas: <path d="M6 2h5l2 2v3M2 6h5v8H2V6zm2 2h1m6 3v5m-2.5-2.5h5" />,
  export: <path d="M8 11V2m0 0L5 5m3-3l3 3M2 11v3h12v-3" />,
  print: <path d="M4 1h8v3H4V1zM2 4h12v6h-3v5H5V10H2V4zm3 6h6" />,
  theme: <path d="M6 1l1.4 3.1L10.5 5.5 8 7.4 8.4 11 6 9.2 3.6 11 4 7.4 1.5 5.5l3.1-1.4L6 1zm6 7l.8 1.7 1.7.8-1.7.8L12 14l-.8-1.7-1.7-.8 1.7-.8L12 8z" />,
  pref: <path d="M8 5.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5zM6.8 1h2.4l.3 1.8 1.2.7 1.7-.7 1.2 2-1.3 1.3v1.4l1.3 1.3-1.2 2-1.7-.7-1.2.7L9.2 15H6.8L6.5 13.2 5.3 12.5l-1.7.7-1.2-2 1.3-1.3v-1.4L2.4 4.8l1.2-2 1.7.7 1.2-.7L6.8 1z" />,
  about: <path d="M8 1a7 7 0 100 14A7 7 0 008 1zm0 3.2a1 1 0 110 2 1 1 0 010-2zM6.8 7h2.4v5H6.8V7z" />,
  close: <path d="M8 1.5v6M8 1.5A6.5 6.5 0 1014.5 8" />,
  back: <path d="M10 2L4 8l6 6" />,
}

function Item({
  icon,
  label,
  hint,
  active,
  disabled,
  onClick,
}: {
  icon: string
  label: string
  hint: string
  active?: boolean
  disabled?: boolean
  onClick?: () => void
}) {
  return (
    <li role="presentation">
      <a
        role="menuitem"
        className={active ? 'active' : undefined}
        title={hint}
        aria-disabled={disabled}
        onClick={disabled ? undefined : onClick}
      >
        <i className="megamenu-icon">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.2">
            {ICONS[icon]}
          </svg>
        </i>
        <span>{label}</span>
      </a>
    </li>
  )
}

export interface MegamenuProps {
  open: boolean
  dirty: boolean
  autosaveMs: number
  onSetAutosave: (ms: number) => void
  onNew: () => void
  onOpen: () => void
  onSave: () => void
  onSaveAs: () => void
  onCloseWindow: () => void
}

export function Megamenu({
  open,
  dirty,
  autosaveMs,
  onSetAutosave,
  onNew,
  onOpen,
  onSave,
  onSaveAs,
  onCloseWindow,
}: MegamenuProps) {
  const [panel, setPanel] = useState<'menu' | 'pref'>('menu')
  useEffect(() => {
    if (open) setPanel('menu')
  }, [open])

  if (!open) return null

  return (
    <div className="megamenu-menu" id="megamenu-menu-sidebar">
      <div className="megamenu-menu-header">
        {panel !== 'menu' && (
          <a className="menu-style-btn" id="megamenu-back-btn" title="返回" onClick={() => setPanel('menu')}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
              {ICONS.back}
            </svg>
          </a>
        )}
        <a id="megamenu-menu-header-title">
          <span>{panel === 'menu' ? '菜单' : '偏好设置'}</span>
        </a>
      </div>
      {panel === 'menu' ? (
        <ul className="dropdown-menu megamenu-menu-list" id="megamenu-menu-list">
          <Item icon="new" label="新建" hint="新建" onClick={onNew} />
          <Item icon="open" label="打开" hint="打开" onClick={onOpen} />
          {dirty ? (
            <Item icon="save" label="保存" hint="保存" onClick={onSave} />
          ) : (
            <Item icon="saved" label="已保存" hint="已保存" onClick={onSave} />
          )}
          <Item icon="saveas" label="另存为" hint="另存为" onClick={onSaveAs} />
          <li className="divider" />
          <Item icon="export" label="导出" hint="导出（未实现）" disabled />
          <Item icon="print" label="打印" hint="打印（未实现）" disabled />
          <li className="divider" />
          <Item icon="theme" label="主题" hint="主题（未实现）" disabled />
          <Item icon="pref" label="偏好设置" hint="偏好设置" onClick={() => setPanel('pref')} />
          <Item icon="about" label="关于" hint="关于（未实现）" disabled />
          <li className="divider" />
          <Item icon="close" label="关闭" hint="关闭" onClick={onCloseWindow} />
        </ul>
      ) : (
        <ul className="dropdown-menu megamenu-menu-list">
          <li className="megamenu-group-label">自动保存</li>
          {AUTOSAVE_OPTIONS.map(([ms, label]) => (
            <Item
              key={ms}
              icon={autosaveMs === ms ? 'saved' : 'pref'}
              label={label}
              hint={`自动保存：${label}`}
              active={autosaveMs === ms}
              onClick={() => onSetAutosave(ms)}
            />
          ))}
          <li className="divider" />
          <li className="megamenu-group-label">
            其余偏好项（外观／编辑器／导出／图片…）未实现
          </li>
        </ul>
      )}
    </div>
  )
}
