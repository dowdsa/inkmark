import type { Theme } from './theme.ts'
import { basename, samePath } from './paths.ts'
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
  sidebarTab: 'files' | 'outline' | 'devtools'
  sourceMode: boolean
  splitMode: boolean
  focusMode: boolean
  typewriterMode: boolean
  highlight: boolean
  superscript: boolean
  subscript: boolean
  inlineMath: boolean
  statusBarVisible: boolean
  fullscreen: boolean
  alwaysOnTop: boolean
  hasPath: boolean
  hasFolder: boolean
  /** 所见即所得模式（图像上传/复制移动、表格行操作、代码工具、数学复制等命令只在富文本编辑器可用） */
  wysiwyg: boolean
  hasLastExport: boolean
  recentFiles: string[]
  recentFolders: string[]
  pinnedFiles: string[]
  pinnedFolders: string[]
  spellCheck: boolean
  spellCheckGrammar: boolean
  autoCorrectSpelling: boolean
  spellCheckLanguage: 'auto' | 'en-US' | 'zh-CN'
  smartQuotes: boolean
  smartDashes: boolean
  smartPunctuationMode: 'input' | 'render'
  showLineBreaks: boolean
  unicodePunctuation: boolean
  indentFirstLine: boolean
  preserveLineBreaks: boolean
  lineEnding: 'lf' | 'crlf'
  allowDevTools: boolean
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
      const pinned: MenuEntry[] = s.pinnedFiles.map((p) => item(`pinned-file:${p}`, `📌 ${basename(p)}`))
      const recentPaths = s.recentFiles.filter((p) => !s.pinnedFiles.some((x) => samePath(x, p)))
      const recent: MenuEntry[] = recentPaths.length
        ? recentPaths.map((p) => item(`recent:${p}`, basename(p)))
        : [item('', t('（空）'), undefined, true)]
      return [
        item('new', t('新建'), 'Ctrl+N'),
        item('new-window', t('新建窗口'), 'Ctrl+Shift+N'),
        item('open', t('打开…'), 'Ctrl+O'),
        item('open-folder', t('打开文件夹'), 'Ctrl+Shift+O'),
        item('open-quickly', t('快速打开…'), 'Ctrl+P'),
        {
          kind: 'submenu',
          label: t('选择编码重新打开'),
          items: [
            item('reopen-auto', t('自动检测')),
            item('reopen-utf8', 'UTF-8'),
            item('reopen-utf8-bom', 'UTF-8 BOM'),
            item('reopen-gb18030', 'GB18030'),
          ],
        },
        {
          kind: 'submenu',
          label: t('导入'),
          items: [
            item('import-docx', t('Word (.docx)…')),
            item('import-latex', t('LaTeX (.tex)…')),
            item('import-html', t('HTML…')),
            item('import-epub', t('EPUB…')),
            item('import-rst', t('reStructuredText (.rst)…')),
            item('import-org', t('Org (.org)…')),
            item('import-mediawiki', t('Media Wiki (.wiki)…')),
            item('import-textile', t('Textile (.textile)…')),
            item('import-opml', t('OPML (.opml)…')),
          ],
        },
        sep,
        {
          kind: 'submenu',
          label: t('最近使用的文件'),
          items: [
            ...pinned,
            ...(pinned.length ? [sep] : []),
            ...recent,
            sep,
            item('clear-recent', t('清除最近文件')),
          ],
        },
        {
          kind: 'submenu',
          label: t('最近使用的目录'),
          items: [
            ...s.pinnedFolders.map((dir) => item(`pinned-dir:${dir}`, `📌 ${basename(dir)}`)),
            ...(s.pinnedFolders.length ? [sep] : []),
            ...(s.recentFolders.filter((dir) => !s.pinnedFolders.some((x) => samePath(x, dir))).length
              ? s.recentFolders
                  .filter((dir) => !s.pinnedFolders.some((x) => samePath(x, dir)))
                  .map((dir) => item(`recent-dir:${dir}`, basename(dir)))
              : [item('', t('（空）'), undefined, true)]),
            sep,
            item('clear-recent-folders', t('清除最近使用的目录')),
          ],
        },
        item('pin-file', t('固定/取消固定当前文件'), undefined, !s.hasPath),
        item('pin-folder', t('固定/取消固定当前目录'), undefined, !s.hasFolder),
        sep,
        item('save', t('保存'), 'Ctrl+S'),
        item('save-as', t('另存为…'), 'Ctrl+Shift+S'),
        item('save-all', t('保存全部打开的文件')),
        item('duplicate-file', t('创建副本'), undefined, !s.hasPath),
        item('rename-current', t('重命名…'), undefined, !s.hasPath),
        {
          kind: 'submenu',
          label: t('恢复'),
          items: [
            item('revert-saved', t('重新载入已保存版本'), undefined, !s.hasPath),
            item('history', t('历史版本…'), undefined, !s.hasPath),
          ],
        },
        item('move-to', t('移动到…'), undefined, !s.hasPath),
        sep,
        item('open-file-location', t('打开文件位置…'), undefined, !s.hasPath),
        item('reveal-in-sidebar', t('在侧边栏中显示'), undefined, !s.hasPath),
        item('properties', t('属性…'), undefined, !s.hasPath),
        item('delete-current', t('删除…'), undefined, !s.hasPath),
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
            item('export-odt', t('OpenOffice (.odt)…')),
            item('export-rtf', t('RTF (.rtf)…')),
            item('export-epub', t('EPUB…')),
            item('export-latex', t('LaTeX (.tex)…')),
            item('export-mediawiki', t('Media Wiki (.wiki)…')),
            item('export-rst', t('reStructuredText (.rst)…')),
            item('export-textile', t('Textile (.textile)…')),
            item('export-opml', t('OPML (.opml)…')),
            sep,
            item('export-previous', t('使用上一次设置导出'), 'Ctrl+Shift+E', !editable || !s.hasLastExport),
            item('export-overwrite-previous', t('导出并覆盖上一次导出的文件'), undefined, !editable || !s.hasLastExport),
            item('export-settings', t('导出设置…')),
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
        item('cut', t('剪切'), 'Ctrl+X'),
        item('copy', t('复制'), 'Ctrl+C'),
        item('paste', t('粘贴'), 'Ctrl+V'),
        item('copy-image', t('拷贝图片'), undefined, !s.wysiwyg),
        item('copy-to-word', t('复制到 MS Word')),
        sep,
        {
          kind: 'submenu',
          label: t('选择'),
          items: [
            item('select-all', t('全选'), 'Ctrl+A'),
            item('select-word', t('选中当前词')),
            item('select-line', t('选中当前行或句')),
            item('select-block', t('选中段落或块')),
          ],
        },
        {
          kind: 'submenu',
          label: t('删除'),
          items: [
            item('delete-word', t('删除当前词')),
            item('delete-line', t('删除当前行或句')),
            item('delete-range', t('删除范围'), undefined, !editable),
          ],
        },
        sep,
        item('copy-markdown', t('复制为 Markdown'), 'Ctrl+Shift+C'),
        item('copy-simple', t('复制内容并简化格式')),
        item('copy-plain', t('复制为纯文本')),
        item('copy-html', t('复制为 HTML 代码')),
        item('paste-plain', t('粘贴为纯文本'), 'Ctrl+Shift+V'),
        item('emoji-symbols', t('表情与符号')),
        sep,
        {
          kind: 'submenu',
          label: t('数学工具'),
          items: [
            item('math-refresh', t('刷新所有数学公式'), undefined, !s.wysiwyg),
            item('math-copy-tex', t('复制公式 TeX'), undefined, !s.wysiwyg),
            item('math-copy-mathml', t('复制为 MathML'), undefined, !s.wysiwyg),
          ],
        },
        {
          kind: 'submenu',
          label: t('智能标点'),
          items: [
            item('smart-punctuation-input', t('输入时转换'), undefined, false, s.smartPunctuationMode === 'input'),
            item('smart-punctuation-render', t('渲染时转换'), undefined, false, s.smartPunctuationMode === 'render'),
            sep,
            item('smart-quotes', t('智能引号'), undefined, false, s.smartQuotes),
            item('smart-dashes', t('智能破折号'), undefined, false, s.smartDashes),
            sep,
            item('unicode-punctuation', t('解析 Markdown 时允许并转化 Unicode 标点'), undefined, false, s.unicodePunctuation),
          ],
        },
        {
          kind: 'submenu',
          label: t('换行符'),
          items: [
            item('line-ending-lf', t('Unix 换行符 (LF)'), undefined, false, s.lineEnding !== 'crlf'),
            item('line-ending-crlf', t('Windows 换行符 (CRLF)'), undefined, false, s.lineEnding === 'crlf'),
          ],
        },
        {
          kind: 'submenu',
          label: t('空格与换行'),
          items: [
            item('indent-first-line', t('首行缩进'), undefined, false, s.indentFirstLine),
            item('preserve-single-linebreak', t('保留单换行符'), undefined, false, s.preserveLineBreaks),
            item('show-line-breaks', t('显示 <br/>'), undefined, false, s.showLineBreaks),
          ],
        },
        sep,
        {
          kind: 'submenu',
          label: t('查找'),
          items: [
            item('find', t('查找…'), 'Ctrl+F'),
            item('find-next', t('查找下一个'), editorAccel('find-next')),
            item('find-prev', t('查找上一个'), editorAccel('find-prev')),
            sep,
            item('find-replace', t('查找与替换…'), 'Ctrl+H'),
            item('replace-next', t('替换下一个')),
          ],
        },
        sep,
        {
          kind: 'submenu',
          label: t('拼写检查'),
          items: [
            item('spellcheck-now', t('立即检查文稿'), undefined, !s.wysiwyg),
            item('spellcheck-toggle', t('键入时检查拼写'), undefined, false, s.spellCheck),
            item('spellcheck-grammar', t('检查拼写和语法'), undefined, false, s.spellCheckGrammar),
            item('spellcheck-autocorrect', t('自动纠正拼写'), undefined, false, s.autoCorrectSpelling),
            sep,
            item('spellcheck-lang-auto', t('自动检测语言'), undefined, false, s.spellCheckLanguage === 'auto'),
            item('spellcheck-lang-en', t('English (US)'), undefined, false, s.spellCheckLanguage === 'en-US'),
            item('spellcheck-lang-zh', t('简体中文'), undefined, false, s.spellCheckLanguage === 'zh-CN'),
          ],
        },
      ]
    case 'paragraph':
      return [
        item('heading-1', t('一级标题'), editorAccel('heading-1'), !editable),
        item('heading-2', t('二级标题'), editorAccel('heading-2'), !editable),
        item('heading-3', t('三级标题'), editorAccel('heading-3'), !editable),
        item('heading-4', t('四级标题'), editorAccel('heading-4'), !editable),
        item('heading-5', t('五级标题'), editorAccel('heading-5'), !editable),
        item('heading-6', t('六级标题'), editorAccel('heading-6'), !editable),
        item('heading-up', t('提升标题级别'), editorAccel('heading-up'), !editable),
        item('heading-down', t('降低标题级别'), editorAccel('heading-down'), !editable),
        sep,
        item('paragraph', t('正文'), editorAccel('paragraph'), !editable),
        sep,
        {
          kind: 'submenu',
          label: t('表格'),
          items: [
            item('table', t('插入表格'), editorAccel('table'), !editable),
            sep,
            item('table-row-before', t('上方插入行'), undefined, !s.wysiwyg),
            item('table-row-after', t('下方插入行'), undefined, !s.wysiwyg),
            item('table-row-delete', t('删除行'), undefined, !s.wysiwyg),
            item('table-col-before', t('左侧插入列'), undefined, !s.wysiwyg),
            item('table-col-after', t('右侧插入列'), undefined, !s.wysiwyg),
            item('table-col-delete', t('删除列'), undefined, !s.wysiwyg),
            sep,
            item('table-row-up', t('上移该行'), undefined, !s.wysiwyg),
            item('table-row-down', t('下移该行'), undefined, !s.wysiwyg),
            item('table-col-left', t('左移该列'), undefined, !s.wysiwyg),
            item('table-col-right', t('右移该列'), undefined, !s.wysiwyg),
            sep,
            item('table-copy', t('复制表格'), undefined, !s.wysiwyg),
            item('table-delete', t('删除表格'), undefined, !s.wysiwyg),
          ],
        },
        item('math-block', t('公式块'), undefined, !editable),
        item('code-block', t('代码块'), editorAccel('code-block'), !editable),
        {
          kind: 'submenu',
          label: t('代码工具'),
          items: [
            item('code-copy', t('复制代码块内容'), undefined, !s.wysiwyg),
            item('code-auto-indent', t('自动缩进代码'), undefined, !s.wysiwyg),
            item('code-delete', t('删除代码块'), undefined, !s.wysiwyg),
          ],
        },
        sep,
        item('blockquote', t('引用'), editorAccel('blockquote'), !editable),
        item('ordered-list', t('有序列表'), editorAccel('ordered-list'), !editable),
        item('bullet-list', t('无序列表'), editorAccel('bullet-list'), !editable),
        item('task-list', t('任务列表'), editorAccel('task-list'), !editable),
        {
          kind: 'submenu',
          label: t('任务状态'),
          items: [
            item('task-toggle', t('切换任务状态'), undefined, !editable),
            item('task-complete', t('标记为已完成'), undefined, !editable),
            item('task-incomplete', t('标记为未完成'), undefined, !editable),
          ],
        },
        {
          kind: 'submenu',
          label: t('列表缩进'),
          items: [
            item('indent', t('增加缩进'), undefined, !editable),
            item('outdent', t('减少缩进'), undefined, !editable),
          ],
        },
        sep,
        item('link-reference', t('链接引用'), undefined, !editable),
        item('footnote', t('脚注'), undefined, !editable),
        item('toc', t('内容目录'), undefined, !editable),
        item('front-matter', t('YAML Front Matter'), undefined, !editable),
        item('delete-block', t('删除块'), undefined, !editable),
        {
          kind: 'submenu',
          label: t('警告框'),
          items: [
            item('alert-note', t('提醒内容'), undefined, !editable),
            item('alert-tip', t('建议内容'), undefined, !editable),
            item('alert-important', t('重要内容'), undefined, !editable),
            item('alert-warning', t('警告内容'), undefined, !editable),
            item('alert-caution', t('注意内容'), undefined, !editable),
          ],
        },
        sep,
        item('insert-paragraph-before', t('在上方插入段落'), undefined, !editable),
        item('insert-paragraph-after', t('在下方插入段落'), undefined, !editable),
        sep,
        item('hr', t('水平线'), undefined, !editable),
      ]
    case 'format':
      return [
        item('strong', t('粗体'), editorAccel('strong'), !editable),
        item('emphasis', t('斜体'), editorAccel('emphasis'), !editable),
        item('underline', t('下划线'), editorAccel('underline'), !editable),
        item('inline-code', t('行内代码'), editorAccel('inline-code'), !editable),
        sep,
        item('inline-math', t('内联公式'), undefined, !editable || !s.inlineMath),
        item('strikethrough', t('删除线'), editorAccel('strikethrough'), !editable),
        item('highlight', t('高亮'), undefined, !editable || !s.highlight),
        item('superscript', t('上标'), undefined, !editable || !s.superscript),
        item('subscript', t('下标'), undefined, !editable || !s.subscript),
        item('comment', t('注释'), undefined, !editable),
        sep,
        item('link', t('链接…'), editorAccel('link'), !editable),
        {
          kind: 'submenu',
          label: t('链接操作'),
          items: [
            item('link-open', t('打开链接'), undefined, !s.wysiwyg),
            item('link-copy', t('复制链接地址'), undefined, !s.wysiwyg),
          ],
        },
        {
          kind: 'submenu',
          label: t('图像'),
          items: [
            item('image', t('插入本地图片…'), editorAccel('image'), !editable),
            item('image-upload', t('上传本地图片'), undefined, !s.wysiwyg),
            item('image-settings', t('全局图像设置…')),
            sep,
            item('copy-image', t('复制图片'), undefined, !s.wysiwyg),
            item('image-copy-current', t('复制图片到文件夹'), undefined, !s.wysiwyg),
            item('image-copy-all', t('复制所有图片到…'), undefined, !s.wysiwyg),
            item('image-move-current', t('移动图片到…'), undefined, !s.wysiwyg),
            item('image-move-all', t('移动所有图片到…'), undefined, !s.wysiwyg),
            item('image-set-root', t('设置图片根目录…'), undefined, !editable),
            item('image-open-location', t('打开图片位置'), undefined, !s.wysiwyg),
            item('image-delete', t('删除图片'), undefined, !s.wysiwyg),
            item('image-delete-file', t('删除图片文件'), undefined, !s.wysiwyg),
            item('image-reload', t('重新加载所有图片'), undefined, !s.wysiwyg),
            sep,
            item('image-resize', t('调整图片大小…'), undefined, !editable),
            item('image-to-html', t('转换为 HTML 图片'), undefined, !editable),
            item('image-from-html', t('转换为 Markdown 图片'), undefined, !editable),
          ],
        },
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
          t('文件'),
          undefined,
          false,
          s.sidebarVisible && s.sidebarTab === 'files',
        ),
        sep,
        item('show-doc-list', t('文档列表'), 'Ctrl+Shift+2'),
        item('show-file-tree', t('文件树'), 'Ctrl+Shift+3'),
        item('focus-folder-search', t('搜索'), 'Ctrl+Shift+F'),
        sep,
        item('toggle-source', t('源代码模式'), 'Ctrl+/', false, s.sourceMode),
        item('toggle-split', t('分栏预览模式'), 'Ctrl+Shift+M', false, s.splitMode),
        sep,
        item('focus-mode', t('专注模式'), editorAccel('focus-mode'), false, s.focusMode),
        item('typewriter-mode', t('打字机模式'), editorAccel('typewriter-mode'), false, s.typewriterMode),
        sep,
        item('zoom-in', t('放大'), 'Ctrl+Shift+='),
        item('zoom-out', t('缩小'), 'Ctrl+Shift+-'),
        item('zoom-reset', t('实际大小'), 'Ctrl+Shift+0'),
        sep,
        item('toggle-statusbar', t('显示状态栏'), undefined, false, s.statusBarVisible),
        item('word-count', t('字数统计窗口')),
        item('toggle-fullscreen', t('切换全屏'), 'F11', false, s.fullscreen),
        item('toggle-always-on-top', t('保持窗口在最前端'), undefined, false, s.alwaysOnTop),
        item('next-tab', t('应用内窗口切换'), 'Ctrl+Tab'),
        sep,
        item('devtools', t('开发者工具'), 'Shift+F12', !s.allowDevTools),
      ]
    case 'theme':
      return [
        ...s.themes.map((th) => item(`theme:${th.id}`, t(th.label), undefined, false, th.id === s.themeId)),
        sep,
        item('open-theme-folder', t('打开主题文件夹')),
      ]
    case 'help':
      return [
        item('quick-start', t('快速上手')),
        item('markdown-reference', t('Markdown 参考')),
        item('pandoc-help', t('安装与使用 Pandoc')),
        item('themes-help', t('自定义主题')),
        item('images-help', t('使用图片')),
        item('recovery-help', t('数据恢复与版本控制')),
        sep,
        item('shortcuts', t('快捷键')),
        sep,
        item('website', t('官方网站')),
        item('changelog', t('更新日志')),
        item('feedback', t('反馈')),
        sep,
        item('about', t('关于…')),
        item('check-update', t('检查更新…')),
      ]
    default: {
      const exhaustive: never = key
      return exhaustive
    }
  }
}
