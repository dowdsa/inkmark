import { themePreviewDoc, type Theme } from './theme'
import type { SyntaxSwitches } from './editor/syntaxExtensions'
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
        <div
          key={t.id}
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
        </div>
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
    <div className="megamenu-menu-panel">
      <h1>偏好设置</h1>
      <div className="pref-row">
        <div className="pref-row-label">自动保存</div>
        <div className="pref-row-value">
          <div className="menu-item-container">
            {AUTOSAVE_OPTIONS.map(([ms, label]) => (
              <a
                key={ms}
                className={`menu-style-btn ${autosaveMs === ms ? 'active' : ''}`}
                title={`自动保存：${label}`}
                onClick={() => onSetAutosave(ms)}
              >
                {label}
              </a>
            ))}
          </div>
        </div>
      </div>
      <div className="pref-row">
        <div className="pref-row-label">外观</div>
        <div className="pref-row-value">
          <ThemeGrid themeId={themeId} themes={themes} onSetTheme={onSetTheme} />
        </div>
      </div>
      <p className="preference-item-hint">
        用户主题：菜单「主题 → 打开主题文件夹」，把 *.css 丢进去即可（重启后出现在上面的列表里）。
      </p>
      <div className="pref-row">
        <div className="pref-row-label">拼写检查</div>
        <div className="pref-row-value">
          <div className="menu-item-container">
            <a
              className={`menu-style-btn ${spellCheck ? 'active' : ''}`}
              title="启用拼写检查（系统拼写检查，中文不受影响）"
              onClick={() => onSetSpellCheck(!spellCheck)}
            >
              启用拼写检查
            </a>
          </div>
        </div>
      </div>
      <div className="pref-row">
        <div className="pref-row-label">图片插入</div>
        <div className="pref-row-value">
          <div className="menu-item-container">
            <a
              className={`menu-style-btn ${preferRelativeImage ? 'active' : ''}`}
              title="图片本来就在文档目录树里时直接引用相对路径，不复制到 assets/"
              onClick={() => onSetPreferRelativeImage(!preferRelativeImage)}
            >
              优先使用相对路径
            </a>
          </div>
        </div>
      </div>
      <div className="pref-row">
        <div className="pref-row-label">代码块</div>
        <div className="pref-row-value">
          <div className="menu-item-container">
            <a
              className={`menu-style-btn ${codeLineNumbers ? 'active' : ''}`}
              title="显示行号（切换时重载编辑器，光标回到开头）"
              onClick={() => onSetCodeLineNumbers(!codeLineNumbers)}
            >
              显示行号
            </a>
            {[2, 4].map((n) => (
              <a
                key={n}
                className={`menu-style-btn ${codeIndent === n ? 'active' : ''}`}
                title={`代码缩进：${n} 个空格（切换时重载编辑器）`}
                onClick={() => onSetCodeIndent(n)}
              >
                {n} 个空格
              </a>
            ))}
          </div>
        </div>
      </div>
      <div className="pref-row">
        <div className="pref-row-label">Markdown 语法</div>
        <div className="pref-row-value">
          <div className="menu-item-container">
            {(
              [
                ['highlight', '高亮 ==x==', '高亮（例：==重点==）'],
                ['subscript', '下标 ~x~', '下标（例：H~2~O）'],
                ['superscript', '上标 ^x^', '上标（例：X^2^）'],
                ['math', '内联公式 $x$', '内联公式（例：$E=mc^2$，KaTeX 渲染）'],
                ['diagram', '图表 mermaid', '图表（```mermaid 代码块渲染为图，代码保留可编辑）'],
              ] as [keyof SyntaxSwitches, string, string][]
            ).map(([k, label, title]) => (
              <a
                key={k}
                className={`menu-style-btn ${syntax[k] ? 'active' : ''}`}
                title={`${title}（切换时重载编辑器）`}
                onClick={() => onSetSyntax({ ...syntax, [k]: !syntax[k] })}
              >
                {label}
              </a>
            ))}
          </div>
        </div>
      </div>
      <p className="preference-item-hint">
        源码模式与代码块已支持括号/引号自动配对（Typora 的「匹配括号和引号」）。
      </p>
      <p className="preference-item-hint">
        未实现：所见即所得下的 Markdown 语法自动配对、安全。
      </p>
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
      <p className="preference-item-hint">
        src/typora/ 下是 Typora 的专有 CSS（未开源），仅限本人自用，此仓库不要公开分发。
      </p>
    </div>
  )
}

export function LicensePanel() {
  return (
    <div className="megamenu-menu-panel">
      <h1>许可与出处</h1>
      <p className="about-content-slogon">本程序代码</p>
      <p className="preference-item-hint">
        自用项目，仓库里没有 LICENSE 文件。要开源的话自己挑一个（MIT 就够）。
      </p>
      <p className="about-content-slogon">Typora 的资源（重要）</p>
      <p className="preference-item-hint">
        src/typora/ 下的 CSS（base / base-control / window / megamenu / codemirror / themes 及配套字体、
        cubes.png）抄自 Typora 35.6.0，**是专有资源、未开源**：仅限本人自用，仓库不要公开分发。
        要公开就得把这批文件换成自己写的或 OFL 授权的（比如参照 github.css 的数值重写一份）。
        主题里用到的字体（Open Sans / PT Serif / Merriweather / Lato / Raleway）本身是 OFL 授权。
      </p>
      <p className="about-content-slogon">依赖</p>
      <p className="preference-item-hint">
        Tauri 2 / React 19 / Milkdown 7（ProseMirror）/ CodeMirror 6 / html2canvas —— 均为 MIT 或同类宽松许可。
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
