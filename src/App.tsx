import { useState } from 'react'
import './App.css'
import { MarkdownEditor } from './editor/MarkdownEditor'

const SAMPLE = `# inkmark

一款所见即所得的 Markdown 编辑器。

## 基本语法

- **粗体**、*斜体*、~~删除线~~
- 行内代码：\`console.log("hello")\`
- [链接](https://example.com)

> 引用块：输入 > 加空格即可

1. 有序列表
2. 第二项

- [ ] 任务列表
- [x] 已完成

\`\`\`ts
const editor = "inkmark";
\`\`\`

| 列 A | 列 B |
| ---- | ---- |
| 1    | 2    |
`

export default function App() {
  const [markdown, setMarkdown] = useState(SAMPLE)

  return (
    <div className="app">
      <header className="titlebar">
        <span className="titlebar-name">inkmark</span>
        <span className="titlebar-status">未命名文档</span>
      </header>
      <main className="editor-container">
        <MarkdownEditor defaultValue={SAMPLE} onChange={setMarkdown} />
      </main>
      <footer className="statusbar">
        <span>{markdown.length} 字符</span>
      </footer>
    </div>
  )
}
