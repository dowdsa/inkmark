import type { ReactNode } from 'react'

export const FEATURES: { icon: ReactNode; title: string; text: string }[] = [
  {
    icon: (
      <>
        <path d="m12 14 4-4" />
        <path d="M3.34 19a10 10 0 1 1 17.32 0" />
      </>
    ),
    title: '大文档不卡',
    text: '746KB 文档连续打字 ~220ms/键（同机对照 Typora ~650ms）。每键的 O(n) 全量扫描全部拆掉。',
  },
  {
    icon: (
      <>
        <path d="m5 8 6 6" />
        <path d="m4 14 6-6 2-3" />
        <path d="M2 5h12" />
        <path d="M7 2h1" />
        <path d="m22 22-5-10-5 10" />
        <path d="M14 18h6" />
      </>
    ),
    title: '中文优先',
    text: '基于 ProseMirror 的成熟输入法处理，中文 IME 连续输入 500 字无跳变、无错位、无重复。',
  },
  {
    icon: <path d="M18 7V4H6l6 8-6 8h12v-3" />,
    title: '公式与图表',
    text: '内联公式（KaTeX）、mermaid / flow / sequence 三种图表，高亮/上下标/删除线，打上闭合符号即时生效。',
  },
  {
    icon: (
      <>
        <path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z" />
        <path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65" />
        <path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65" />
      </>
    ),
    title: '多标签页 + 快速打开',
    text: 'Ctrl+P 模糊搜当前文件夹的文件，Ctrl+/ 切源码模式；多标签、文件树与大纲互不干扰。',
  },
  {
    icon: (
      <>
        <path d="m16 3 4 4-4 4" />
        <path d="M20 7H4" />
        <path d="m8 21-4-4 4-4" />
        <path d="M4 17h16" />
      </>
    ),
    title: '导入导出全能',
    text: '导出 HTML / PDF / 图片 / Word / LaTeX / EPUB；导入 Word / LaTeX / HTML / EPUB（走 Pandoc），公式与图表随导出保留。',
  },
  {
    icon: (
      <>
        <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1 1 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
        <path d="m9 12 2 2 4-4" />
      </>
    ),
    title: '本地 & 安全',
    text: '无云端、无账号、不收集数据。自动保存、崩溃快照与外部改动监听：干净就自动跟进，有改动就让你选。',
  },
]

export const ALL_FEATURES = [
  '所见即所得 + 源码模式（Ctrl+/ 切换，光标同步）',
  '系统原生标题栏与菜单栏',
  '多标签页（脏标签 ●，关闭逐个确认，崩溃快照）',
  '快速打开 Ctrl+P',
  '文件树：文件夹展开/闭合图标、重命名 / 删除到回收站 / 拖拽移动',
  '可折叠大纲：点击跳转标题，展开按钮更大更好点',
  '查找替换 + 文件夹全文搜索',
  '专注模式 F8 / 打字机模式 F9',
  '状态栏字数统计（含「选中部分」）与 LF / CRLF 换行符切换',
  '浅色 / 深色柔和主题与跟随主题的语法高亮',
  '本地图片按文档目录显示，粘贴图片落盘 assets/ 并插相对路径',
  '自动保存、外部改动实时监听与崩溃恢复',
  '拼写检查开关',
  '代码块行号 / 缩进 / 自动配对',
  'Markdown 扩展语法可开关',
  '公式（KaTeX）与 mermaid / flow / sequence 图表',
  '导出 HTML / PDF / 图片 / Word / LaTeX / EPUB',
  '导入 Word / LaTeX / HTML / EPUB（Pandoc）',
  '用户主题（丢 .css 进主题文件夹）',
  '内置检查更新（提示新版本并前往官网下载）',
]
