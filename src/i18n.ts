import { useSyncExternalStore } from 'react'
import { getSettings, subscribeSettings } from './settings.ts'

/**
 * 界面语言（偏好设置 → 通用 → 语言）。
 *
 * 中文文案直接写在源码里，作为字典的 key；英文翻译集中在下面 EN 表。
 * `t('中文原文', { 占位符: 值 })` 在中文下原样回填占位符，英文下查表后回填。
 * React 组件用 `useI18n()`（订阅设置变化，切换语言立即重渲染）；非 React 模块用 `t()` 现读当前语言。
 * 默认 `system`：浏览器/系统语言 zh* → 简体中文，其余 → English。
 */
export type Lang = 'zh' | 'en'

export function resolveLang(pref?: string): Lang {
  const language = pref ?? getSettings().general.language
  if (language === 'zh' || language === 'en') return language
  const nav =
    typeof navigator !== 'undefined'
      ? (navigator.languages?.[0] || navigator.language || 'zh-CN')
      : 'zh-CN'
  return nav.toLowerCase().startsWith('zh') ? 'zh' : 'en'
}

const EN: Record<string, string> = {
  // ── 通用 ──
  '关闭': 'Close',
  '取消': 'Cancel',
  '删除': 'Delete',
  '保存': 'Save',
  '不保存': "Don't Save",
  '恢复': 'Restore',
  '丢弃': 'Discard',
  '打开': 'Open',
  '打开…': 'Open…',
  '打开文件夹': 'Open Folder',
  '打开文件夹…': 'Open Folder…',
  '另存为…': 'Save As…',
  '新建': 'New',
  '新建标签页': 'New Tab',
  '未命名': 'Untitled',
  '未命名文档': 'Untitled',
  '偏好设置': 'Preferences',
  '偏好设置…': 'Preferences…',
  '关于…': 'About…',
  '关于': 'About',
  '快捷键': 'Keyboard Shortcuts',
  '检查更新…': 'Check for Updates…',
  '文件': 'File',
  '编辑': 'Edit',
  '段落': 'Paragraph',
  '格式': 'Format',
  '视图': 'View',
  '主题': 'Themes',
  '帮助': 'Help',
  '应用菜单': 'Application menu',
  '文件列表': 'File List',
  '大纲': 'Outline',
  '源代码模式': 'Source Code Mode',
  '分栏预览模式': 'Split Preview Mode',
  '显示／隐藏侧边栏': 'Show/Hide Sidebar',
  '专注模式': 'Focus Mode',
  '打字机模式': 'Typewriter Mode',
  '放大': 'Zoom In',
  '缩小': 'Zoom Out',
  '实际大小': 'Actual Size',
  '打开主题文件夹': 'Open Theme Folder',
  '最近使用的文件': 'Recent Files',
  '（空）': '(Empty)',
  '导入': 'Import',
  '导出': 'Export',
  '打印': 'Print',
  '撤销': 'Undo',
  '重做': 'Redo',
  '全选': 'Select All',
  '查找…': 'Find…',
  '查找与替换…': 'Find and Replace…',
  '一级标题': 'Heading 1',
  '二级标题': 'Heading 2',
  '三级标题': 'Heading 3',
  '四级标题': 'Heading 4',
  '五级标题': 'Heading 5',
  '六级标题': 'Heading 6',
  '正文': 'Paragraph',
  '引用': 'Blockquote',
  '代码块': 'Code Block',
  '无序列表': 'Bullet List',
  '有序列表': 'Ordered List',
  '表格': 'Table',
  '水平线': 'Horizontal Rule',
  '粗体': 'Bold',
  '斜体': 'Italic',
  '删除线': 'Strikethrough',
  '行内代码': 'Inline Code',
  '链接…': 'Link…',
  '图片…': 'Image…',
  '清除格式': 'Clear Format',
  'HTML（不含样式）': 'HTML (without styles)',
  '图片（PNG）…': 'Image (PNG)…',
  'Word (.docx)…': 'Word (.docx)…',
  'LaTeX (.tex)…': 'LaTeX (.tex)…',
  'HTML…': 'HTML…',
  'EPUB…': 'EPUB…',
  'PDF…': 'PDF…',
  'Github（浅色）': 'Github (Light)',
  'Night（深色）': 'Night (Dark)',
  '保存全部打开的文件': 'Save All',
  '移动到…': 'Move To…',
  '打开文件位置…': 'Open File Location…',
  '在侧边栏中显示': 'Reveal in Sidebar',
  'OpenOffice (.odt)…': 'OpenOffice (.odt)…',
  'RTF (.rtf)…': 'RTF (.rtf)…',
  'Media Wiki (.wiki)…': 'Media Wiki (.wiki)…',
  'reStructuredText (.rst)…': 'reStructuredText (.rst)…',
  'Textile (.textile)…': 'Textile (.textile)…',
  'OPML (.opml)…': 'OPML (.opml)…',
  'Org (.org)…': 'Org (.org)…',
  '选择': 'Selection',
  '选中当前词': 'Select Word',
  '选中当前行或句': 'Select Line / Sentence',
  '选中段落或块': 'Select Paragraph / Block',
  '删除当前词': 'Delete Word',
  '删除当前行或句': 'Delete Line / Sentence',
  '查找下一个': 'Find Next',
  '查找上一个': 'Find Previous',
  '替换下一个': 'Replace Next',
  '拼写检查': 'Spell Check',
  '提升标题级别': 'Increase Heading Level',
  '降低标题级别': 'Decrease Heading Level',
  '插入表格': 'Insert Table',
  '上方插入行': 'Add Row Above',
  '下方插入行': 'Add Row Below',
  '删除行': 'Delete Row',
  '左侧插入列': 'Add Column Before',
  '右侧插入列': 'Add Column After',
  '删除列': 'Delete Column',
  '上移该行': 'Move Row Up',
  '下移该行': 'Move Row Down',
  '左移该列': 'Move Column Left',
  '右移该列': 'Move Column Right',
  '复制表格': 'Copy Table',
  '删除表格': 'Delete Table',
  '代码工具': 'Code Tools',
  '复制代码块内容': 'Copy Code Content',
  '删除代码块': 'Delete Code Block',
  '任务列表': 'Task List',
  '任务状态': 'Task Status',
  '切换任务状态': 'Toggle Task Status',
  '标记为已完成': 'Mark as Complete',
  '标记为未完成': 'Mark as Incomplete',
  '列表缩进': 'List Indentation',
  '增加缩进': 'Indent',
  '减少缩进': 'Outdent',
  '在上方插入段落': 'Insert Paragraph Before',
  '在下方插入段落': 'Insert Paragraph After',
  '文件树': 'File Tree',
  '搜索': 'Search',
  '显示状态栏': 'Show Status Bar',
  '字数统计窗口': 'Word Count',
  '切换全屏': 'Toggle Fullscreen',
  '保持窗口在最前端': 'Always on Top',
  '应用内窗口切换': 'Switch Between Opened Documents',

  // ── 标题栏 / 标签栏 ──
  '查找': 'Find',
  '查找（Ctrl+F）': 'Find (Ctrl+F)',
  '关闭查找（Esc）': 'Close Find (Esc)',
  '关闭查找': 'Close Find',
  '源代码模式（Ctrl+/）': 'Source Code Mode (Ctrl+/)',
  '最小化': 'Minimize',
  '最大化': 'Maximize',
  '向下还原': 'Restore Down',

  // ── 侧栏 ──
  '搜索当前文件夹': 'Search current folder',
  '切换为文档列表': 'Switch to document list',
  '切换为文件树': 'Switch to file tree',
  '文档列表': 'Document list',
  '结果不全：最多列出 5000 个文档': 'Results truncated: listing at most 5000 documents',

  '结果不全：最多扫描 500 个文件、返回 200 条命中': 'Results truncated: scanned at most 500 files, returned 200 matches',
  '加载中': 'Loading',
  '重命名': 'Rename',
  '在文件管理器中显示': 'Reveal in File Manager',
  '是否要删除 {name}？': 'Delete {name}?',
  '您可以从回收站恢复文件。': 'You can restore the file from the Trash.',

  // ── 状态栏 ──
  '打开所在目录：{dir}': 'Open containing folder: {dir}',
  '打开所在目录 {dir}（当前文件 {file}）': 'Open containing folder {dir} (current file: {file})',
  '退出源代码模式': 'Exit Source Code Mode',
  '打开偏好设置': 'Open Preferences',
  '字符集：{name}（保存时生效，点击切换）': 'Encoding: {name} (applied on save; click to change)',
  '字符集 {name}': 'Encoding {name}',
  '切换换行符': 'Toggle line ending',
  '换行符：{name}（点击切换）': 'Line ending: {name} (click to change)',
  'Windows 换行符 (CRLF)': 'Windows line ending (CRLF)',
  'Unix 换行符 (LF)': 'Unix line ending (LF)',
  '字数统计': 'Word Count',
  '选中 {n} 词': '{n} words selected',
  '{n} 词': '{n} words',
  '字符集': 'Encoding',
  '字符集（保存时生效）': 'Encoding (applied on save)',
  '分钟': 'Minutes',
  '行': 'Lines',
  '词': 'Words',
  '字符': 'Characters',
  '选中部分': 'Selection',

  // ── 查找 / 替换 ──
  '替换': 'Replace',
  '查找内容': 'Find',
  '区分大小写': 'Match Case',
  '全字匹配': 'Whole Word',
  '全字': 'Word',
  '正则表达式': 'Regular Expression',
  '上一个（Shift+Enter）': 'Previous (Shift+Enter)',
  '下一个（Enter）': 'Next (Enter)',
  '关闭（Esc）': 'Close (Esc)',
  '替换为': 'Replace with',
  '全部替换': 'Replace All',

  // ── 第二轮菜单 ──
  '选择编码重新打开': 'Reopen with Encoding',
  '自动检测': 'Auto',
  '属性…': 'Properties…',
  '属性': 'Properties',
  '复制为纯文本': 'Copy as Plain Text',
  '复制为 HTML 代码': 'Copy as HTML Code',
  '粘贴为纯文本': 'Paste as Plain Text',
  '快速上手': 'Quick Start',
  'Markdown 参考': 'Markdown Reference',
  '位置': 'Location',
  '字数': 'Words',
  '字符数': 'Characters',
  '行数': 'Lines',
  '换行符': 'Line Endings',

  // ── 快速打开 ──
  '按名称搜索文件…': 'Search files by name…',
  '无匹配文件': 'No matching files',
  '文件太多，只显示前 5000 个': 'Too many files; showing the first 5000',

  // ── 更新弹窗 / 提示 ──
  '发现新版本 {version}': 'New version available: {version}',
  '当前版本 {version}': 'Current version: {version}',
  '更新日志': 'Release Notes',
  '此版本没有提供更新日志。': 'No release notes were provided for this version.',
  '下次提醒': 'Remind Me Next Time',
  '立即更新': 'Update Now',
  '重启更新': 'Restart & Update',
  '打开安装包': 'Open Installer',
  '正在更新…': 'Updating…',
  '更新进度': 'Update progress',
  '正在下载更新… {percent}%': 'Downloading update… {percent}%',
  '正在下载更新…': 'Downloading update…',
  '下载完成，可重启更新': 'Download complete. Ready to restart and update.',
  '下载完成，可打开安装包': 'Download complete. Ready to open the installer.',
  '下载失败：{message}': 'Download failed: {message}',
  '当前版本没有提供当前平台的更新包下载地址': 'No update package is available for this platform.',
  '请先保存所有文档，再重启更新': 'Save all documents before restarting to update.',
  '正在检查更新…': 'Checking for updates…',
  '已是最新版本（{version}）': 'You are on the latest version ({version})',

  // ── 弹窗 / 错误 ──
  '（点击关闭）': ' (click to dismiss)',
  '链接': 'Link',
  '地址': 'Address',
  '选中文字后确认：把选中的文字变成链接；没有选中：插入一个文字就是地址的链接。':
    'With text selected: turn the selection into a link. Without a selection: insert a link whose text is the URL.',
  '是否保存对「{name}」的修改？': 'Do you want to save the changes to “{name}”?',
  '「{name}」已被其他程序修改，要重新加载吗？': '“{name}” was changed by another program. Reload it?',
  '重新加载': 'Reload',
  '保留本地': 'Keep Local',
  '检测到上次未保存的内容{label}，要恢复吗？': 'Unsaved content from the last session was found{label}. Restore it?',
  '（{n} 个标签页）': ' ({n} tabs)',
  '请先在偏好设置 → 图像 → 上传命令中填写上传命令': 'Set an upload command in Preferences → Image → Upload Command first',
  '导出 PDF 需要先退出源代码模式（Ctrl+/）': 'Exit Source Code Mode (Ctrl+/) before exporting PDF',
  '目标文件已在其他标签页打开且有未保存修改，请先保存或关闭后再导入': 'The target file is open in another tab with unsaved changes. Save or close it before importing',
  '需要安装 Pandoc 以继续…（导入功能需要 Pandoc ≥ v2.0，装完重启 inkmark）': 'Pandoc is required to continue… (Import needs Pandoc ≥ v2.0; restart inkmark after installing)',
  '需要安装 Pandoc 以继续…（导入和部分导出功能需要安装 Pandoc ≥ v2.0，装完重启 inkmark）': 'Pandoc is required to continue… (Import and some exports need Pandoc ≥ v2.0; restart inkmark after installing)',
  '导出图片需要先退出源代码模式（Ctrl+/）': 'Exit Source Code Mode (Ctrl+/) before exporting images',
  '导出需要先退出源代码模式（Ctrl+/）': 'Exit Source Code Mode (Ctrl+/) before exporting',
  '不支持的图片类型：{type}': 'Unsupported image type: {type}',
  '未知': 'unknown',
  'inkmark 出错了': 'inkmark encountered an error',
  '请把下面的错误信息发给开发者：': 'Please send the error details below to the developer:',

  // ── 偏好设置：导航 ──
  '通用': 'General',
  '编辑器': 'Editor',
  '图像': 'Image',
  'Markdown': 'Markdown',
  '偏好设置分类': 'Preferences categories',
  '尚未实现': 'Not implemented yet',

  // ── 偏好设置：通用 ──
  '启动': 'Startup',
  '启动时': 'On launch',
  '恢复上次打开的文件和文件夹': 'Restore previously open files and folders',
  '新建一个文档': 'Create a new document',
  '打开指定文件夹': 'Open a specific folder',
  '文件夹': 'Folder',
  '选择…': 'Choose…',
  '语言': 'Language',
  '跟随系统': 'Follow system',
  '简体中文': '简体中文',
  'English': 'English',
  '自动保存': 'Auto Save',
  '停止输入或切换窗口后自动保存文件。要保留未命名文档，请开启下方的「恢复未保存的草稿」。':
    'Automatically save the file after you stop typing or switch windows. To keep untitled documents, enable “Recover unsaved drafts” below.',
  '延迟': 'Delay',
  '秒': 's',
  '切换标签页时保存': 'Save when switching tabs',
  '移到其他文档时直接保存，不再询问。': 'Save directly when moving to another document without asking.',
  '恢复未保存的草稿': 'Recover unsaved drafts',
  '保留未保存改动的草稿，意外退出后自动恢复。': 'Keep drafts of unsaved changes and restore them after an unexpected exit.',
  '保留版本历史': 'Keep version history',
  '每次保存时留存上一版内容到配置目录，可随时恢复': 'Save the previous version to the config directory on each save; restore any version later',
  '每个文档保留的版本数': 'Versions kept per document',
  '历史版本': 'Version History',
  '保存时自动留存上一版；可恢复任意历史版本': 'Keep the previous version on save; restore any historical version',
  '当前文档尚未保存': 'The current document is not saved yet',
  '查看历史版本…': 'View version history…',
  '隐私': 'Privacy',
  '记录最近打开的文件和文件夹': 'Remember recently opened files and folders',
  '重置': 'Reset',
  '将所有偏好设置恢复为默认值': 'Restore all preferences to their defaults',
  '恢复默认': 'Restore Defaults',

  // ── 偏好设置：编辑器 ──
  '书写': 'Writing',
  '在光标附近显示 Markdown 标记': 'Show Markdown markers near the cursor',
  '光标所在文字周围以淡色显示 ** / * / ~~ / ` 等标记（所见即所得）':
    'Show faint ** / * / ~~ / ` markers around the cursor text (WYSIWYG)',
  '选中文字时显示格式条': 'Show formatting bar when text is selected',
  '选中文字时在选区上方显示粗体/斜体/删除线/行内代码/高亮按钮':
    'Show bold/italic/strikethrough/inline code/highlight buttons above the selection',
  '斜杠菜单': 'Slash menu',
  '在空行输入 / 打开插入菜单（标题、列表、代码块、表格等）':
    'Type / on an empty line to open the insert menu (headings, lists, code blocks, tables, etc.)',
  '表情自动补全': 'Emoji autocomplete',
  '输入 :smile 时提示表情并插入（源码模式同样可用）':
    'Suggest emojis when typing :smile and insert on confirm (also works in source mode)',
  '自动补全括号和引号': 'Auto-pair brackets and quotes',
  '源码模式与代码块内输入括号/引号时自动配对': 'Automatically pair brackets and quotes in source mode and code blocks',
  '用 Markdown 符号包裹选中文字': 'Wrap selection with Markdown symbols',
  '选中文字后输入 * ` ~ = 或 $ 直接套用格式': 'With text selected, type * ` ~ = or $ to apply formatting',
  '段落首行缩进': 'Indent first line of paragraphs',
  '打字机模式下光标保持居中': 'Keep cursor centered in typewriter mode',
  '智能标点': 'Smart Punctuation',
  '智能引号': 'Smart Quotes',
  '打字时把直引号转换为弯引号': 'Convert straight quotes to curly quotes while typing',
  '智能破折号': 'Smart Dashes',
  '把 -- 转为 –，--- 转为 —': 'Convert -- to – and --- to —',
  '键入时检查拼写': 'Check spelling while typing',
  '显示行号': 'Show line numbers',
  '长行自动换行': 'Wrap long lines',
  '默认语言': 'Default language',
  '新建代码块没有语言时使用': 'Used for new code blocks without a language',
  '沿用上次使用的语言': 'Reuse last used language',
  '缩进宽度': 'Indent width',
  '2 个空格': '2 spaces',
  '3 个空格': '3 spaces',
  '4 个空格': '4 spaces',
  '复制与保存': 'Copy & Save',
  '复制时以 Markdown 源码作为纯文本': 'Copy as Markdown source in plain text',
  '复制选区时纯文本写入 Markdown 源码（粘贴到富文本编辑器仍保留格式）':
    'Write Markdown source to the plain-text clipboard when copying (rich-text paste still keeps formatting)',
  '新文件的换行符': 'Line ending for new files',
  '保存时在文末添加空行': 'Ensure a trailing newline on save',

  // ── 偏好设置：图像 ──
  '插入图片时': 'When inserting images',
  '本地图片': 'Local images',
  '保持原位置不动': 'Keep in original location',
  '复制到文档所在文件夹（./）': 'Copy to the document folder (./)',
  '复制到 ./assets 文件夹': 'Copy to ./assets folder',
  '复制到 ./${filename}.assets 文件夹': 'Copy to ./${filename}.assets folder',
  '复制到指定文件夹': 'Copy to a custom folder',
  '通过命令上传': 'Upload via command',
  '相对文档所在目录，或绝对路径。${filename} 是文档名。':
    'Relative to the document folder or an absolute path. ${filename} is the document name.',
  '优先使用相对路径': 'Prefer relative paths',
  '相对路径以 ./ 开头': 'Prefix relative paths with ./',
  '转义图片路径中的空格': 'Escape spaces in image paths',
  '图片上传': 'Image Upload',
  '上传命令': 'Upload command',
  '执行命令上传图片，并把图片路径追加为最后一个参数；从输出里提取 http(s) URL。':
    'Run the command to upload the image, appending the image path as the last argument; extracts an http(s) URL from its output.',
  '预设': 'Presets',

  // ── 偏好设置：Markdown ──
  '这里的改动会重新加载已打开的文档，让它们按新规则解析。':
    'Changes here reload open documents so they are parsed with the new rules.',
  '语法支持': 'Syntax Support',
  '内联公式': 'Inline Math',
  '下标': 'Subscript',
  '上标': 'Superscript',
  '高亮': 'Highlight',
  '表情短代码': 'Emoji shortcodes',
  '图表': 'Diagrams',
  '自动把网址转换为链接': 'Automatically turn URLs into links',
  '公式块自动编号': 'Auto-number math blocks',
  '换行': 'Line Breaks',
  '严格模式': 'Strict mode',
  '按 CommonMark 规范：单个换行渲染为空格（源码仍保留原换行）':
    'CommonMark behavior: single line breaks render as spaces (source keeps the line breaks)',
  '保留单换行符': 'Preserve single line breaks',
  '关闭后单个换行渲染为空格；源码仍保留原换行':
    'When off, single line breaks render as spaces; source keeps the line breaks',
  '写入文件的 Markdown': 'Markdown Written to Files',
  '标题样式': 'Heading style',
  '无序列表符号': 'Bullet list marker',

  // ── 偏好设置：导出 ──
  '导出使用的主题': 'Theme for export',
  '与编辑器一致': 'Same as editor',
  '导出完成后': 'After export',
  '在文件管理器中显示文件': 'Reveal file in file manager',
  '打开文件': 'Open file',
  '不执行任何操作': 'Do nothing',
  'PDF': 'PDF',
  '纸张大小': 'Paper size',
  '方向': 'Orientation',
  '纵向': 'Portrait',
  '横向': 'Landscape',
  '页边距': 'Margin',
  '页眉': 'Header',
  '页脚': 'Footer',
  '每个一级标题另起一页': 'Start a new page for each H1',
  'HTML 与图片': 'HTML & Images',
  '在 HTML 中内嵌本地图片': 'Embed local images in HTML',
  '让导出的文件可以独立使用。': 'Makes the exported file self-contained.',
  '保留大纲侧边栏': 'Keep outline sidebar',
  '导出带样式的 HTML 后，读者可随时显示或隐藏大纲。':
    'Readers can show or hide the outline after exporting styled HTML.',
  '大纲初始状态': 'Initial outline state',
  '大纲视图（可折叠）': 'Outline view (collapsible)',
  '全部展开': 'Expanded',
  '全部折叠': 'Collapsed',
  '图片分辨率': 'Image resolution',
  'Pandoc': 'Pandoc',
  '已找到。可以导出 Word、EPUB、LaTeX 等格式。': 'Found. You can export Word, EPUB, LaTeX, and more.',
  '未找到。Word 导出需要安装 Pandoc；EPUB、LaTeX 等格式同样需要。':
    'Not found. Word export requires Pandoc; EPUB, LaTeX, and others do too.',
  '检测中…': 'Checking…',
  '已安装': 'Installed',
  '未安装': 'Not installed',
  '获取 Pandoc': 'Get Pandoc',
  'Pandoc 路径': 'Pandoc path',
  '留空则自动从 PATH 查找。': 'Leave empty to find it in PATH automatically.',

  // ── 偏好设置：文件 ──
  '新文件': 'New Files',
  '默认扩展名': 'Default extension',
  '文件侧边栏': 'File Sidebar',
  '显示': 'Show',
  '仅 Markdown 文件': 'Markdown files only',
  '所有文件': 'All files',
  '匹配 Glob 的文件': 'Files matching a glob',
  'Glob 表达式': 'Glob pattern',
  '例如 **/*.{md,txt} 或 docs/**': 'e.g. **/*.{md,txt} or docs/**',
  '显示隐藏文件': 'Show hidden files',
  '文件夹优先': 'Folders first',
  '排序方式': 'Sort by',
  '名称（自然顺序）': 'Name (natural)',
  '名称': 'Name',
  '修改时间': 'Modified time',
  '创建时间': 'Created time',
  '升序': 'Ascending',
  '降序': 'Descending',

  // ── 历史版本 ──
  '当前文档：{path}': 'Current document: {path}',
  '当前文档尚未保存，没有历史版本。': 'The current document is not saved yet, so there is no version history.',
  '正在读取历史版本…': 'Loading version history…',
  '还没有历史版本。再次保存后，上一版内容会出现在这里。':
    'No version history yet. Save again and the previous version will appear here.',
  '恢复中…': 'Restoring…',
  '恢复此版本': 'Restore This Version',

  // ── 关于 / 快捷键 ──
  '对标 Typora 的自用桌面 Markdown 编辑器': 'A personal desktop Markdown editor inspired by Typora',
  '版本 {version}': 'Version {version}',
  '打开 / 保存 / 另存为 / 新建': 'Open / Save / Save As / New',
  '切换源代码模式': 'Toggle source code mode',
  '切换分栏预览模式': 'Toggle split preview mode',
  '大纲 / 文件': 'Outline / Files',
  '粗体 / 斜体': 'Bold / Italic',
  '一到六级标题 / 正文': 'Headings 1–6 / Paragraph',
  '引用 / 代码块': 'Blockquote / Code block',
  '撤销 / 重做': 'Undo / Redo',
  '打开对应菜单（文件/编辑/段落/格式/视图/主题/帮助）':
    'Open the corresponding menu (File/Edit/Paragraph/Format/View/Themes/Help)',

  // ── 编辑器交互 ──
  '标题 1': 'Heading 1',
  '标题 2': 'Heading 2',
  '标题 3': 'Heading 3',
  '分割线': 'Horizontal Rule',
  '粗体 (Ctrl+B)': 'Bold (Ctrl+B)',
  '斜体 (Ctrl+I)': 'Italic (Ctrl+I)',
  '复制': 'Copy',
  '图表渲染超时——请截图反馈': 'Diagram rendering timed out — please report with a screenshot',
  '图表渲染失败：SVG 解析不出来——请截图反馈':
    'Diagram rendering failed: could not parse SVG — please report with a screenshot',
  '图表渲染失败：{message}': 'Diagram rendering failed: {message}',
  '公式渲染失败：{message}': 'Formula rendering failed: {message}',
  'HTML': 'HTML',
  '跟随系统语言；可切换简体中文 / English': 'Follow the system language, or choose 简体中文 / English',
  'GB18030（GBK）': 'GB18030 (GBK)',
  '快速打开…': 'Open Quickly…',
  'Alt+F 等': 'Alt+F etc.',
  '支持占位符：${title} / ${pageNo} / ${totalPages} / ${date}': 'Placeholders: ${title} / ${pageNo} / ${totalPages} / ${date}',
  '检查更新失败：返回的版本信息格式不正确': 'Update check failed: invalid version info returned',
  '检查更新失败：更新地址无效': 'Update check failed: invalid update URL',
}

/** 当前解析后的界面语言（zh / en） */
export function currentLang(): Lang {
  return resolveLang()
}

/** 同步 <html lang>（切换语言时由 App 调用） */
export function applyDocumentLang(): void {
  if (typeof document === 'undefined') return
  document.documentElement.lang = currentLang() === 'zh' ? 'zh-CN' : 'en'
}

function format(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template
  return template.replace(/\{(\w+)\}/g, (m, key: string) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : m,
  )
}

/** 取当前语言的文案；vars 会替换 `{name}` 占位符 */
export function t(
  zh: string,
  vars?: Record<string, string | number>,
  enOverride?: string,
): string {
  const template =
    currentLang() === 'en'
      ? (enOverride ?? (Object.prototype.hasOwnProperty.call(EN, zh) ? EN[zh] : zh))
      : zh
  return format(template, vars)
}

/** React 组件用：语言变化时重渲染，并返回 t（订阅设置，快照是解析后的语言字符串） */
export function useI18n(): { lang: Lang; t: typeof t } {
  useSyncExternalStore(subscribeSettings, currentLang, currentLang)
  return { lang: currentLang(), t }
}

/** 把 Rust 后端常见的中文错误前缀翻成英文（未知错误原样返回） */
const ERROR_RULES: [RegExp, string][] = [
  [/^读取失败 (.+?): UTF-8 BOM 文件包含无效字节$/s, 'Failed to read $1: UTF-8 BOM file contains invalid bytes'],
  [/^读取失败 (.+?): 文件不是有效的 UTF-8 或 GB18030 文本$/s, 'Failed to read $1: file is not valid UTF-8 or GB18030 text'],
  [/^读取失败 (.+?): (.+)$/s, 'Failed to read $1: $2'],
  [/^写入失败 (.+?): (.+)$/s, 'Failed to write $1: $2'],
  [/^保存失败 (.+?): (.+)$/s, 'Failed to save $1: $2'],
  [/^读取目录失败 (.+?): (.+)$/s, 'Failed to read folder $1: $2'],
  [/^读取文件信息失败 (.+?): (.+)$/s, 'Failed to read file info $1: $2'],
  [/^读取修改时间失败 (.+?): (.+)$/s, 'Failed to read modification time $1: $2'],
  [/^重命名失败 (.+?) → (.+?): (.+)$/s, 'Failed to rename $1 → $2: $3'],
  [/^删除失败 (.+?): (.+)$/s, 'Failed to delete $1: $2'],
  [/^不支持的字符集: (.+)$/s, 'Unsupported encoding: $1'],
  [/^目标路径已存在: (.+)$/s, 'Target path already exists: $1'],
  [/^无法定位配置目录: (.+)$/s, 'Cannot locate config directory: $1'],
  [/^创建配置目录失败: (.+)$/s, 'Failed to create config directory: $1'],
  [/^启动文件监听失败: (.+)$/s, 'Failed to start file watcher: $1'],
  [/^监听目录失败 (.+?): (.+)$/s, 'Failed to watch folder $1: $2'],
  [/^启动 Pandoc 失败: (.+)$/s, 'Failed to start Pandoc: $1'],
  [/^等待 Pandoc 失败: (.+)$/s, 'Failed to wait for Pandoc: $1'],
  [/^写入 Pandoc 失败: (.+)$/s, 'Failed to write to Pandoc: $1'],
  [/^Pandoc 导出失败: (.+)$/s, 'Pandoc export failed: $1'],
  [/^Pandoc 导入失败: (.+)$/s, 'Pandoc import failed: $1'],
  [/^Pandoc 输出不是合法 UTF-8: (.+)$/s, 'Pandoc output is not valid UTF-8: $1'],
  [/^检查更新失败: (.+)$/s, 'Update check failed: $1'],
  [/^解析更新信息失败: (.+)$/s, 'Failed to parse update info: $1'],
  [/^序列化更新信息失败: (.+)$/s, 'Failed to serialize update info: $1'],
  [/^无法从路径取文件名: (.+)$/s, 'Cannot get file name from path: $1'],
  [/^复制图片失败 (.+?): (.+)$/s, 'Failed to copy image $1: $2'],
  [/^图片数据解码失败: (.+)$/s, 'Failed to decode image data: $1'],
  [/^创建图片目录失败: (.+)$/s, 'Failed to create image folder: $1'],
  [/^图片写入失败: (.+)$/s, 'Failed to write image: $1'],
  [/^创建上传临时目录失败: (.+)$/s, 'Failed to create upload temp folder: $1'],
  [/^写上传临时文件失败: (.+)$/s, 'Failed to write upload temp file: $1'],
  [/^上传的图片不存在: (.+)$/s, 'Image to upload does not exist: $1'],
  [/^上传命令失败: (.+)$/s, 'Upload command failed: $1'],
  [/^上传命令失败（退出码 (.+?)）$/s, 'Upload command failed (exit code $1)'],
  [/^上传命令没有输出 URL$/s, 'Upload command did not output a URL'],
  [/^上传命令输出里没有 URL: (.+)$/s, 'Upload command output contains no URL: $1'],
  [/^无效的历史版本标识$/s, 'Invalid history version id'],
  [/^读取历史版本失败: (.+)$/s, 'Failed to read history version: $1'],
  [/^写入历史版本失败: (.+)$/s, 'Failed to write history version: $1'],
  [/^创建历史目录失败: (.+)$/s, 'Failed to create history folder: $1'],
  [/^创建快照目录失败: (.+)$/s, 'Failed to create snapshot folder: $1'],
  [/^序列化快照失败: (.+)$/s, 'Failed to serialize snapshot: $1'],
  [/^写入快照失败: (.+)$/s, 'Failed to write snapshot: $1'],
  [/^删除快照失败: (.+)$/s, 'Failed to delete snapshot: $1'],
  [/^写入最近文件失败: (.+)$/s, 'Failed to write recent files: $1'],
]

export function localizeError(message: string): string {
  if (currentLang() === 'zh') return message
  for (const [re, rep] of ERROR_RULES) {
    if (re.test(message)) return message.replace(re, rep)
  }
  return message
}
