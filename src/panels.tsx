import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { version } from '../package.json'
import appIcon from '../src-tauri/icons/128x128.png'
import { useSettings, updateSettings, resetSettings, getSettings, type AppSettings } from './settings'
import {
  systemInfo,
  pandocStatus,
  listHistoryVersions,
  readHistoryVersion,
  openFolderDialog,
  confirmDialog,
  type HistoryVersion,
} from './ipc'
import { openUrl } from '@tauri-apps/plugin-opener'
import type { Theme } from './theme'
import { useI18n } from './i18n'

/**
 * 菜单里弹出的面板（偏好设置 / 关于 / 快捷键）。
 * 偏好设置（2026-12-24 复刻 Inkora 0.3.1，除「外观」）：左侧分类导航 + 右侧分区设置，
 * 数据存 src/settings.ts（localStorage），控件直接 updateSettings。
 */

type PrefCat = 'general' | 'editor' | 'image' | 'markdown' | 'export' | 'files' | 'security'

const PREFS_NAV: [PrefCat, string][] = [
  ['general', '通用'],
  ['editor', '编辑器'],
  ['image', '图像'],
  ['markdown', 'Markdown'],
  ['export', '导出'],
  ['files', '文件'],
  ['security', '安全'],
]

/** 一行设置：左标签 + 右侧控件 + 可选说明（同 Inkora 的 pref-row） */
function Row({
  label,
  hint,
  children,
}: {
  label: string
  hint?: string
  children: ReactNode
}) {
  return (
    <div className="pref-row">
      <div className="pref-row-label">
        {label}
        {hint && <div className="pref-row-hint">{hint}</div>}
      </div>
      <div className="pref-row-value">{children}</div>
    </div>
  )
}

/** 开关（复选） */
function Toggle({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  label: string
  disabled?: boolean
}) {
  return (
    <label className={`pref-toggle ${disabled ? 'is-disabled' : ''}`}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        aria-label={label}
        title={label}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span>{label}</span>
    </label>
  )
}

function Select<T extends string | number>({
  value,
  options,
  onChange,
  disabled,
  title,
}: {
  value: T
  options: { value: T; label: string; disabled?: boolean }[]
  onChange: (v: T) => void
  disabled?: boolean
  title?: string
}) {
  return (
    <select
      className="pref-select"
      value={String(value)}
      disabled={disabled}
      title={title}
      onChange={(e) => {
        const raw = e.target.value
        const opt = options.find((o) => String(o.value) === raw)
        if (opt) onChange(opt.value)
      }}
    >
      {options.map((o) => (
        <option key={String(o.value)} value={String(o.value)} disabled={o.disabled}>
          {o.label}
        </option>
      ))}
    </select>
  )
}

function NumberInput({
  value,
  min,
  max,
  step,
  unit,
  onChange,
  disabled,
}: {
  value: number
  min?: number
  max?: number
  step?: number
  unit?: string
  onChange: (v: number) => void
  disabled?: boolean
}) {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => {
    setDraft(String(value))
  }, [value])
  const commit = () => {
    const raw = draft.trim()
    if (raw === '') {
      setDraft(String(value))
      return
    }
    const n = Number(raw)
    if (!Number.isFinite(n)) {
      setDraft(String(value))
      return
    }
    const clamped = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n))
    setDraft(String(clamped))
    if (clamped !== value) onChange(clamped)
  }
  return (
    <span className="pref-number">
      <input
        type="number"
        className="pref-input pref-input-num"
        value={draft}
        min={min}
        max={max}
        step={step ?? 1}
        disabled={disabled}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key !== 'Enter') return
          e.preventDefault()
          e.currentTarget.blur()
        }}
      />
      {unit && <span className="pref-unit">{unit}</span>}
    </span>
  )
}

/** 文本输入：失焦/回车才提交（同 Inkora 的 onCommit 行为） */
function TextCommit({
  value,
  placeholder,
  mono,
  disabled,
  multiline,
  onCommit,
}: {
  value: string
  placeholder?: string
  mono?: boolean
  disabled?: boolean
  /** 多行文本（textarea）：Enter 插入换行、失焦才提交；用于「每行一个 Key: Value」这类输入 */
  multiline?: boolean
  onCommit: (v: string) => void
}) {
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  if (multiline) {
    return (
      <textarea
        className={`pref-input pref-input-text pref-input-multiline ${mono ? 'is-mono' : ''}`}
        rows={3}
        value={v}
        placeholder={placeholder}
        disabled={disabled}
        spellCheck={false}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => {
          if (v !== value) onCommit(v)
        }}
      />
    )
  }
  return (
    <input
      type="text"
      className={`pref-input pref-input-text ${mono ? 'is-mono' : ''}`}
      value={v}
      placeholder={placeholder}
      disabled={disabled}
      spellCheck={false}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => {
        if (v !== value) onCommit(v)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          e.currentTarget.blur()
        }
      }}
    />
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="pref-group">
      <div className="pref-section-title">{title}</div>
      {children}
    </div>
  )
}


function GeneralPane({
  s,
  hasPath,
  onOpenHistory,
}: {
  s: AppSettings
  hasPath: boolean
  onOpenHistory?: () => void
}) {
  const { t } = useI18n()
  const g = s.general
  const [folderError, setFolderError] = useState<string | null>(null)
  const pickFolder = async () => {
    setFolderError(null)
    try {
      const dir = await openFolderDialog()
      if (dir) updateSettings({ general: { launchFolder: dir } })
    } catch (e) {
      setFolderError(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <>
      <Group title={t('启动')}>
        <Row label={t('启动时')}>
          <Select
            value={g.onLaunch}
            onChange={(v) => updateSettings({ general: { onLaunch: v } })}
            options={[
              { value: 'restore', label: t('恢复上次打开的文件和文件夹') },
              { value: 'new', label: t('新建一个文档') },
              { value: 'folder', label: t('打开指定文件夹') },
            ]}
          />
        </Row>
        {g.onLaunch === 'folder' && (
          <>
            <Row label={t('文件夹')}>
              <div className="pref-inline-row">
                <TextCommit
                  value={g.launchFolder}
                  placeholder="D:\\Notes"
                  onCommit={(v) => updateSettings({ general: { launchFolder: v } })}
                />
                <button type="button" className="pref-btn" onClick={() => void pickFolder()}>
                  {t('选择…')}
                </button>
              </div>
            </Row>
            {folderError && <div className="pref-note history-error">{folderError}</div>}
          </>
        )}
        <Row label={t('语言')} hint={t('跟随系统语言；可切换简体中文 / English')}>
          <Select
            value={g.language}
            onChange={(v) => updateSettings({ general: { language: v } })}
            options={[
              { value: 'system', label: t('跟随系统') },
              { value: 'zh', label: t('简体中文') },
              { value: 'en', label: t('English') },
            ]}
          />
        </Row>
      </Group>

      <Group title={t('保存')}>
        <Row label={t('自动保存')} hint={t('停止输入或切换窗口后自动保存文件。要保留未命名文档，请开启下方的「恢复未保存的草稿」。')}>
          <Toggle
            checked={g.autoSave}
            label={t('自动保存')}
            onChange={(v) => updateSettings({ general: { autoSave: v } })}
          />
        </Row>
        {g.autoSave && (
          <Row label={t('延迟')}>
            <NumberInput
              value={Math.round(g.autoSaveDelay / 100) / 10}
              min={0.5}
              max={60}
              step={0.5}
              unit={t('秒')}
              onChange={(v) => updateSettings({ general: { autoSaveDelay: Math.round(v * 1000) } })}
            />
          </Row>
        )}
        <Row label={t('切换标签页时保存')} hint={t('移到其他文档时直接保存，不再询问。')}>
          <Toggle
            checked={g.saveOnSwitch}
            label={t('切换标签页时保存')}
            onChange={(v) => updateSettings({ general: { saveOnSwitch: v } })}
          />
        </Row>
        <Row label={t('恢复未保存的草稿')} hint={t('保留未保存改动的草稿，意外退出后自动恢复。')}>
          <Toggle
            checked={g.recoverDrafts}
            label={t('恢复未保存的草稿')}
            onChange={(v) => updateSettings({ general: { recoverDrafts: v } })}
          />
        </Row>
        <Row label={t('保留版本历史')} hint={t('每次保存时留存上一版内容到配置目录，可随时恢复')}>
          <Toggle
            checked={g.keepHistory}
            label={t('保留版本历史')}
            onChange={(v) => updateSettings({ general: { keepHistory: v } })}
          />
        </Row>
        {g.keepHistory && (
          <>
            <Row label={t('每个文档保留的版本数')}>
              <NumberInput
                value={g.historyLimit}
                min={5}
                max={500}
                onChange={(v) => updateSettings({ general: { historyLimit: v } })}
              />
            </Row>
            <Row label={t('历史版本')} hint={t('保存时自动留存上一版；可恢复任意历史版本')}>
              <button
                type="button"
                className="pref-btn"
                disabled={!hasPath}
                title={hasPath ? undefined : t('当前文档尚未保存')}
                onClick={onOpenHistory}
              >
                {t('查看历史版本…')}
              </button>
            </Row>
          </>
        )}
      </Group>

      <Group title={t('隐私')}>
        <Row label={t('记录最近打开的文件和文件夹')}>
          <Toggle
            checked={g.saveRecent}
            label={t('记录最近打开的文件和文件夹')}
            onChange={(v) => updateSettings({ general: { saveRecent: v } })}
          />
        </Row>
      </Group>

      <Group title={t('重置')}>
        <Row label={t('将所有偏好设置恢复为默认值')}>
          <button type="button" className="pref-btn danger-text" onClick={() => resetSettings()}>
            {t('恢复默认')}
          </button>
        </Row>
      </Group>
    </>
  )
}

function EditorPane({ s }: { s: AppSettings }) {
  const { t } = useI18n()
  const e = s.editor
  const setE = (patch: Partial<AppSettings['editor']>) => updateSettings({ editor: patch })
  return (
    <>
      <Group title={t('书写')}>
        <Row label={t('在光标附近显示 Markdown 标记')} hint={t('光标所在文字周围以淡色显示 ** / * / ~~ / ` 等标记（所见即所得）')}>
          <Toggle
            checked={e.syntaxHints}
            label={t('在光标附近显示 Markdown 标记')}
            onChange={(v) => setE({ syntaxHints: v })}
          />
        </Row>
        <Row label={t('选中文字时显示格式条')} hint={t('选中文字时在选区上方显示粗体/斜体/删除线/行内代码/高亮按钮')}>
          <Toggle
            checked={e.bubbleMenu}
            label={t('选中文字时显示格式条')}
            onChange={(v) => setE({ bubbleMenu: v })}
          />
        </Row>
        <Row label={t('斜杠菜单')} hint={t('在空行输入 / 打开插入菜单（标题、列表、代码块、表格等）')}>
          <Toggle checked={e.slashMenu} label={t('斜杠菜单')} onChange={(v) => setE({ slashMenu: v })} />
        </Row>
        <Row label={t('表情自动补全')} hint={t('输入 :smile 时提示表情并插入（源码模式同样可用）')}>
          <Toggle
            checked={e.emojiAutocomplete}
            label={t('表情自动补全')}
            onChange={(v) => setE({ emojiAutocomplete: v })}
          />
        </Row>
        <Row label={t('自动补全括号和引号')} hint={t('所见即所得、源码模式与代码块内输入括号/引号时自动配对')}>
          <Toggle
            checked={e.autoPairBrackets}
            label={t('自动补全括号和引号')}
            onChange={(v) => setE({ autoPairBrackets: v })}
          />
        </Row>
        <Row label={t('用 Markdown 符号包裹选中文字')} hint={t('选中文字后输入 * ` ~ = 或 $ 直接套用格式')}>
          <Toggle
            checked={e.autoPairMarkdown}
            label={t('用 Markdown 符号包裹选中文字')}
            onChange={(v) => setE({ autoPairMarkdown: v })}
          />
        </Row>
        <Row label={t('段落首行缩进')}>
          <Toggle
            checked={e.indentFirstLine}
            label={t('段落首行缩进')}
            onChange={(v) => setE({ indentFirstLine: v })}
          />
        </Row>
        <Row label={t('打字机模式下光标保持居中')}>
          <Toggle
            checked={e.typewriterCenter}
            label={t('打字机模式下光标保持居中')}
            onChange={(v) => setE({ typewriterCenter: v })}
          />
        </Row>
      </Group>

      <Group title={t('智能标点')}>
        <Row label={t('智能引号')} hint={t('打字时把直引号转换为弯引号')}>
          <Toggle checked={e.smartQuotes} label={t('智能引号')} onChange={(v) => setE({ smartQuotes: v })} />
        </Row>
        <Row label={t('智能破折号')} hint={t('把 -- 转为 –，--- 转为 —')}>
          <Toggle checked={e.smartDashes} label={t('智能破折号')} onChange={(v) => setE({ smartDashes: v })} />
        </Row>
        <Row label={t('键入时检查拼写')}>
          <Toggle
            checked={e.spellCheck}
            label={t('键入时检查拼写')}
            onChange={(v) => setE({ spellCheck: v })}
          />
        </Row>
      </Group>

      <Group title={t('代码块')}>
        <Row label={t('显示行号')}>
          <Toggle
            checked={e.codeLineNumbers}
            label={t('显示行号')}
            onChange={(v) => setE({ codeLineNumbers: v })}
          />
        </Row>
        <Row label={t('长行自动换行')}>
          <Toggle checked={e.codeWrap} label={t('长行自动换行')} onChange={(v) => setE({ codeWrap: v })} />
        </Row>
        <Row label={t('默认语言')} hint={t('新建代码块没有语言时使用')}>
          <TextCommit
            value={e.defaultCodeLang}
            placeholder="python"
            onCommit={(v) => setE({ defaultCodeLang: v.trim() })}
          />
        </Row>
        <Row label={t('沿用上次使用的语言')}>
          <Toggle
            checked={e.rememberCodeLang}
            label={t('沿用上次使用的语言')}
            onChange={(v) => setE({ rememberCodeLang: v })}
          />
        </Row>
        <Row label={t('缩进宽度')}>
          <Select
            value={e.indentSize}
            onChange={(v) => setE({ indentSize: v })}
            options={[
              { value: 2, label: t('2 个空格') },
              { value: 3, label: t('3 个空格') },
              { value: 4, label: t('4 个空格') },
            ]}
          />
        </Row>
      </Group>

      <Group title={t('复制与保存')}>
        <Row label={t('复制时以 Markdown 源码作为纯文本')} hint={t('复制选区时纯文本写入 Markdown 源码（粘贴到富文本编辑器仍保留格式）')}>
          <Toggle
            checked={e.copyAsMarkdown}
            label={t('复制时以 Markdown 源码作为纯文本')}
            onChange={(v) => setE({ copyAsMarkdown: v })}
          />
        </Row>
        <Row label={t('新文件的换行符')}>
          <Select
            value={e.lineEnding}
            onChange={(v) => setE({ lineEnding: v })}
            options={[
              { value: 'lf', label: 'LF' },
              { value: 'crlf', label: 'CRLF' },
            ]}
          />
        </Row>
        <Row label={t('保存时在文末添加空行')}>
          <Toggle
            checked={e.finalNewline}
            label={t('保存时在文末添加空行')}
            onChange={(v) => setE({ finalNewline: v })}
          />
        </Row>
      </Group>
    </>
  )
}

function ImagePane({ s }: { s: AppSettings }) {
  const { t } = useI18n()
  const im = s.image
  return (
    <>
      <Group title={t('插入图片时')}>
        <Row label={t('本地图片')}>
          <Select
            value={im.insertAction}
            onChange={(v) => updateSettings({ image: { insertAction: v } })}
            options={[
              { value: 'none', label: t('保持原位置不动') },
              { value: 'copyCurrent', label: t('复制到文档所在文件夹（./）') },
              { value: 'copyAssets', label: t('复制到 ./assets 文件夹') },
              { value: 'copyNamedAssets', label: t('复制到 ./${filename}.assets 文件夹') },
              { value: 'custom', label: t('复制到指定文件夹') },
              { value: 'upload', label: t('上传到图床') },
            ]}
          />
        </Row>
        {im.insertAction === 'custom' && (
          <Row label={t('文件夹')} hint={t('相对文档所在目录，或绝对路径。${filename} 是文档名。')}>
            <TextCommit
              value={im.customFolder}
              placeholder="./images/${filename}"
              mono
              onCommit={(v) => updateSettings({ image: { customFolder: v } })}
            />
          </Row>
        )}
        <Row label={t('优先使用相对路径')}>
          <Toggle
            checked={im.preferRelative}
            label={t('优先使用相对路径')}
            onChange={(v) => updateSettings({ image: { preferRelative: v } })}
          />
        </Row>
        <Row label={t('相对路径以 ./ 开头')}>
          <Toggle
            checked={im.addDotSlash}
            label={t('相对路径以 ./ 开头')}
            onChange={(v) => updateSettings({ image: { addDotSlash: v } })}
          />
        </Row>
        <Row label={t('转义图片路径中的空格')}>
          <Toggle
            checked={im.autoEscape}
            label={t('转义图片路径中的空格')}
            onChange={(v) => updateSettings({ image: { autoEscape: v } })}
          />
        </Row>
      </Group>
      <Group title={t('图片上传')}>
        <Row label={t('上传方式')}>
          <Select
            value={im.uploadMode}
            onChange={(v) => updateSettings({ image: { uploadMode: v } })}
            options={[
              { value: 'command', label: t('命令行上传（PicGo/PicList/自定义命令）') },
              { value: 'http', label: t('内置 HTTP 图床') },
            ]}
          />
        </Row>
        {im.uploadMode === 'http' ? (
          <>
            <Row label={t('图床上传地址')} hint={t('接收 multipart/form-data 上传的 http(s) 接口地址')}>
              <TextCommit
                value={im.httpEndpoint}
                placeholder="https://example.com/api/upload"
                mono
                onCommit={(v) => updateSettings({ image: { httpEndpoint: v.trim() } })}
              />
            </Row>
            <Row label={t('表单字段名')} hint={t('文件字段名，默认 file')}>
              <TextCommit
                value={im.httpField}
                placeholder="file"
                mono
                onCommit={(v) => updateSettings({ image: { httpField: v.trim() } })}
              />
            </Row>
            <Row label={t('响应 URL 路径')} hint={t('JSON 路径如 data.url；留空则从响应文本提取首个 http(s) URL')}>
              <TextCommit
                value={im.httpResponsePath}
                placeholder="data.url"
                mono
                onCommit={(v) => updateSettings({ image: { httpResponsePath: v.trim() } })}
              />
            </Row>
            <Row label={t('访问令牌')} hint={t('可选；需要鉴权的图床填写')}>
              <TextCommit
                value={im.httpToken}
                placeholder=""
                mono
                onCommit={(v) => updateSettings({ image: { httpToken: v.trim() } })}
              />
            </Row>
            <Row label={t('令牌请求头')}>
              <TextCommit
                value={im.httpTokenHeader}
                placeholder="Authorization"
                mono
                onCommit={(v) => updateSettings({ image: { httpTokenHeader: v.trim() } })}
              />
            </Row>
            <Row label={t('令牌前缀')} hint={t('例如 Bearer ；留空则直接发送令牌')}>
              <TextCommit
                value={im.httpTokenPrefix}
                placeholder="Bearer "
                mono
                onCommit={(v) => updateSettings({ image: { httpTokenPrefix: v } })}
              />
            </Row>
            <Row label={t('额外请求头')} hint={t('每行一个 Key: Value')}>
              <TextCommit
                value={im.httpExtraHeaders}
                placeholder={'X-API-Key: ...\nX-Other: ...'}
                mono
                multiline
                onCommit={(v) => updateSettings({ image: { httpExtraHeaders: v } })}
              />
            </Row>
          </>
        ) : (
          <>
            <Row label={t('上传命令')} hint={t('执行命令上传图片，并把图片路径追加为最后一个参数；从输出里提取 http(s) URL。')}>
              <TextCommit
                value={im.uploadCommand}
                placeholder="picgo upload"
                mono
                onCommit={(v) => updateSettings({ image: { uploadCommand: v } })}
              />
            </Row>
            <Row label={t('预设')}>
              <div className="pref-inline-row">
                <button
                  type="button"
                  className="pref-btn"
                  onClick={() => updateSettings({ image: { uploadCommand: 'picgo upload', insertAction: 'upload' } })}
                >
                  PicGo-Core
                </button>
                <button
                  type="button"
                  className="pref-btn"
                  onClick={() => updateSettings({ image: { uploadCommand: 'piclist upload', insertAction: 'upload' } })}
                >
                  PicList
                </button>
              </div>
            </Row>
          </>
        )}
      </Group>
    </>
  )
}

function MarkdownPane({ s }: { s: AppSettings }) {
  const { t } = useI18n()
  const m = s.markdown
  const setM = (patch: Partial<AppSettings['markdown']>) => updateSettings({ markdown: patch })
  return (
    <>
      <p className="pref-note">{t('这里的改动会重新加载已打开的文档，让它们按新规则解析。')}</p>
      <Group title={t('语法支持')}>
        <Row label={t('内联公式')}>
          <Toggle checked={m.inlineMath} label={t('内联公式')} onChange={(v) => setM({ inlineMath: v })} />
        </Row>
        <Row label={t('下标')} hint="H~2~O">
          <Toggle checked={m.subscript} label={t('下标')} onChange={(v) => setM({ subscript: v })} />
        </Row>
        <Row label={t('上标')} hint="X^2^">
          <Toggle checked={m.superscript} label={t('上标')} onChange={(v) => setM({ superscript: v })} />
        </Row>
        <Row label={t('高亮')} hint="==key==">
          <Toggle checked={m.highlight} label={t('高亮')} onChange={(v) => setM({ highlight: v })} />
        </Row>
        <Row label={t('表情短代码')} hint=":smile:">
          <Toggle checked={m.emoji} label={t('表情短代码')} onChange={(v) => setM({ emoji: v })} />
        </Row>
        <Row label={t('图表')} hint="mermaid / flow / sequence 代码块">
          <Toggle checked={m.diagrams} label={t('图表')} onChange={(v) => setM({ diagrams: v })} />
        </Row>
        <Row label={t('自动把网址转换为链接')}>
          <Toggle checked={m.autoLink} label={t('自动把网址转换为链接')} onChange={(v) => setM({ autoLink: v })} />
        </Row>
        <Row label={t('公式块自动编号')}>
          <Toggle
            checked={m.mathNumbering}
            label={t('公式块自动编号')}
            onChange={(v) => setM({ mathNumbering: v })}
          />
        </Row>
      </Group>
      <Group title={t('换行')}>
        <Row label={t('严格模式')} hint={t('按 CommonMark 规范：单个换行渲染为空格（源码仍保留原换行）')}>
          <Toggle checked={m.strict} label={t('严格模式')} onChange={(v) => setM({ strict: v })} />
        </Row>
        <Row label={t('保留单换行符')} hint={t('关闭后单个换行渲染为空格；源码仍保留原换行')}>
          <Toggle
            checked={m.preserveLineBreaks}
            label={t('保留单换行符')}
            onChange={(v) => setM({ preserveLineBreaks: v })}
          />
        </Row>
      </Group>
      <Group title={t('写入文件的 Markdown')}>
        <Row label={t('标题样式')}>
          <Select
            value={m.headingStyle}
            onChange={(v) => setM({ headingStyle: v })}
            options={[
              { value: 'atx', label: '# atx' },
              { value: 'setext', label: 'setext ===' },
            ]}
          />
        </Row>
        <Row label={t('无序列表符号')}>
          <Select
            value={m.bulletMarker}
            onChange={(v) => setM({ bulletMarker: v })}
            options={[
              { value: '-', label: '-' },
              { value: '*', label: '*' },
              { value: '+', label: '+' },
            ]}
          />
        </Row>
      </Group>
    </>
  )
}

function ExportPane({ s, themes }: { s: AppSettings; themes: Theme[] }) {
  const { t } = useI18n()
  const ex = s.export
  const setEx = (patch: Partial<AppSettings['export']>) => updateSettings({ export: patch })
  const [hasPandoc, setHasPandoc] = useState<boolean | null>(null)
  useEffect(() => {
    let alive = true
    setHasPandoc(null)
    pandocStatus(ex.pandocPath)
      .then((ok) => {
        if (alive) setHasPandoc(Boolean(ok))
      })
      .catch(() => alive && setHasPandoc(false))
    return () => {
      alive = false
    }
  }, [ex.pandocPath])
  let pandocHint: string | undefined
  let pandocLabel: string
  let pandocBadgeClass = 'pref-badge'
  if (hasPandoc === null) {
    pandocLabel = t('检测中…')
  } else if (hasPandoc) {
    pandocHint = t('已找到。可以导出 Word、EPUB、LaTeX 等格式。')
    pandocLabel = t('已安装')
    pandocBadgeClass += ' ok'
  } else {
    pandocHint = t('未找到。Word 导出需要安装 Pandoc；EPUB、LaTeX 等格式同样需要。')
    pandocLabel = t('未安装')
    pandocBadgeClass += ' warn'
  }
  return (
    <>
      <Group title={t('通用')}>
        <Row label={t('导出使用的主题')}>
          <Select
            value={ex.exportTheme}
            onChange={(v) => setEx({ exportTheme: v })}
            options={[
              { value: 'current', label: t('与编辑器一致') },
              ...themes.map((th) => ({ value: th.id, label: t(th.label) })),
            ]}
          />
        </Row>
        <Row label={t('导出完成后')}>
          <Select
            value={ex.afterExport}
            onChange={(v) => setEx({ afterExport: v })}
            options={[
              { value: 'reveal', label: t('在文件管理器中显示文件') },
              { value: 'open', label: t('打开文件') },
              { value: 'none', label: t('不执行任何操作') },
            ]}
          />
        </Row>
      </Group>

      <Group title={t('PDF')}>
        <Row label={t('纸张大小')}>
          <Select
            value={ex.pdfPageSize}
            onChange={(v) => setEx({ pdfPageSize: v })}
            options={['A4', 'A3', 'A5', 'Letter', 'Legal', 'Tabloid'].map((v) => ({
              value: v as AppSettings['export']['pdfPageSize'],
              label: v,
            }))}
          />
        </Row>
        <Row label={t('方向')}>
          <Select
            value={ex.pdfLandscape ? 'landscape' : 'portrait'}
            onChange={(v) => setEx({ pdfLandscape: v === 'landscape' })}
            options={[
              { value: 'portrait', label: t('纵向') },
              { value: 'landscape', label: t('横向') },
            ]}
          />
        </Row>
        <Row label={t('页边距')}>
          <NumberInput
            value={ex.pdfMargin}
            min={0}
            max={50}
            unit="mm"
            onChange={(v) => setEx({ pdfMargin: v })}
          />
        </Row>
        <Row
          label={t('页眉')}
          hint={t('支持占位符：${title} / ${pageNo} / ${totalPages} / ${date}')}
        >
          <TextCommit
            value={ex.pdfHeader}
            placeholder="${title}"
            mono
            onCommit={(v) => setEx({ pdfHeader: v })}
          />
        </Row>
        <Row label={t('页脚')}>
          <TextCommit
            value={ex.pdfFooter}
            placeholder="${pageNo} / ${totalPages}"
            mono
            onCommit={(v) => setEx({ pdfFooter: v })}
          />
        </Row>
        <Row label={t('每个一级标题另起一页')}>
          <Toggle
            checked={ex.pdfPageBreakH1}
            label={t('每个一级标题另起一页')}
            onChange={(v) => setEx({ pdfPageBreakH1: v })}
          />
        </Row>
      </Group>

      <Group title={t('HTML 与图片')}>
        <Row label={t('在 HTML 中内嵌本地图片')} hint={t('让导出的文件可以独立使用。')}>
          <Toggle
            checked={ex.htmlEmbedImages}
            label={t('在 HTML 中内嵌本地图片')}
            onChange={(v) => setEx({ htmlEmbedImages: v })}
          />
        </Row>
        <Row label={t('保留大纲侧边栏')} hint={t('导出带样式的 HTML 后，读者可随时显示或隐藏大纲。')}>
          <Toggle
            checked={ex.htmlOutline}
            label={t('保留大纲侧边栏')}
            onChange={(v) => setEx({ htmlOutline: v })}
          />
        </Row>
        {ex.htmlOutline && (
          <Row label={t('大纲初始状态')}>
            <Select
              value={ex.htmlOutlineMode}
              onChange={(v) => setEx({ htmlOutlineMode: v })}
              options={[
                { value: 'twoLevels', label: t('大纲视图（可折叠）') },
                { value: 'expanded', label: t('全部展开') },
                { value: 'collapsed', label: t('全部折叠') },
              ]}
            />
          </Row>
        )}
        <Row label={t('图片分辨率')}>
          <Select
            value={ex.imageScale}
            onChange={(v) => setEx({ imageScale: v })}
            options={[
              { value: 1, label: '1×' },
              { value: 2, label: '2× (Retina)' },
              { value: 3, label: '3×' },
            ]}
          />
        </Row>
      </Group>

      <Group title={t('Pandoc')}>
        <Row label="Pandoc" hint={pandocHint}>
          <span className="pref-inline-row">
            <span className={pandocBadgeClass}>{pandocLabel}</span>
            {hasPandoc === false && (
              <button
                type="button"
                className="pref-btn"
                onClick={() => {
                  void (async () => {
                    const url = 'https://pandoc.org/installing.html'
                    if (getSettings().security.confirmExternalLinks) {
                      const ok = await confirmDialog(t('要打开外部链接吗？\n{url}', { url }), {
                        title: t('打开链接'),
                        okLabel: t('打开'),
                        cancelLabel: t('取消'),
                      })
                      if (!ok) return
                    }
                    await openUrl(url)
                  })().catch(() => {})
                }}
              >
                {t('获取 Pandoc')}
              </button>
            )}
          </span>
        </Row>
        <Row label={t('Pandoc 路径')} hint={t('留空则自动从 PATH 查找。')}>
          <TextCommit
            value={ex.pandocPath}
            placeholder="/opt / homebrew / bin / pandoc"
            mono
            onCommit={(v) => setEx({ pandocPath: v.trim() })}
          />
        </Row>
        <Row label={t('额外参数')} hint={t('传给 Pandoc 的自定义参数，如 --toc --pdf-engine=xelatex')}>
          <TextCommit
            value={ex.pandocExtraArgs}
            placeholder="--toc"
            mono
            onCommit={(v) => setEx({ pandocExtraArgs: v.trim() })}
          />
        </Row>
        <Row label={t('生成完整文档')} hint={t('给 Pandoc 加 --standalone')}>
          <Toggle
            checked={ex.pandocStandalone}
            label={t('生成完整文档')}
            onChange={(v) => setEx({ pandocStandalone: v })}
          />
        </Row>
      </Group>
    </>
  )
}

function FilesPane({ s }: { s: AppSettings }) {
  const { t } = useI18n()
  const f = s.files
  const setF = (patch: Partial<AppSettings['files']>) => updateSettings({ files: patch })
  return (
    <>
      <Group title={t('新文件')}>
        <Row label={t('默认扩展名')}>
          <Select
            value={f.defaultExt}
            onChange={(v) => setF({ defaultExt: v })}
            options={[
              { value: 'md', label: '.md' },
              { value: 'markdown', label: '.markdown' },
              { value: 'txt', label: '.txt' },
            ]}
          />
        </Row>
      </Group>
      <Group title={t('文件侧边栏')}>
        <Row label={t('显示')}>
          <Select
            value={f.filter}
            onChange={(v) => setF({ filter: v })}
            options={[
              { value: 'markdown', label: t('仅 Markdown 文件') },
              { value: 'all', label: t('所有文件') },
              { value: 'custom', label: t('匹配 Glob 的文件') },
            ]}
          />
        </Row>
        {f.filter === 'custom' && (
          <Row label={t('Glob 表达式')} hint={t('例如 **/*.{md,txt} 或 docs/**')}>
            <TextCommit
              value={f.glob}
              placeholder="**/*.{md,markdown,txt}"
              mono
              onCommit={(v) => setF({ glob: v })}
            />
          </Row>
        )}
        <Row label={t('显示隐藏文件')}>
          <Toggle
            checked={f.showHidden}
            label={t('显示隐藏文件')}
            onChange={(v) => setF({ showHidden: v })}
          />
        </Row>
        <Row label={t('文件夹优先')}>
          <Toggle checked={f.foldersFirst} label={t('文件夹优先')} onChange={(v) => setF({ foldersFirst: v })} />
        </Row>
        <Row label={t('排序方式')}>
          <div className="pref-inline-row">
            <Select
              value={f.sort}
              onChange={(v) => setF({ sort: v })}
              options={[
                { value: 'natural', label: t('名称（自然顺序）') },
                { value: 'name', label: t('名称') },
                { value: 'mtime', label: t('修改时间') },
                { value: 'ctime', label: t('创建时间') },
              ]}
            />
            <Select
              value={f.sortDir}
              onChange={(v) => setF({ sortDir: v })}
              options={[
                { value: 'asc', label: t('升序') },
                { value: 'desc', label: t('降序') },
              ]}
            />
          </div>
        </Row>
      </Group>
    </>
  )
}

function SecurityPane({ s }: { s: AppSettings }) {
  const { t } = useI18n()
  const sec = s.security
  const setSec = (patch: Partial<AppSettings['security']>) => updateSettings({ security: patch })
  return (
    <>
      <Group title={t('外部内容')}>
        <Row label={t('打开外部链接前确认')} hint={t('点击官网、反馈等外部链接时先弹出确认')}>
          <Toggle
            checked={sec.confirmExternalLinks}
            label={t('打开外部链接前确认')}
            onChange={(v) => setSec({ confirmExternalLinks: v })}
          />
        </Row>
      </Group>
      <Group title={t('调试')}>
        <Row label={t('允许打开开发者工具')} hint={t('关闭后视图菜单的开发者工具不可用')}>
          <Toggle
            checked={sec.allowDevTools}
            label={t('允许打开开发者工具')}
            onChange={(v) => setSec({ allowDevTools: v })}
          />
        </Row>
      </Group>
    </>
  )
}

export function PrefsPanel({
  themes,
  hasPath = false,
  initialCat,
  onOpenShortcuts,
  onOpenHistory,
}: {
  themes: Theme[]
  hasPath?: boolean
  initialCat?: PrefCat
  onOpenShortcuts?: () => void
  onOpenHistory?: () => void
}) {
  const { t } = useI18n()
  const s = useSettings()
  const [cat, setCat] = useState<PrefCat>(initialCat ?? 'general')
  const activeLabel = PREFS_NAV.find(([id]) => id === cat)?.[1] ?? '通用'
  return (
    <div className="pref-panel">
      <div className="pref-nav" role="tablist" aria-label={t('偏好设置分类')}>
        <div className="pref-nav-title">{t('偏好设置')}</div>
        {PREFS_NAV.map(([id, label]) => (
          <button
            key={id}
            type="button"
            id={`pref-nav-${id}`}
            data-pref={id}
            role="tab"
            aria-selected={cat === id}
            className={`pref-nav-item ${cat === id ? 'active' : ''}`}
            onClick={() => setCat(id)}
          >
            {t(label, undefined, id === 'files' ? 'Files' : undefined)}
          </button>
        ))}
        <span className="pref-nav-grow" />
        <button
          type="button"
          id="pref-nav-shortcuts"
          className="pref-nav-item pref-nav-extra"
          onClick={onOpenShortcuts}
        >
          {t('快捷键')}
        </button>
      </div>
      <div className="pref-main">
        {/* 当前分类名：与弹窗右上角关闭按钮同一行、紧贴其左侧 */}
        <div className="pref-head">
          <span className="pref-cat-title" id="pref-cat-title">
            {t(activeLabel, undefined, cat === 'files' ? 'Files' : undefined)}
          </span>
        </div>
        <div className="pref-content" role="tabpanel" aria-labelledby={`pref-nav-${cat}`}>
          {cat === 'general' && <GeneralPane s={s} hasPath={hasPath} onOpenHistory={onOpenHistory} />}
          {cat === 'editor' && <EditorPane s={s} />}
          {cat === 'image' && <ImagePane s={s} />}
          {cat === 'markdown' && <MarkdownPane s={s} />}
          {cat === 'export' && <ExportPane s={s} themes={themes} />}
          {cat === 'files' && <FilesPane s={s} />}
          {cat === 'security' && <SecurityPane s={s} />}
        </div>
      </div>
    </div>
  )
}

/** 当前文档的历史版本列表（偏好设置 → 通用 → 历史版本） */
export function HistoryPanel({
  path,
  onRestore,
}: {
  path: string | null
  onRestore: (content: string) => void
}) {
  const { lang, t } = useI18n()
  const [items, setItems] = useState<HistoryVersion[] | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // 异步读历史版本期间用户可能切换文档或关闭面板：读回来后必须确认仍指向同一个文档
  const pathRef = useRef(path)
  pathRef.current = path
  const aliveRef = useRef(true)
  useEffect(() => {
    aliveRef.current = true
    return () => {
      aliveRef.current = false
    }
  }, [])
  useEffect(() => {
    let alive = true
    setError(null)
    if (!path) {
      setItems([])
      return
    }
    setItems(null)
    listHistoryVersions(path)
      .then((list) => {
        if (alive) {
          setItems(list)
          setError(null)
        }
      })
      .catch((e) => {
        if (alive) {
          setItems([])
          setError(e instanceof Error ? e.message : String(e))
        }
      })
    return () => {
      alive = false
    }
  }, [path])
  const restore = async (id: string) => {
    const targetPath = path
    if (!targetPath) return
    setBusyId(id)
    setError(null)
    try {
      const content = await readHistoryVersion(targetPath, id)
      if (!aliveRef.current || pathRef.current !== targetPath) return
      onRestore(content)
    } catch (e) {
      if (aliveRef.current) setError(e instanceof Error ? e.message : String(e))
    } finally {
      if (aliveRef.current) setBusyId(null)
    }
  }
  let body: ReactNode = null
  if (path) {
    if (items === null) {
      body = <div className="pref-note">{t('正在读取历史版本…')}</div>
    } else if (items.length === 0) {
      // 读取失败时上方已有错误条，不再同时显示「还没有历史版本」
      body = error ? null : (
        <div className="pref-note">{t('还没有历史版本。再次保存后，上一版内容会出现在这里。')}</div>
      )
    } else {
      body = (
        <div className="history-list">
          {items.map((it) => (
            <div className="history-row" key={it.id}>
              <div className="history-meta">
                <div className="history-time">
                  {new Date(it.timestamp).toLocaleString(lang === 'zh' ? 'zh-CN' : 'en-US', {
                    hour12: false,
                  })}
                </div>
                <div className="history-size">{(it.size / 1024).toFixed(1)} KB</div>
              </div>
              <button
                type="button"
                className="pref-btn"
                disabled={busyId !== null}
                onClick={() => void restore(it.id)}
              >
                {busyId === it.id ? t('恢复中…') : t('恢复此版本')}
              </button>
            </div>
          ))}
        </div>
      )
    }
  }
  return (
    <div className="megamenu-menu-panel history-panel">
      <h1>{t('历史版本')}</h1>
      <p className="pref-note">
        {path ? t('当前文档：{path}', { path }) : t('当前文档尚未保存，没有历史版本。')}
      </p>
      {error && <div className="pref-note history-error">{error}</div>}
      {body}
    </div>
  )
}

/** 把 Rust 给的 os/arch 转成界面文案（Windows · x64） */
function platformLabel(os: string, arch: string): string {
  const osName: Record<string, string> = {
    windows: 'Windows',
    linux: 'Linux',
    macos: 'macOS',
    darwin: 'macOS',
    android: 'Android',
    ios: 'iOS',
  }
  const archName: Record<string, string> = {
    x86_64: 'x64',
    x86: 'x86',
    aarch64: 'ARM64',
    arm: 'ARM',
  }
  const osLabel = osName[os] ?? os
  const archLabel = arch ? (archName[arch] ?? arch) : ''
  return archLabel ? `${osLabel} · ${archLabel}` : osLabel
}

/** 拿不到系统信息时按 UA 粗判兜底（浏览器探针 / 命令失败） */
function fallbackPlatform(): string {
  const ua = navigator.userAgent
  let os = 'Linux'
  if (/Windows/i.test(ua)) os = 'Windows'
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS'
  let arch = 'x86'
  if (/arm64|aarch64/i.test(ua)) arch = 'ARM64'
  else if (/x64|Win64|x86_64/i.test(ua)) arch = 'x64'
  return `${os} · ${arch}`
}

export function AboutPanel() {
  const { t } = useI18n()
  const [platform, setPlatform] = useState(fallbackPlatform)
  useEffect(() => {
    let alive = true
    systemInfo()
      .then((info) => {
        if (alive && info && info.os) setPlatform(platformLabel(info.os, info.arch ?? ''))
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  return (
    <div className="about-panel" id="about-content">
      <h1>{t('关于')}</h1>
      <div className="about-hero">
        {/* 宽高都给：只给 width 时高度被解析成 122px（方图被竖向压扁） */}
        <img className="about-icon" src={appIcon} width={84} height={84} alt="inkmark" />
        <div className="about-name">inkmark</div>
        <div className="about-tagline">{t('对标 Typora 的自用桌面 Markdown 编辑器')}</div>
      </div>
      {/* 平台与版本号同一行；版本号恢复胶囊样式（版本 0.2.1） */}
      <div className="about-meta-row">
        <span className="about-platform" id="about-platform">{platform}</span>
        <span className="about-version">{t('版本 {version}', { version })}</span>
      </div>
      <p className="about-note">© 2026 inkmark</p>
    </div>
  )
}

export function ShortcutsPanel() {
  const { t } = useI18n()
  const rows: [string, string][] = [
    ['Ctrl+O / Ctrl+S / Ctrl+Shift+S / Ctrl+N / Ctrl+W', t('打开 / 保存 / 另存为 / 新建标签页 / 关闭标签页')],
    ['Ctrl+P / Ctrl+F / Ctrl+H', t('快速打开 / 查找 / 查找与替换')],
    ['Ctrl+/ / Ctrl+Shift+M', t('切换源代码模式 / 切换分栏预览模式')],
    ['Ctrl+Shift+L / Ctrl+Shift+1 / 2 / 3', t('显示／隐藏侧边栏 / 大纲 / 文档列表 / 文件树')],
    ['Ctrl+Shift+N / Ctrl+Shift+O / Ctrl+Shift+F', t('新建窗口 / 打开文件夹 / 搜索当前文件夹')],
    ['Ctrl+B / Ctrl+I / Ctrl+U / Ctrl+K', t('粗体 / 斜体 / 下划线 / 链接')],
    ['Ctrl+1…6 / Ctrl+0 / Ctrl+= / Ctrl+-', t('一到六级标题 / 正文 / 提升或降低标题级别')],
    ['Ctrl+Shift+Q / Ctrl+Shift+K / Ctrl+Shift+[ / Ctrl+Shift+]', t('引用 / 代码块 / 有序列表 / 无序列表')],
    ['Ctrl+T / Ctrl+Shift+I / Ctrl+\\', t('表格 / 图片 / 清除格式')],
    ['Ctrl+Shift+X / Ctrl+Shift+C / Ctrl+Shift+V', t('任务列表 / 复制为 Markdown / 粘贴为纯文本')],
    ['F8 / F9 / F3 / Shift+F3', t('专注模式 / 打字机模式 / 查找下一个 / 查找上一个')],
    ['F11 / Shift+F12', t('切换全屏 / 开发者工具')],
    ['Ctrl+Shift+= / Ctrl+Shift+- / Ctrl+Shift+0', t('放大 / 缩小 / 实际大小')],
    ['Ctrl+Z / Ctrl+Shift+Z / Ctrl+Tab', t('撤销 / 重做 / 切换标签页')],
  ]
  return (
    <div className="megamenu-menu-panel">
      <h1>{t('快捷键')}</h1>
      <table className="table table-striped table-hover about-help-table">
        <tbody>
          {rows.map(([k, v]) => (
            <tr key={k}>
              <td className="nowrap">{k}</td>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
