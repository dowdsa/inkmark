import type { Theme } from './theme.ts'
import { basename } from './paths.ts'
import { t } from './i18n.ts'
import { editorAccel } from './shortcuts.ts'

/**
 * 顶部功能导航栏的自绘下拉菜单（2026-12-24：菜单风格跟随 UI，不再弹系统原生菜单）。
 *
 * 结构 / 文案 / 菜单项 id 都镜像 src-tauri/src/menu.rs（那份仍是加速键、键盘导航与 update_menu
 * 勾选同步的来源；**改菜单项时两边一起改**）。编辑器菜单的加速键文案取自 src/shortcuts.ts
 * 的同一张表，避免菜单提示与键盘兜底表漂移。点菜单项最终都走 App 的 onMenu(id)，
 * 与原生菜单事件是同一个分发入口。
 */

export type MenuKey = 'file' | 'edit' | 'paragraph' | 'format' | 'view' | 'theme' | 'help'

export const MENU_KEYS: MenuKey[] = ['file', 'edit', 'paragraph', 'format', 'view', 'theme', 'help']

/** 顶层菜单文字（取自 Menu.json 的菜单名，不带 & 助记符） */
export const MENU_LABELS: Record<MenuKey, string> = {
  file: '文件',
  edit: '编辑',
  paragraph: '段落',
  format: '格式',
  view: '视图',
  theme: '主题',
  help: '帮助',
}

export interface MenuCheckState {
  canEdit: boolean
  themeId: string
  themes: Theme[]
  sidebarVisible: boolean
  sidebarTab: 'files' | 'outline'
  sourceMode: boolean
  splitMode: boolean
  focusMode: boolean
  typewriterMode: boolean
  recentFiles: string[]
}

export type MenuEntry =
  | { kind: 'sep' }
  | { kind: 'submenu'; label: string; items: MenuEntry[] }
  | {
      kind: 'item'
      id: string
      label: string
      accel?: string
      disabled?: boolean
      checked?: boolean
    }

const item = (id: string, label: string, accel?: string, disabled = false, checked?: boolean): MenuEntry => ({
  kind: 'item',
  id,
  label,
  accel,
  disabled,
  checked,
})
const sep: MenuEntry = { kind: 'sep' }

/** 构建某个顶层菜单的条目（每次打开时按当前状态现算，勾选/禁用/最近文件/主题都跟状态走） */
export function buildMenu(key: MenuKey, s: MenuCheckState): MenuEntry[] {
  const editable = s.canEdit
  switch (key) {
    case 'file': {
      const recent: MenuEntry[] = s.recentFiles.length
        ? s.recentFiles.map((p) => item(`recent:${p}`, basename(p)))
        : [item('', t('（空）'), undefined, true)]
      return [
        item('new', t('新建'), 'Ctrl+N'),
        item('open', t('打开…'), 'Ctrl+O'),
        item('open-folder', t('打开文件夹'), 'Ctrl+Shift+O'),
        item('open-quickly', t('快速打开…'), 'Ctrl+P'),
        {
          kind: 'submenu',
          label: t('导入'),
          items: [
            item('import-docx', t('Word (.docx)…')),
            item('import-latex', t('LaTeX (.tex)…')),
            item('import-html', t('HTML…')),
            item('import-epub', t('EPUB…')),
          ],
        },
        sep,
        { kind: 'submenu', label: t('最近使用的文件'), items: recent },
        sep,
        item('save', t('保存'), 'Ctrl+S'),
        item('save-as', t('另存为…'), 'Ctrl+Shift+S'),
        sep,
        {
          kind: 'submenu',
          label: t('导出'),
          items: [
            item('export-html', t('HTML'), undefined, !editable),
            item('export-html-plain', t('HTML（不含样式）'), undefined, !editable),
            sep,
            item('export-pdf', t('PDF…'), undefined, !editable),
            item('export-image', t('图片（PNG）…'), undefined, !editable),
            sep,
            item('export-word', t('Word (.docx)…')),
            item('export-epub', t('EPUB…')),
            item('export-latex', t('LaTeX (.tex)…')),
          ],
        },
        item('print', t('打印')),
        sep,
        item('preferences', t('偏好设置…'), 'Ctrl+,'),
        sep,
        item('close', t('关闭'), 'Ctrl+W'),
      ]
    }
    case 'edit':
      return [
        item('undo', t('撤销'), 'Ctrl+Z'),
        item('redo', t('重做'), 'Ctrl+Shift+Z'),
        sep,
        item('select-all', t('全选'), 'Ctrl+A'),
        sep,
        item('find', t('查找…'), 'Ctrl+F'),
        item('find-replace', t('查找与替换…'), 'Ctrl+H'),
      ]
    case 'paragraph':
      return [
        item('heading-1', t('一级标题'), editorAccel('heading-1'), !editable),
        item('heading-2', t('二级标题'), editorAccel('heading-2'), !editable),
        item('heading-3', t('三级标题'), editorAccel('heading-3'), !editable),
        item('heading-4', t('四级标题'), editorAccel('heading-4'), !editable),
        item('heading-5', t('五级标题'), editorAccel('heading-5'), !editable),
        item('heading-6', t('六级标题'), editorAccel('heading-6'), !editable),
        sep,
        item('paragraph', t('正文'), editorAccel('paragraph'), !editable),
        sep,
        item('blockquote', t('引用'), editorAccel('blockquote'), !editable),
        item('code-block', t('代码块'), editorAccel('code-block'), !editable),
        sep,
        item('bullet-list', t('无序列表'), editorAccel('bullet-list'), !editable),
        item('ordered-list', t('有序列表'), editorAccel('ordered-list'), !editable),
        sep,
        item('table', t('表格'), editorAccel('table'), !editable),
        item('hr', t('水平线'), undefined, !editable),
      ]
    case 'format':
      return [
        item('strong', t('粗体'), editorAccel('strong'), !editable),
        item('emphasis', t('斜体'), editorAccel('emphasis'), !editable),
        item('strikethrough', t('删除线'), editorAccel('strikethrough'), !editable),
        item('inline-code', t('行内代码'), editorAccel('inline-code'), !editable),
        sep,
        item('link', t('链接…'), editorAccel('link'), !editable),
        item('image', t('图片…'), editorAccel('image'), !editable),
        sep,
        item('clear-format', t('清除格式'), editorAccel('clear-format'), !editable),
      ]
    case 'view':
      return [
        item('toggle-sidebar', t('显示／隐藏侧边栏'), 'Ctrl+Shift+L', false, s.sidebarVisible),
        item(
          'show-outline',
          t('大纲'),
          'Ctrl+Shift+1',
          false,
          s.sidebarVisible && s.sidebarTab === 'outline',
        ),
        item(
          'show-files',
          t('文件列表'),
          'Ctrl+Shift+2',
          false,
          s.sidebarVisible && s.sidebarTab === 'files',
        ),
        sep,
        item('toggle-source', t('源代码模式'), 'Ctrl+/', false, s.sourceMode),
        item('toggle-split', t('分栏预览模式'), 'Ctrl+Shift+M', false, s.splitMode),
        sep,
        item('focus-mode', t('专注模式'), 'F8', false, s.focusMode),
        item('typewriter-mode', t('打字机模式'), 'F9', false, s.typewriterMode),
        sep,
        item('zoom-in', t('放大'), 'Ctrl+Shift+='),
        item('zoom-out', t('缩小'), 'Ctrl+Shift+-'),
        item('zoom-reset', t('实际大小'), 'Ctrl+Shift+0'),
      ]
    case 'theme':
      return [
        ...s.themes.map((th) => item(`theme:${th.id}`, t(th.label), undefined, false, th.id === s.themeId)),
        sep,
        item('open-theme-folder', t('打开主题文件夹')),
      ]
    case 'help':
      return [
        item('shortcuts', t('快捷键')),
        item('about', t('关于…')),
        item('check-update', t('检查更新…')),
      ]
    default: {
      const exhaustive: never = key
      return exhaustive
    }
  }
}
