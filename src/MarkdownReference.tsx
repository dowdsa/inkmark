import { useI18n } from './i18n'

interface RefRow {
  code: string
  desc: string
}

interface RefSection {
  title: string
  rows: RefRow[]
}

export function MarkdownReference() {
  const { lang } = useI18n()
  const en = lang === 'en'

  const sections: RefSection[] = [
    {
      title: en ? 'Headings & paragraphs' : '标题与段落',
      rows: [
        { code: '# 标题 … ###### 标题', desc: en ? 'ATX headings, levels 1–6' : 'ATX 标题，1–6 级标题' },
        { code: '标题\n======', desc: en ? 'Setext H1/H2 (--- for H2)' : 'Setext 写法（--- 表示二级标题）' },
        { code: '---', desc: en ? 'Horizontal rule / divider' : '水平分割线' },
        { code: en ? 'Ctrl+1 … Ctrl+6 / Ctrl+0' : 'Ctrl+1 … Ctrl+6 / Ctrl+0', desc: en ? 'Set heading level / paragraph' : '快速设置标题级别 / 正文' },
      ],
    },
    {
      title: en ? 'Inline styles' : '文字样式',
      rows: [
        { code: '**粗体**  *斜体*', desc: en ? 'Bold and italic (Ctrl+B / Ctrl+I)' : '粗体与斜体（Ctrl+B / Ctrl+I）' },
        { code: '~~删除线~~  `行内代码`', desc: en ? 'Strikethrough and inline code' : '删除线与行内代码' },
        { code: '==高亮==', desc: en ? 'Highlight — enable in Markdown settings' : '高亮（需在偏好设置 → Markdown 开启）' },
        { code: '<u>下划线</u>', desc: en ? 'Underline (Ctrl+U)' : '下划线（Ctrl+U）' },
        { code: '^上标^  ~下标~', desc: en ? 'Superscript / subscript (enable in settings)' : '上标 / 下标（需在偏好设置开启）' },
        { code: '<!-- 注释 -->', desc: en ? 'HTML comment, hidden in preview' : '注释，预览时不显示' },
        { code: '\\*转义\\*', desc: en ? 'Escape a Markdown character' : '用反斜杠转义 Markdown 符号' },
      ],
    },
    {
      title: en ? 'Lists & tasks' : '列表与任务',
      rows: [
        { code: '- 项目  * 项目  + 项目', desc: en ? 'Unordered list' : '无序列表' },
        { code: '1. 第一项\n2. 第二项', desc: en ? 'Ordered list' : '有序列表' },
        { code: '- [ ] 待办\n- [x] 已完成', desc: en ? 'Task list with clickable checkbox' : '任务列表，可点击勾选框' },
        { code: 'Tab / Shift+Tab', desc: en ? 'Indent / outdent list item' : '增加 / 减少列表缩进' },
      ],
    },
    {
      title: en ? 'Links & images' : '链接与图片',
      rows: [
        { code: '[文字](https://example.com)', desc: en ? 'Inline link (Ctrl+K)' : '行内链接（Ctrl+K）' },
        { code: '[文字](https://example.com "标题")', desc: en ? 'Link with hover title' : '带标题的链接' },
        { code: 'https://example.com', desc: en ? 'Auto link (enable in settings)' : '自动识别链接（需开启自动链接）' },
        { code: '[文字][ref]\n[ref]: https://example.com', desc: en ? 'Reference-style link' : '引用式链接与定义块' },
        { code: '![描述](assets/image.png)', desc: en ? 'Image — local relative path; paste image directly' : '图片：支持本地相对路径，也可直接粘贴' },
      ],
    },
    {
      title: en ? 'Code & math' : '代码与公式',
      rows: [
        { code: '```ts\nconst a = 1\n```', desc: en ? 'Fenced code block with language (Ctrl+Shift+K)' : '带语言的代码块（Ctrl+Shift+K）' },
        { code: '$E = mc^2$', desc: en ? 'Inline math (enable in settings)' : '行内公式（需在偏好设置开启）' },
        { code: '$$\n\\int_0^1 x^2 dx\n$$', desc: en ? 'Display math block / auto numbering' : '公式块，可开启自动编号' },
        { code: '```mermaid\nflowchart LR\nA --> B\n```', desc: en ? 'Diagrams: mermaid / flow / sequence fences' : '图表围栏：mermaid / flow / sequence' },
      ],
    },
    {
      title: en ? 'Quotes, alerts, TOC & footnotes' : '引用、警告框、目录与脚注',
      rows: [
        { code: '> 引用内容', desc: en ? 'Blockquote (Ctrl+Shift+Q)' : '引用块（Ctrl+Shift+Q）' },
        { code: '> [!NOTE]\n> 提醒内容', desc: en ? 'Alerts: NOTE / TIP / IMPORTANT / WARNING / CAUTION' : '警告框：NOTE / TIP / IMPORTANT / WARNING / CAUTION' },
        { code: '[TOC]', desc: en ? 'Live table of contents from headings' : '内容目录，实时列出文档标题' },
        { code: '正文[^1]\n\n[^1]: 脚注内容', desc: en ? 'Footnote reference and definition' : '脚注引用与定义，悬浮可预览' },
      ],
    },
    {
      title: en ? 'Tables' : '表格',
      rows: [
        { code: '| 列 A | 列 B |\n| --- | --- |\n| 单元格 | 单元格 |', desc: en ? 'GFM pipe table' : 'GFM 表格' },
        { code: '| :--- | :---: | ---: |', desc: en ? 'Left / center / right alignment' : '左对齐 / 居中 / 右对齐' },
        { code: en ? 'Paragraph → Table' : '段落 → 表格', desc: en ? 'Add/delete/move rows and columns, copy or delete table' : '增删、移动行列，复制或删除表格' },
      ],
    },
    {
      title: en ? 'Front matter & shortcuts' : '元数据与常用快捷键',
      rows: [
        { code: '---\ntitle: 文档标题\ntags: [写作, Markdown]\n---', desc: en ? 'YAML front matter at document start' : '文档开头的 YAML Front Matter' },
        { code: 'Ctrl+Z / Ctrl+Shift+Z', desc: en ? 'Undo / redo' : '撤销 / 重做' },
        { code: 'Ctrl+Shift+M / Ctrl+/', desc: en ? 'Split preview / toggle source mode' : '分栏预览 / 切换源代码模式' },
        { code: 'Ctrl+F / Ctrl+H', desc: en ? 'Find / find and replace' : '查找 / 查找与替换' },
        { code: 'Ctrl+P', desc: en ? 'Quick open files in current folder' : '快速打开当前文件夹中的文件' },
        { code: 'Ctrl+Shift+C / Ctrl+Shift+V', desc: en ? 'Copy as Markdown / paste as plain text' : '复制为 Markdown / 粘贴为纯文本' },
      ],
    },
  ]

  return (
    <div className="megamenu-menu-panel md-ref-panel">
      <h1>{en ? 'Markdown Reference' : 'Markdown 参考'}</h1>
      <p className="md-ref-lead">
        {en
          ? 'Typora-compatible GFM with inkmark extensions. Syntax examples use current shortcuts and rendering rules.'
          : 'Typora 风格 GFM 与 inkmark 扩展语法速查。示例中的快捷键与当前菜单一致。'}
      </p>
      <div className="md-ref-grid">
        {sections.map((section) => (
          <section className="md-ref-section" key={section.title}>
            <h2>{section.title}</h2>
            <table className="md-ref-table">
              <tbody>
                {section.rows.map((row) => (
                  <tr key={row.code}>
                    <td>
                      <code className="md-ref-code">{row.code}</code>
                    </td>
                    <td className="md-ref-desc">{row.desc}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
      </div>
      <p className="md-ref-note">
        {en
          ? 'Some extensions (highlight, superscript, subscript, math, diagrams, emoji, auto link) can be toggled in Preferences → Markdown. Formatting commands are disabled in source mode.'
          : '部分扩展语法（高亮、上标、下标、公式、图表、表情、自动链接）可在「偏好设置 → Markdown」中开关；源代码模式下格式类菜单会禁用。'}
      </p>
    </div>
  )
}
