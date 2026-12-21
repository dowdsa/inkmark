import { themePreviewDoc, type Theme } from './theme.ts'
import type { SyntaxSwitches } from './editor/syntaxExtensions.ts'
import { version } from '../package.json'
// 应用图标：跟安装包/任务栏同源
import appIcon from '../src-tauri/icons/128x128.png'

/**
 * 菜单里弹出的三个面板（偏好设置 / 关于 / 快捷键）。
 *
 * 原来是挂在 ☰ 菜单的右侧内容区里的（.megamenu-content）；改成 Typora 经典模式后 ☰ 没了，
 * 这些内容改由菜单项开弹窗。样式类的复用了原来那套（.pref-row / #about-content / .theme-preview-div），
 * 弹窗容器负责给宽度（见 App.css 里 .panel-modal 那段）。
 */

const AUTOSAVE_OPTIONS: [number, string][] = [
  [0, '关闭'],
  [10_000, '每 10 秒'],
  [30_000, '每 30 秒'],
  [60_000, '每 1 分钟'],
]

/** 主题预览格（Typora：150×200 的 iframe 直接渲染该主题下的示例文档） */
function ThemeGrid({ themeId, themes, onSetTheme }: { themeId: string; themes: Theme[]; onSetTheme: (id: string) => void }) {
  return (
    <div id="theme-preview-grid">
      {themes.map((t) => (
        <button
          key={t.id}
          type="button"
          className={`theme-preview-div ${t.id === themeId ? 'active' : ''}`}
          title={t.label}
          onClick={() => onSetTheme(t.id)}
        >
          <iframe
            className="theme-preview-content"
            sandbox=""
            scrolling="no"
            title={t.label}
            srcDoc={themePreviewDoc(t.id)}
            /* iframe 只用来展示：不吃鼠标事件，否则点预览格会把焦点吸进 iframe，Esc 就传不回来了 */
            style={{ pointerEvents: 'none' }}
            tabIndex={-1}
          />
        </button>
      ))}
    </div>
  )
}

export function PrefsPanel({
  autosaveMs,
  onSetAutosave,
  themeId,
  themes,
  onSetTheme,
  spellCheck,
  onSetSpellCheck,
  preferRelativeImage,
  onSetPreferRelativeImage,
  codeLineNumbers,
  onSetCodeLineNumbers,
  codeIndent,
  onSetCodeIndent,
  syntax,
  onSetSyntax,
}: {
  autosaveMs: number
  onSetAutosave: (ms: number) => void
  themeId: string
  themes: Theme[]
  onSetTheme: (id: string) => void
  spellCheck: boolean
  onSetSpellCheck: (v: boolean) => void
  preferRelativeImage: boolean
  onSetPreferRelativeImage: (v: boolean) => void
  codeLineNumbers: boolean
  onSetCodeLineNumbers: (v: boolean) => void
  codeIndent: number
  onSetCodeIndent: (v: number) => void
  syntax: SyntaxSwitches
  onSetSyntax: (v: SyntaxSwitches) => void
}) {
  return (
    <div className="pref-panel">
      <h1>偏好设置</h1>

      <div className="pref-section-title">保存</div>
      <div className="pref-row">
        <div className="pref-row-label">自动保存</div>
        <div className="pref-row-value">
          <div className="pref-seg">
            {AUTOSAVE_OPTIONS.map(([ms, label]) => (
              <label key={ms} className={`pref-seg-item ${autosaveMs === ms ? 'active' : ''}`} title={`自动保存：${label}`}>
                <input type="radio" name="autosave" checked={autosaveMs === ms} onChange={() => onSetAutosave(ms)} />
                {label}
              </label>
            ))}
          </div>
        </div>
      </div>

      <div className="pref-section-title">外观</div>
      <ThemeGrid themeId={themeId} themes={themes} onSetTheme={onSetTheme} />
      <p className="pref-hint">用户主题：菜单「主题 → 打开主题文件夹」，把 *.css 丢进去即可（重启后出现在上面的列表里）。</p>

      <div className="pref-section-title">编辑</div>
      <div className="pref-row">
        <div className="pref-row-label">拼写检查</div>
        <div className="pref-row-value">
          <label className="pref-check">
            <input type="checkbox" checked={spellCheck} onChange={(e) => onSetSpellCheck(e.target.checked)} />
            启用拼写检查（系统拼写检查，中文不受影响）
          </label>
        </div>
      </div>
      <div className="pref-row">
        <div className="pref-row-label">图片插入</div>
        <div className="pref-row-value">
          <label className="pref-check">
            <input type="checkbox" checked={preferRelativeImage} onChange={(e) => onSetPreferRelativeImage(e.target.checked)} />
            优先使用相对路径（图片已在文档目录树里时直接引用，不复制到 assets/）
          </label>
        </div>
      </div>
      <div className="pref-row">
        <div className="pref-row-label">代码块</div>
        <div className="pref-row-value">
          <label className="pref-check">
            <input type="checkbox" checked={codeLineNumbers} onChange={(e) => onSetCodeLineNumbers(e.target.checked)} />
            显示行号（切换会重载编辑器，光标回到开头，同 Typora 的「重启后生效」）
          </label>
          <div className="pref-inline">
            <label className="pref-check">
              <input
                type="radio"
                name="code-indent"
                checked={codeIndent === 2}
                onChange={() => onSetCodeIndent(2)}
              />
              缩进 2 个空格
            </label>
            <label className="pref-check">
              <input
                type="radio"
                name="code-indent"
                checked={codeIndent === 4}
                onChange={() => onSetCodeIndent(4)}
              />
              缩进 4 个空格
            </label>
          </div>
        </div>
      </div>

      <div className="pref-section-title">Markdown 语法</div>
      <div className="pref-row">
        <div className="pref-row-value pref-check-list">
          {(
            [
              ['highlight', '高亮', '==重点=='],
              ['subscript', '下标', 'H~2~O'],
              ['superscript', '上标', 'X^2^'],
              ['math', '内联公式', '$E=mc^2$'],
              ['diagram', '图表', '```mermaid / ```flow / ```sequence 代码块渲染为图，代码保留可编辑'],
            ] as [keyof SyntaxSwitches, string, string][]
          ).map(([k, label, example]) => (
            <label key={k} className="pref-check">
              <input
                type="checkbox"
                checked={syntax[k]}
                onChange={(e) => onSetSyntax({ ...syntax, [k]: e.target.checked })}
              />
              <span className="pref-check-label">{label}</span>
              <span className="pref-check-example">（例：{example}；切换会重载编辑器）</span>
            </label>
          ))}
        </div>
      </div>
      <p className="pref-hint">源码模式与代码块已支持括号/引号自动配对（Typora 的「匹配括号和引号」）。</p>
      <p className="pref-hint">未实现：所见即所得下的 Markdown 语法自动配对、安全。</p>
    </div>
  )
}

export function AboutPanel() {
  return (
    <div className="megamenu-menu-panel" id="about-content">
      <h1>关于</h1>
      <div className="about-content-main">
        <div className="about-content-icon">
          {/* 宽高都给：只给 width 时高度被解析成 122px（方图被竖向压扁） */}
          <img src={appIcon} width={128} height={128} alt="inkmark" />
        </div>
        <div className="about-content-description">
          <h2 className="about-content-description-main">
            inkmark
            <span className="about-content-hint"> for Linux / Windows</span>
          </h2>
          <div className="about-content-slogon">对标 TYPORA 的自用桌面 MARKDOWN 编辑器</div>
        </div>
        <div className="about-content-meta">
          <span>版本 {version}</span> ✩ <span>Tauri 2 · React 19 · Milkdown 7</span>
        </div>
      </div>
    </div>
  )
}

export function LicensePanel() {
  return (
    <div className="megamenu-menu-panel">
      <h1>许可与出处</h1>
      <p className="about-content-slogon">本程序</p>
      <p className="preference-item-hint">
        inkmark 以闭源形式公开提供，保留所有权利。未经作者许可，不得复制、修改、反编译或再分发本程序的源代码。
      </p>
      <p className="about-content-slogon">界面与主题</p>
      <p className="preference-item-hint">
        界面排版、主题与外壳样式均为本项目自写。
      </p>
      <p className="about-content-slogon">第三方组件</p>
      <p className="preference-item-hint">
        Tauri 2（MIT/Apache-2.0）/ React 19（MIT）/ Milkdown 7（MIT）/ CodeMirror 6（MIT）/
        html2canvas（MIT）/ KaTeX（MIT）/ mermaid（MIT）/ flowchart.js（MIT）/
        js-sequence-diagrams（BSD-2-Clause）。版权归各自作者所有，分别遵循上述开源许可。
      </p>
    </div>
  )
}

export function ShortcutsPanel() {
  const rows: [string, string][] = [
    ['Ctrl+O / Ctrl+S / Ctrl+Shift+S / Ctrl+N', '打开 / 保存 / 另存为 / 新建'],
    ['Ctrl+/', '切换源代码模式'],
    ['Ctrl+Shift+L', '显示／隐藏侧边栏'],
    ['Ctrl+Shift+1 / 2 / 3', '大纲 / 文件'],
    ['Ctrl+B / Ctrl+I', '粗体 / 斜体'],
    ['Ctrl+1…6 / Ctrl+0', '一到六级标题 / 正文'],
    ['Ctrl+Shift+Q / Ctrl+Shift+K', '引用 / 代码块'],
    ['Ctrl+T', '表格'],
    ['Ctrl+Z / Ctrl+Shift+Z', '撤销 / 重做'],
    ['Alt+F 等', '打开对应菜单（文件/编辑/段落/格式/视图/主题/帮助）'],
  ]
  return (
    <div className="megamenu-menu-panel">
      <h1>快捷键</h1>
      <table className="table table-striped table-hover about-help-table">
        <tbody>
          {rows.map(([k, v]) => (
            <tr key={k}>
              <td style={{ whiteSpace: 'nowrap' }}>{k}</td>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
