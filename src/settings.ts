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

export interface AppSettings {
  general: {
    /** 界面语言：system 跟随系统 / zh 简体中文 / en English */
    language: 'system' | 'zh' | 'en'
    /** 启动时：restore 恢复上次打开的文件和文件夹 / new 新建一个文档 / folder 打开指定文件夹 */
    onLaunch: 'restore' | 'new' | 'folder'
    launchFolder: string
    autoSave: boolean
    /** 自动保存延迟（毫秒，500–60000） */
    autoSaveDelay: number
    saveOnSwitch: boolean
    recoverDrafts: boolean
    /** 保留版本历史（保存时留存上一版内容） */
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
    /** 智能标点模式：输入时转换 / 渲染时转换 */
    smartPunctuationMode: 'input' | 'render'
    spellCheck: boolean
    spellCheckLanguage: 'auto' | 'en-US' | 'zh-CN'
    spellCheckGrammar: boolean
    autoCorrectSpelling: boolean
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
    showLineBreaks: boolean
    unicodePunctuation: boolean
    mathNumbering: boolean
  }
  image: {
    insertAction: 'none' | 'copyCurrent' | 'copyAssets' | 'copyNamedAssets' | 'custom' | 'upload'
    customFolder: string
    preferRelative: boolean
    addDotSlash: boolean
    autoEscape: boolean
    uploadCommand: string
    uploadMode: 'command' | 'http'
    httpEndpoint: string
    httpField: string
    httpToken: string
    httpTokenHeader: string
    httpTokenPrefix: string
    httpExtraHeaders: string
    httpResponsePath: string
    rootPath: string
  }
  security: {
    /** 打开外部链接前先确认 */
    confirmExternalLinks: boolean
    /** 允许打开开发者工具 */
    allowDevTools: boolean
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
    /** 传给 Pandoc 的额外参数（空格分隔，支持引号） */
    pandocExtraArgs: string
    /** 给 Pandoc 加 --standalone（生成完整文档） */
    pandocStandalone: boolean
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
    view: 'tree' | 'list'
  }
}

export const DEFAULT_SETTINGS: AppSettings = deepFreeze({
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
    smartPunctuationMode: 'input',
    spellCheck: true,
    spellCheckLanguage: 'auto',
    spellCheckGrammar: false,
    autoCorrectSpelling: false,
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
    showLineBreaks: false,
    unicodePunctuation: false,
    mathNumbering: false,
  },
  image: {
    insertAction: 'copyAssets',
    customFolder: './images',
    preferRelative: true,
    addDotSlash: false,
    autoEscape: true,
    uploadCommand: '',
    uploadMode: 'command',
    httpEndpoint: '',
    httpField: 'file',
    httpToken: '',
    httpTokenHeader: 'Authorization',
    httpTokenPrefix: 'Bearer ',
    httpExtraHeaders: '',
    httpResponsePath: 'data.url',
    rootPath: '',
  },
  security: {
    confirmExternalLinks: false,
    allowDevTools: true,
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
    pandocExtraArgs: '',
    pandocStandalone: true,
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
    view: 'tree',
  },
})

const STORAGE_KEY = 'inkmark.settings.v1'

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] }

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function deepFreeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null) return value
  Object.freeze(value)
  for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child)
  return value
}

function clampAutoSaveDelay(value: number): number {
  const ms = Number.isFinite(value) ? Math.round(value) : DEFAULT_SETTINGS.general.autoSaveDelay
  return Math.min(60000, Math.max(500, ms))
}

function sanitizeSettings(settings: AppSettings): AppSettings {
  const delay = clampAutoSaveDelay(settings.general.autoSaveDelay)
  if (delay === settings.general.autoSaveDelay) return settings
  return {
    ...settings,
    general: { ...settings.general, autoSaveDelay: delay },
  }
}

/** 深层合并（数组按值替换）——只补给定字段，并校验类型/过滤危险键，避免损坏的 localStorage 把整份设置带崩 */
function merge<T>(base: T, patch: unknown): T {
  if (!isPlainObject(base) || !isPlainObject(patch)) return base
  const out: Record<string, unknown> = {}
  for (const k of Object.keys(base as Record<string, unknown>)) {
    const bv = (base as Record<string, unknown>)[k]
    const pv = (patch as Record<string, unknown>)[k]
    if (pv === undefined) {
      out[k] = bv
      continue
    }
    if (isPlainObject(bv)) {
      out[k] = isPlainObject(pv) ? merge(bv, pv) : bv
    } else if (Array.isArray(bv)) {
      out[k] = Array.isArray(pv) ? pv : bv
    } else if (typeof pv === typeof bv) {
      out[k] = pv
    } else {
      out[k] = bv
    }
  }
  return out as T
}

let migrated = false

/** 旧版分散 localStorage 键 → 新 schema（只在第一次没有 settings.v1 时跑一次） */
function migrateLegacy(): AppSettings {
  const s: AppSettings = structuredClone(DEFAULT_SETTINGS)
  const ls = (k: string): string | null => {
    try {
      return localStorage.getItem(k)
    } catch {
      return null
    }
  }
  const auto = ls('inkmark.autosaveMs')
  if (auto !== null) {
    const ms = Number(auto) || 0
    s.general.autoSave = ms > 0
    if (ms > 0) s.general.autoSaveDelay = clampAutoSaveDelay(ms)
  }
  if (ls('inkmark.spellcheck') === '0') s.editor.spellCheck = false
  if (ls('inkmark.preferRelativeImage') === '0') s.image.preferRelative = false
  if (ls('inkmark.codeLineNumbers') === '1') s.editor.codeLineNumbers = true
  if (ls('inkmark.codeIndent') === '2') s.editor.indentSize = 2
  else if (ls('inkmark.codeIndent') === '4') s.editor.indentSize = 4
  const b = (k: string) => ls(k) === '1'
  if (ls('inkmark.syntax.highlight') !== null) s.markdown.highlight = b('inkmark.syntax.highlight')
  if (ls('inkmark.syntax.subscript') !== null) s.markdown.subscript = b('inkmark.syntax.subscript')
  if (ls('inkmark.syntax.superscript') !== null) s.markdown.superscript = b('inkmark.syntax.superscript')
  if (ls('inkmark.syntax.math') !== null) s.markdown.inlineMath = b('inkmark.syntax.math')
  if (ls('inkmark.syntax.diagram.v2') !== null) {
    s.markdown.diagrams = ls('inkmark.syntax.diagram.v2') !== '0'
  }
  return s
}

function load(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed: unknown = JSON.parse(raw)
      // 合法 JSON 也可能是 null / 数组 / 数字：不是普通对象就按损坏处理，回默认
      if (isPlainObject(parsed)) return sanitizeSettings(merge(DEFAULT_SETTINGS, parsed))
    }
  } catch {
    /* 损坏就回默认 */
  }
  migrated = true
  return sanitizeSettings(migrateLegacy())
}

let current: AppSettings = deepFreeze(load())
const listeners = new Set<() => void>()

function persist(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(current))
  } catch {
    /* 私密模式等写不进去时只影响重启保留 */
  }
}

// 首次迁移完立刻落盘，否则用户不改设置时每次启动都会重跑迁移且旧键永远清不掉
if (migrated) persist()

export function getSettings(): AppSettings {
  return current
}

/** 更新设置（深合并）并通知订阅者 */
export function updateSettings(patch: DeepPartial<AppSettings>): void {
  current = deepFreeze(sanitizeSettings(merge(current, patch)))
  persist()
  for (const l of [...listeners]) l()
}

/** 全部恢复默认 */
export function resetSettings(): void {
  current = deepFreeze(structuredClone(DEFAULT_SETTINGS))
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
