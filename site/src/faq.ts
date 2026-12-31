import { platformSizeRange, variantSize } from './config'
import { BENCH_DOC_SIZE, BENCH_KEYS, PERF_AFTER_MS, PERF_BEFORE_MS, PERF_SPEEDUP } from './perfData'

export type FAQItem = {
  question: string
  answer: string
}

// FAQ 同时用于页面可见内容与 JSON-LD FAQPage，避免两边不一致
export const FAQ_ITEMS: readonly FAQItem[] = [
  {
    question: 'inkmark 支持哪些操作系统？',
    answer:
      '支持 Windows（10/11 x64、11 ARM64、10 32 位 x86）、macOS 12+（Apple Silicon / Intel）与 Linux x64（AppImage、deb）。',
  },
  {
    question: 'inkmark 和 Typora 是什么关系？',
    answer:
      'inkmark 是一款对标 Typora 的桌面 Markdown 编辑器，界面结构与交互习惯参考 Typora；排版样式、主题和外壳为自写实现。项目源码公开、保留所有权利（无 LICENSE），安装包可自由下载使用。',
  },
  {
    question: 'inkmark 需要联网或注册账号吗？',
    answer:
      '不需要。inkmark 直接在本地打开和保存 Markdown 文件，无云端同步、无账号、不收集数据；只有可选的 Pandoc 导入导出功能需要本机安装 Pandoc。',
  },
  {
    question: 'inkmark 的大文档性能怎么样？',
    answer: `在 ${BENCH_DOC_SIZE}（约 75 万字符）Markdown 文档的实测中，每键输入延迟约 ${PERF_AFTER_MS}ms；这是同一台机器上连续输入 ${BENCH_KEYS} 个字符取平均的探针数据。相比优化前 ${PERF_BEFORE_MS}ms/键约快 ${PERF_SPEEDUP} 倍，剩余开销主要来自浏览器排版引擎。`,
  },
  {
    question: '为什么安装时系统会提示未签名风险？',
    answer:
      '当前安装包均未做代码签名：Windows SmartScreen 可能提示未知发布者，点击「更多信息 → 仍要运行」即可继续；macOS 首次打开 DMG 里的应用时，如被系统拦截，请在「系统设置 → 隐私与安全性」里选择「仍要打开」。',
  },
  {
    question: 'Windows 运行需要额外安装 WebView2 吗？',
    answer: 'Windows 运行需要 WebView2，Windows 10/11 一般已内置，缺失时安装器会尝试下载。',
  },
  {
    question: '安装包多大？支持哪些 Markdown 语法？',
    answer: `Windows 安装包约 ${platformSizeRange('windows')}，macOS DMG 约 ${platformSizeRange('macos')}，Linux 提供 AppImage（约 ${variantSize('linux', 'appimage')}）和 deb（约 ${variantSize('linux', 'deb')}），以下载区展示的实际大小为准。支持所见即所得与源码模式、表格、任务列表、行内公式（KaTeX）、mermaid / flow / sequence 图表，以及 HTML / PDF / 图片 / Word / LaTeX / EPUB 等导入导出（部分格式依赖 Pandoc）。`,
  },
  {
    question: 'inkmark 有哪些好用的编辑与界面特性？',
    answer:
      '支持自绘标题栏、浅蓝灰画布与白色圆角卡片界面，多标签页、文件树 / 文档列表切换、分栏预览、可折叠大纲与点击跳转、查找替换与文件夹全文搜索（区分大小写 / 全字 / 正则）、状态栏字数统计 / LF-CRLF / 字符集切换 / 当前文件目录、本地图片显示、专注模式（F8）与打字机模式（F9）、浅色/深色主题。偏好设置提供语言切换（跟随系统 / 中文 / English）、版本历史恢复、语法标记提示、格式条、斜杠菜单、表情补全、内置 HTTP 图床与图片上传命令；应用内更新会下载并校验安装包，Windows 与 AppImage 可重启更新。',
  },
]
