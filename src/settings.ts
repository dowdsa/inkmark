import { useSyncExternalStore } from 'react'

/**
 * 偏好设置（2026-12-24 复刻 Inkora 0.3.1 偏好设置，除「外观」外的全部项）。
 *
 * 结构与默认值镜像 Inkora 的 settings.json 字段（general/editor/image/markdown/export/files）；
 * 存取都在 localStorage 的 `inkmark.settings.v1`。第一次运行时会从 inkmark 旧版分散的
 * localStorage 键（inkmark.spellcheck / inkmark.codeIndent / inkmark.syntax.* 等）迁移过来。
 * 设置面板 `src/panels.tsx` 的 PrefsPanel 直接 `updateSettings({...})`；组件用 `useSettings()` 订阅。
 * 非 React 模块（序列化器、图像逻辑等）用 `getSettings()` 读取当前快照。
 */

export type Select2<T extends string | number> = T

export interface AppSettings {
  general: {
    /** 界面语言：system / zh / en —— 仅保留字段，界面目前固定简体中文（面板里禁用标注） */
    language: string
    /** 启动时：restore 恢复上次打开的文件和文件夹 / new 新建一个文档 / folder 打开指定文件夹 */
    onLaunch: 'restore' | 'new' | 'folder'
    launchFolder: string
    autoSave: boolean
    /** 自动保存延迟（毫秒，500–60000） */
    autoSaveDelay: number
    saveOnSwitch: boolean
    recoverDrafts: boolean
    /** 保留版本历史（未实现，面板里禁用标注） */
    keepHistory: boolean
    historyLimit: number
    saveRecent: boolean
  }
  editor: {
    indentSize: 2 | 3 | 4
    autoPairBrackets: boolean
    autoPairMarkdown: boolean
    smartQuotes: boolean
    smartDashes: boolean
    spellCheck: boolean
    typingSound: boolean
    typewriterCenter: boolean
    codeLineNumbers: boolean
    codeWrap: boolean
    defaultCodeLang: string
    rememberCodeLang: boolean
    copyAsMarkdown: boolean
    lineEnding: 'lf' | 'crlf'
    finalNewline: boolean
    syntaxHints: boolean
    emojiAutocomplete: boolean
    slashMenu: boolean
    bubbleMenu: boolean
    indentFirstLine: boolean
  }
  markdown: {
    strict: boolean
    headingStyle: 'atx' | 'setext'
    bulletMarker: '-' | '*' | '+'
    inlineMath: boolean
    subscript: boolean
    superscript: boolean
    highlight: boolean
    diagrams: boolean
    emoji: boolean
    autoLink: boolean
    preserveLineBreaks: boolean
    mathNumbering: boolean
  }
  image: {
    insertAction: 'none' | 'copyCurrent' | 'copyAssets' | 'copyNamedAssets' | 'custom' | 'upload'
    customFolder: string
    preferRelative: boolean
    addDotSlash: boolean
    autoEscape: boolean
    uploadCommand: string
  }
  export: {
    pdfPageSize: 'A4' | 'A3' | 'A5' | 'Letter' | 'Legal' | 'Tabloid'
    pdfMargin: number
    pdfLandscape: boolean
    pdfHeader: string
    pdfFooter: string
    pdfPageBreakH1: boolean
    exportTheme: string
    htmlEmbedImages: boolean
    htmlOutline: boolean
    htmlOutlineMode: 'twoLevels' | 'expanded' | 'collapsed'
    imageScale: 1 | 2 | 3
    pandocPath: string
    afterExport: 'reveal' | 'open' | 'none'
  }
  files: {
    defaultExt: 'md' | 'markdown' | 'txt'
    filter: 'markdown' | 'all' | 'custom'
    glob: string
    showHidden: boolean
    sort: 'natural' | 'name' | 'mtime' | 'ctime'
    sortDir: 'asc' | 'desc'
    foldersFirst: boolean
  }
}

export const DEFAULT_SETTINGS: AppSettings = {
  general: {
    language: 'system',
    onLaunch: 'restore',
    launchFolder: '',
    autoSave: false,
    autoSaveDelay: 1500,
    saveOnSwitch: false,
    recoverDrafts: true,
    keepHistory: true,
    historyLimit: 40,
    saveRecent: true,
  },
  editor: {
    indentSize: 2,
    autoPairBrackets: true,
    autoPairMarkdown: true,
    smartQuotes: false,
    smartDashes: false,
    spellCheck: true,
    typingSound: false,
    typewriterCenter: true,
    codeLineNumbers: false,
    codeWrap: true,
    defaultCodeLang: '',
    rememberCodeLang: true,
    copyAsMarkdown: true,
    lineEnding: 'lf',
    finalNewline: false,
    syntaxHints: true,
    emojiAutocomplete: true,
    slashMenu: true,
    bubbleMenu: true,
    indentFirstLine: false,
  },
  markdown: {
    strict: false,
    headingStyle: 'atx',
    bulletMarker: '-',
    inlineMath: false,
    subscript: false,
    superscript: false,
    highlight: false,
    diagrams: true,
    emoji: false,
    autoLink: true,
    preserveLineBreaks: true,
    mathNumbering: false,
  },
  image: {
    insertAction: 'copyAssets',
    customFolder: './images',
    preferRelative: true,
    addDotSlash: false,
    autoEscape: true,
    uploadCommand: '',
  },
  export: {
    pdfPageSize: 'A4',
    pdfMargin: 18,
    pdfLandscape: false,
    pdfHeader: '',
    pdfFooter: '',
    pdfPageBreakH1: false,
    exportTheme: 'current',
    htmlEmbedImages: true,
    htmlOutline: false,
    htmlOutlineMode: 'twoLevels',
    imageScale: 2,
    pandocPath: '',
    afterExport: 'reveal',
  },
  files: {
    defaultExt: 'md',
    filter: 'markdown',
    glob: '**/*.{md,markdown,txt}',
    showHidden: false,
    sort: 'natural',
    sortDir: 'asc',
    foldersFirst: true,
  },
}

const STORAGE_KEY = 'inkmark.settings.v1'

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] }

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** 深层合并（数组按值替换）——只补给定字段 */
function merge<T>(base: T, patch: unknown): T {
  if (!isPlainObject(base) || !isPlainObject(patch)) return (patch === undefined ? base : (patch as T))
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) }
  for (const k of Object.keys(patch)) {
    const pv = (patch as Record<string, unknown>)[k]
    if (pv === undefined) continue
    const bv = (base as Record<string, unknown>)[k]
    out[k] = isPlainObject(bv) && isPlainObject(pv) ? merge(bv, pv) : pv
  }
  return out as T
}

/** 旧版分散 localStorage 键 → 新 schema（只在第一次没有 settings.v1 时跑一次） */
function migrateLegacy(): AppSettings {
  const s: AppSettings = JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as AppSettings
  const ls = (k: string): string | null => {
    try {
      return localStorage.getItem(k)
    } catch {
      return null
    }
  }
  const auto = ls('inkmark.autosaveMs')
  if (auto != null) {
    const ms = Number(auto) || 0
    s.general.autoSave = ms > 0
    if (ms > 0) s.general.autoSaveDelay = ms
  }
  if (ls('inkmark.spellcheck') === '0') s.editor.spellCheck = false
  if (ls('inkmark.preferRelativeImage') === '0') s.image.preferRelative = false
  if (ls('inkmark.codeLineNumbers') === '1') s.editor.codeLineNumbers = true
  if (ls('inkmark.codeIndent') === '2') s.editor.indentSize = 2
  else if (ls('inkmark.codeIndent') === '4') s.editor.indentSize = 4
  const b = (k: string) => ls(k) === '1'
  if (ls('inkmark.syntax.highlight') != null) s.markdown.highlight = b('inkmark.syntax.highlight')
  if (ls('inkmark.syntax.subscript') != null) s.markdown.subscript = b('inkmark.syntax.subscript')
  if (ls('inkmark.syntax.superscript') != null) s.markdown.superscript = b('inkmark.syntax.superscript')
  if (ls('inkmark.syntax.math') != null) s.markdown.inlineMath = b('inkmark.syntax.math')
  if (ls('inkmark.syntax.diagram.v2') != null) s.markdown.diagrams = ls('inkmark.syntax.diagram.v2') !== '0'
  return s
}

function load(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) return merge(DEFAULT_SETTINGS, JSON.parse(raw))
  } catch {
    /* 损坏就回默认 */
  }
  return migrateLegacy()
}

let current: AppSettings = load()
const listeners = new Set<() => void>()

function persist(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(current))
  } catch {
    /* 私密模式等写不进去时只影响重启保留 */
  }
}

export function getSettings(): AppSettings {
  return current
}

/** 更新设置（深合并）并通知订阅者 */
export function updateSettings(patch: DeepPartial<AppSettings>): void {
  current = merge(current, patch)
  persist()
  for (const l of [...listeners]) l()
}

/** 全部恢复默认 */
export function resetSettings(): void {
  current = JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as AppSettings
  persist()
  for (const l of [...listeners]) l()
}

export function subscribeSettings(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** 组件订阅整份设置（设置变了 → 重渲染） */
export function useSettings(): AppSettings {
  return useSyncExternalStore(subscribeSettings, getSettings, getSettings)
}
