// Tauri IPC 封装层：所有跨端调用收口在这里，前端其余代码不直接碰 invoke
import { invoke as invokeRaw } from '@tauri-apps/api/core'
import { ask as askDialog, open as openDialog, save as saveDialog } from '@tauri-apps/plugin-dialog'
import type { TextEncoding } from '../encoding.ts'
import { localizeError, t } from '../i18n.ts'

/** 所有 IPC 调用统一从这里走：把 Rust 后端的错误文本本地化后再抛给调用方 */
async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invokeRaw<T>(cmd, args)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    throw new Error(localizeError(message))
  }
}

const MD_FILTERS = [{ name: 'Markdown', extensions: ['md', 'markdown'] }]
/** 导出 HTML 用；saveFileDialog 默认还是 Markdown 过滤器 */
export const HTML_FILTERS = [{ name: 'HTML', extensions: ['html', 'htm'] }]
const PDF_FILTERS = [{ name: 'PDF', extensions: ['pdf'] }]

export interface FileContent {
  content: string
  /** 修改时间（毫秒，UNIX 纪元） */
  mtime: number
  /** 读入时识别到的字符集 */
  encoding?: TextEncoding
}

export interface WriteResult {
  mtime: number
  /** 实际落盘的字符集（GB18030 无法表示时可能回退为 utf8） */
  encoding: TextEncoding
}

/** 崩溃恢复快照 */
export interface SnapshotImage {
  name: string
  /** base64（不带 data: 前缀） */
  data: string
  mime: string
}

export interface SnapshotTab {
  /** 快照对应的文件路径，未命名文档为 null */
  path: string | null
  content: string
  savedContent: string
  mtime: number | null
  caret: number | null
  images: SnapshotImage[]
  /** 文档行尾序列（旧快照缺失时按 lf 处理） */
  lineEnding?: 'lf' | 'crlf'
  savedLineEnding?: 'lf' | 'crlf'
  encoding?: TextEncoding
  savedEncoding?: TextEncoding
}

export interface Snapshot {
  /** 旧版单页字段（兼容旧 snapshot.json） */
  path?: string | null
  content?: string
  tabs?: SnapshotTab[]
  active?: number
}

export function readFile(path: string): Promise<FileContent> {
  return invoke<FileContent>('read_file', { path })
}

/** 按指定编码重新读取文件（用于「选择编码重新打开」） */
export function readFileWithEncoding(path: string, encoding: string): Promise<FileContent> {
  return invoke<FileContent>('read_file_with_encoding', { path, encoding })
}

/** 取走系统「打开方式」/ 文件关联传入的待打开文件（首次启动从 argv 入队） */
export function takeLaunchFiles(): Promise<string[]> {
  return invoke<string[]>('take_launch_files')
}

export function clearRecentFiles(): Promise<void> {
  return invoke('clear_recent_files')
}

export function newWindow(): Promise<void> {
  return invoke('new_window')
}

/** 侧栏新建文件/文件夹 */
export function createTreeEntry(parent: string, name: string, isDir: boolean): Promise<string> {
  return invoke<string>('create_tree_entry', { parent, name, isDir })
}

/** 为「创建副本」生成同目录不冲突的新路径 */
export function uniqueDuplicatePath(path: string): Promise<string> {
  return invoke<string>('unique_duplicate_path', { path })
}

/** 保存文件；不传 encoding 时沿用该路径读入时记住的字符集。返回新的 mtime 与实际字符集 */
export function writeFile(
  path: string,
  content: string,
  encoding?: TextEncoding,
  /** 独占新建：目标已存在直接失败（不覆盖） */
  exclusive?: boolean,
): Promise<WriteResult> {
  const args: Record<string, unknown> = { path, content }
  if (encoding) args.encoding = encoding
  if (exclusive) args.exclusive = true
  return invoke<WriteResult>('write_file', args)
}

export interface HistoryVersion {
  id: string
  timestamp: number
  size: number
}

/** 保存当前文件的历史版本（保存前由前端调用；旧版本放在 app_config_dir/history） */
export function saveHistoryVersion(path: string, content: string, limit: number): Promise<void> {
  return invoke('save_history_version', { path, content, limit })
}

export function listHistoryVersions(path: string): Promise<HistoryVersion[]> {
  return invoke<HistoryVersion[]>('list_history_versions', { path })
}

export function readHistoryVersion(path: string, id: string): Promise<string> {
  return invoke<string>('read_history_version', { path, id })
}

/** 文件当前 mtime；文件不存在返回 null */
export function statMtime(path: string): Promise<number | null> {
  return invoke<number | null>('stat_mtime', { path })
}

export function writeSnapshot(snapshot: Snapshot): Promise<void> {
  return invoke('write_snapshot', { snapshot })
}

export function readSnapshot(): Promise<Snapshot | null> {
  return invoke<Snapshot | null>('read_snapshot')
}

export function clearSnapshot(): Promise<void> {
  return invoke('clear_snapshot')
}

/** 文件树节点（文件夹懒加载：展开时再读一层） */
export interface FileNode {
  name: string
  path: string
  is_dir: boolean
  has_sub: boolean
}

/** 读一层目录：文件夹在前、文件在后，自然排序 */
export interface TreeOptions {
  filter?: 'markdown' | 'all' | 'custom'
  glob?: string
  showHidden?: boolean
  foldersFirst?: boolean
  sort?: 'natural' | 'name' | 'mtime' | 'ctime'
  sortDir?: 'asc' | 'desc'
}

export function readDirTree(path: string, opts?: TreeOptions): Promise<FileNode[]> {
  return invoke<FileNode[]>('read_dir_tree', opts ? { path, opts } : { path })
}


export function getRecentFiles(): Promise<string[]> {
  return invoke<string[]>('get_recent_files')
}
export function pushRecentFile(path: string): Promise<void> {
  return invoke('push_recent_file', { path })
}

function singlePath(result: string | string[] | null): string | null {
  return typeof result === 'string' ? result : null
}

/** 返回选中文件的绝对路径，取消返回 null */
export function openFileDialog(): Promise<string | null> {
  return openDialog({ multiple: false, directory: false, filters: MD_FILTERS }).then(singlePath)
}

const IMAGE_FILTERS = [
  { name: '图片', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'] },
]

/** 菜单「格式 → 图片…」选图片用 */
export function openImageDialog(): Promise<string | null> {
  return openDialog({
    multiple: false,
    directory: false,
    filters: IMAGE_FILTERS,
  }).then(singlePath)
}

/** 返回导出的保存路径（图片导出用），取消返回 null */
export function saveImageDialog(): Promise<string | null> {
  return saveDialog({ filters: [{ name: 'PNG 图片', extensions: ['png'] }] })
}

/** 返回选中的文件夹路径，取消返回 null */
export function openFolderDialog(): Promise<string | null> {
  return openDialog({ multiple: false, directory: true }).then(singlePath)
}

/** 返回保存路径，取消返回 null；导出 HTML 时传 HTML_FILTERS */
export function saveFileDialog(
  filters = MD_FILTERS,
  defaultPath?: string,
): Promise<string | null> {
  return saveDialog({ filters, defaultPath })
}

/** 同步原生菜单的勾选 / 可用 / 最近使用的文件（Rust 侧 src-tauri/src/menu.rs 的 update_menu） */
/** 切换原生菜单语言（zh / en）；重建菜单后调用 updateMenu 会同步到新句柄 */
export function setMenuLanguage(lang: string): Promise<void> {
  return invoke('set_menu_language', { lang })
}

/** 原生确认弹窗（plugin-dialog ask）：返回 true = 用户点确定 */
export function confirmDialog(
  message: string,
  options?: { title?: string; kind?: 'info' | 'warning' | 'error'; okLabel?: string; cancelLabel?: string },
): Promise<boolean> {
  return askDialog(message, options)
}

export function updateMenu(state: {
  canEdit: boolean
  themeId: string
  sidebarVisible: boolean
  sidebarTab: string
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
  hasLastExport: boolean
  recentFiles: string[]
  recentFolders: string[]
  spellCheck: boolean
  spellCheckGrammar: boolean
  autoCorrectSpelling: boolean
  spellCheckLanguage: string
  smartQuotes: boolean
  smartDashes: boolean
  smartPunctuationMode: 'input' | 'render'
  showLineBreaks: boolean
  unicodePunctuation: boolean
  indentFirstLine: boolean
  preserveLineBreaks: boolean
  lineEnding: string
  hasFolder: boolean
  pinnedFiles: string[]
  pinnedFolders: string[]
  allowDevTools: boolean
  /** 当前是所见即所得模式（源码/分栏模式下大量富文本命令未实现／不可用） */
  wysiwyg: boolean
}): Promise<void> {
  // Rust 侧收的是一个 MenuSync 结构体（避开 clippy 的 too_many_arguments），所以包一层 sync
  return invoke('update_menu', { sync: state })
}

// ── 用户主题（「打开主题文件夹」相关）──

export interface UserTheme {
  /** user: 前缀区分内置主题 */
  id: string
  label: string
  css: string
}

/** 用户主题目录（不存在会创建），返回绝对路径 */
export function themesDir(): Promise<string> {
  return invoke<string>('themes_dir')
}

/** 读用户主题目录里的 *.css */
export function listUserThemes(): Promise<UserTheme[]> {
  return invoke<UserTheme[]>('list_user_themes')
}

/** 插入图片：把外部文件复制到 文档目录/assets/，返回相对路径 */
export function copyImage(dir: string, src: string, subdir?: string): Promise<string> {
  return invoke<string>('copy_image', { dir, src, subdir: subdir ?? null })
}

/** 上传图片：执行偏好设置里的上传命令，返回图片 URL（src 是外部文件；data/name 是内存图片） */
export function uploadImage(
  command: string,
  opts: { src?: string; data?: string; name?: string },
): Promise<string> {
  return invoke<string>('upload_image', {
    command,
    src: opts.src ?? null,
    data: opts.data ?? null,
    name: opts.name ?? null,
  })
}

export interface UploadImageHttpOptions {
  endpoint: string
  field?: string
  token?: string
  tokenHeader?: string
  tokenPrefix?: string
  extraHeaders?: string
  responsePath?: string
  src?: string
  data?: string
  name?: string
}

/** 内置 HTTP 图床上传（multipart/form-data，返回解析出的图片 URL） */
export function uploadImageHttp(opts: UploadImageHttpOptions): Promise<string> {
  return invoke<string>('upload_image_http', {
    endpoint: opts.endpoint,
    field: opts.field ?? null,
    token: opts.token ?? null,
    tokenHeader: opts.tokenHeader ?? null,
    tokenPrefix: opts.tokenPrefix ?? null,
    extraHeaders: opts.extraHeaders ?? null,
    responsePath: opts.responsePath ?? null,
    src: opts.src ?? null,
    data: opts.data ?? null,
    name: opts.name ?? null,
  })
}

const DOCX_FILTERS = [{ name: 'Word', extensions: ['docx'] }]
const EPUB_FILTERS = [{ name: 'EPUB', extensions: ['epub'] }]
const LATEX_FILTERS = [{ name: 'LaTeX', extensions: ['tex'] }]
const ODT_FILTERS = [{ name: 'OpenOffice', extensions: ['odt'] }]
const RTF_FILTERS = [{ name: 'RTF', extensions: ['rtf'] }]
const MEDIAWIKI_FILTERS = [{ name: 'Media Wiki', extensions: ['wiki'] }]
const RST_FILTERS = [{ name: 'reStructuredText', extensions: ['rst'] }]
const TEXTILE_FILTERS = [{ name: 'Textile', extensions: ['textile'] }]
const OPML_FILTERS = [{ name: 'OPML', extensions: ['opml'] }]
export const PANDOC_EXPORT_FORMATS = [
  'docx',
  'epub',
  'latex',
  'odt',
  'rtf',
  'mediawiki',
  'rst',
  'textile',
  'opml',
] as const
export type PandocExportFormat = (typeof PANDOC_EXPORT_FORMATS)[number]
export const PANDOC_FILTERS: Record<
  PandocExportFormat,
  { name: string; extensions: string[] }[]
> = {
  docx: DOCX_FILTERS,
  epub: EPUB_FILTERS,
  latex: LATEX_FILTERS,
  odt: ODT_FILTERS,
  rtf: RTF_FILTERS,
  mediawiki: MEDIAWIKI_FILTERS,
  rst: RST_FILTERS,
  textile: TEXTILE_FILTERS,
  opml: OPML_FILTERS,
}

/** 导出 Word/EPUB/LaTeX：调系统 Pandoc。失败错误含 PANDOC_MISSING = 没装 pandoc */
export function exportPandoc(
  format: string,
  target: string,
  markdown: string,
  resourceDir?: string,
  pandoc?: string,
  extraArgs?: string[],
  standalone?: boolean,
): Promise<void> {
  return invoke('export_pandoc', {
    format,
    target,
    markdown,
    resourceDir,
    pandoc: pandoc?.trim() || null,
    extraArgs: extraArgs ?? null,
    standalone: standalone ?? null,
  })
}

/** 快速打开：递归列出目录下的 Markdown/文本文件（truncated=达到上限，结果不全） */
export interface MarkdownList {
  files: string[]
  truncated: boolean
}

export function listMarkdownFiles(root: string): Promise<MarkdownList> {
  return invoke<MarkdownList>('list_markdown_files', { root })
}

export interface DocEntry {
  path: string
  excerpt: string
  mtime: number | null
}

/** 文档列表（侧栏文件 tab 的扁平列表）：文件 + 摘要 + 修改时间 */
export function listDocuments(root: string, opts?: TreeOptions): Promise<DocEntry[]> {
  return invoke<DocEntry[]>('list_documents', opts ? { root, opts } : { root })
}

/** 「文件 → 导入」：这些格式走系统 Pandoc 转成 markdown */
export type PandocImportFormat =
  | 'docx'
  | 'latex'
  | 'html'
  | 'epub'
  | 'rst'
  | 'org'
  | 'mediawiki'
  | 'textile'
  | 'opml'
export const IMPORT_FILTERS: Record<
  PandocImportFormat,
  { name: string; extensions: string[] }[]
> = {
  docx: [{ name: 'Word', extensions: ['docx'] }],
  latex: [{ name: 'LaTeX', extensions: ['tex', 'latex'] }],
  html: [{ name: 'HTML', extensions: ['html', 'htm'] }],
  epub: [{ name: 'EPUB', extensions: ['epub'] }],
  rst: [{ name: 'reStructuredText', extensions: ['rst', 'rest'] }],
  org: [{ name: 'Org', extensions: ['org'] }],
  mediawiki: [{ name: 'Media Wiki', extensions: ['wiki', 'dokuwiki'] }],
  textile: [{ name: 'Textile', extensions: ['textile'] }],
  opml: [{ name: 'OPML', extensions: ['opml'] }],
}

/** 按指定过滤器选文件（导入用） */
export function openFileWithFilters(
  filters: { name: string; extensions: string[] }[],
): Promise<string | null> {
  return openDialog({ multiple: false, directory: false, filters }).then(singlePath)
}

/** 导入：让 Pandoc 把 source 转成 markdown 文本返回。错误含 PANDOC_MISSING = 没装 pandoc */
export function importPandoc(format: string, source: string, pandoc?: string): Promise<string> {
  return invoke<string>('import_pandoc', { format, source, pandoc: pandoc?.trim() || null })
}

/** 开始监听某文件的外部改动（替换上一次的监听）；事件名 inkmark://file-changed */
export function watchFile(path: string): Promise<void> {
  return invoke('watch_file', { path })
}

/** 单个平台的更新包（latest.json 的 downloads[platformKey]） */
export interface UpdateDownload {
  url: string
  fileName?: string
  /** 更新包 MD5（32 位十六进制），下载完成后强制校验 */
  md5: string
  /** 更新包大小（字节），必须大于 0 且与下载结果一致 */
  size: number
}

/** 检查更新：从指定 URL 拉一个 JSON（{version, url, notes, downloads}），失败抛错 */
export interface UpdateInfo {
  version: string
  url: string
  notes?: string
  downloads?: Record<string, UpdateDownload>
}

function isSafeUpdateFileName(name: unknown): name is string | null | undefined {
  if (name === null || name === undefined) return true
  if (typeof name !== 'string') return false
  return (
    name.length > 0 &&
    name !== '.' &&
    name !== '..' &&
    !/[\\/]/.test(name) &&
    !name.includes('..')
  )
}

function isUpdateDownload(v: unknown): v is UpdateDownload {
  if (typeof v !== 'object' || v === null) return false
  const o = v as Record<string, unknown>
  const url = typeof o.url === 'string' ? o.url : ''
  return (
    url === url.trim() &&
    /^https:\/\//i.test(url) &&
    isSafeUpdateFileName(o.fileName) &&
    typeof o.md5 === 'string' &&
    o.md5 === o.md5.trim() &&
    /^[0-9a-f]{32}$/i.test(o.md5) &&
    typeof o.size === 'number' &&
    Number.isSafeInteger(o.size) &&
    o.size > 0
  )
}

function isUpdateInfo(v: unknown): v is UpdateInfo {
  if (typeof v !== 'object' || v === null) return false
  const o = v as Record<string, unknown>
  if (
    typeof o.version !== 'string' ||
    o.version.length === 0 ||
    typeof o.url !== 'string' ||
    o.url.length === 0 ||
    o.url !== o.url.trim() ||
    !/^https:\/\//i.test(o.url) ||
    (o.notes !== null && o.notes !== undefined && typeof o.notes !== 'string')
  ) {
    return false
  }
  if (o.downloads === null || o.downloads === undefined) return true
  if (typeof o.downloads !== 'object' || Array.isArray(o.downloads)) return false
  return Object.values(o.downloads as Record<string, unknown>).every(isUpdateDownload)
}

export async function checkUpdate(url: string): Promise<UpdateInfo> {
  if (url !== url.trim() || !/^https:\/\//i.test(url)) {
    throw new Error(t('检查更新失败：更新地址无效'))
  }
  const v = await invoke<unknown>('check_update', { url })
  if (!isUpdateInfo(v)) throw new Error(t('检查更新失败：返回的版本信息格式不正确'))
  return v
}

/** 当前平台/架构对应的更新包键（与 latest.json 的 downloads 对应） */
export function updateTarget(): Promise<string> {
  return invoke<string>('update_target')
}

/** 应用内更新：下载安装包到本地缓存并返回路径；进度通过 inkmark://update-progress 事件上报 */
export function downloadUpdate(
  url: string,
  md5: string,
  size: number,
  fileName?: string | null,
): Promise<string> {
  // 入口再校验一次：下载参数可能来自调用方而非只经过 isUpdateDownload 的清单
  if (!isUpdateDownload({ url, md5, size, fileName: fileName ?? undefined })) {
    return Promise.reject(new Error(t('更新包信息格式不正确')))
  }
  return invoke<string>('download_update', {
    url,
    fileName: fileName ?? null,
    md5,
    size,
  })
}

/** 启动下载好的更新包并重启应用（Windows 静默原地升级） */
export function restartUpdate(path: string): Promise<void> {
  return invoke('restart_update', { path })
}

export interface UpdateProgress {
  downloaded: number
  total: number | null
  percent: number | null
  done: boolean
}

/** 侧栏「重命名」：同目录改名（目标已存在会被 Rust 拒绝） */
export function renamePath(oldPath: string, newPath: string): Promise<void> {
  return invoke('rename_path', { old: oldPath, new: newPath })
}

/** 侧栏「删除」：移到系统回收站 */
export function deletePath(path: string): Promise<void> {
  return invoke('delete_path', { path })
}

/** 未保存文档插入图片时，先把文件读成 base64 暂存内存（和粘贴图片同一条路） */
export function readFileBase64(path: string): Promise<string> {
  return invoke<string>('read_file_base64', { path })
}

/** 导出图片用：base64 → 文件 */
export function writeBase64File(path: string, data: string): Promise<void> {
  return invoke('write_base64_file', { path, data })
}

/** 返回 PDF 导出的保存路径，取消返回 null */
export function savePdfDialog(): Promise<string | null> {
  return saveDialog({ filters: PDF_FILTERS })
}

/**
 * 原生「导出 PDF」：后端按平台调引擎自己的打印到 PDF
 * （Windows = WebView2 PrintToPdf，与 Typora 在 Electron 里的 printToPDF 等价），
 * **不是**让你在系统打印对话框里自己选打印机。
 */
export interface PdfExportOptions {
  pageSize?: 'A4' | 'A3' | 'A5' | 'Letter' | 'Legal' | 'Tabloid'
  landscape?: boolean
  marginMm?: number
  /** 页眉模板：${title} / ${pageNo} / ${totalPages} / ${date} / ${url}（仅 Windows 原生导出） */
  header?: string
  /** 页脚模板（同上） */
  footer?: string
  /** 文档标题（Linux/macOS overlay 展开 ${title} 用） */
  title?: string
}

export function exportPdfNative(path: string, options?: PdfExportOptions): Promise<void> {
  return invoke('export_pdf', options ? { path, options } : { path })
}

/** Windows 支持直接写 PDF；Linux/macOS 回退系统打印对话框（不先让用户选不存在的输出路径） */
export function pdfExportNativeSupported(): Promise<boolean> {
  return invoke<boolean>('pdf_export_native').catch((err) => {
    console.warn('[ipc] pdf_export_native failed', err)
    return false
  })
}

// ── 侧栏「查找」tab 的全局搜索 ──

export interface SearchHit {
  path: string
  line: number
  text: string
  /** 该行首个可见匹配在文件内的出现序号（0 基）；`null` 表示只在 Markdown 源语法里命中（WYSIWYG 无对应文本） */
  occurrence?: number | null
}

export interface SearchResult {
  hits: SearchHit[]
  truncated: boolean
}

export interface FolderSearchOptions {
  caseSensitive: boolean
  wholeWord: boolean
  regex: boolean
}

export function searchInFolder(
  root: string,
  query: string,
  options?: FolderSearchOptions,
): Promise<SearchResult> {
  return invoke<SearchResult>('search_in_folder', { root, query, options: options ?? null })
}

/** 粘贴图片落盘到 doc目录/assets/，返回相对路径 */
export function saveImage(
  dir: string,
  name: string,
  data: string,
  subdir?: string,
): Promise<string> {
  return invoke<string>('save_image', { dir, name, data, subdir: subdir ?? null })
}




export interface SystemInfo {
  os: string
  arch: string
}

/** 当前系统平台/架构（关于面板显示用；Rust std::env::consts） */
export function systemInfo(): Promise<SystemInfo> {
  return invoke<SystemInfo>('system_info')
}


/** 检测 pandoc 是否可用（export 分类的状态徽章；自定义路径可为空） */
export function pandocStatus(pandocPath?: string): Promise<boolean> {
  return invoke<boolean>('pandoc_status', { pandoc: pandocPath || null })
}
