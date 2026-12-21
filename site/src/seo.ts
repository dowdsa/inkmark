import { PLATFORMS, RELEASE } from './config.ts'
import { FAQ_ITEMS } from './faq.ts'

const HOME = 'https://inkmark.lhaox.com/'

/** 结构化数据：官网 / 软件应用 / 常见问题（SEO + GEO） */
export function buildJsonLd() {
  const softwareRequirements = PLATFORMS.flatMap((platform) => {
    if (platform.variants?.length) {
      return platform.variants
        .filter((v) => v.available)
        .map((v) => `${platform.name} ${v.label}: ${v.requirement}`)
    }
    return platform.available ? [`${platform.name}: ${platform.requirement}`] : []
  })
  const featureList = [
    '所见即所得与源码模式',
    '中文输入法与大文档性能优化',
    '行内公式（KaTeX）',
    'mermaid / flow / sequence 图表',
    '多标签页与 Ctrl+P 快速打开',
    '文件树、可折叠大纲与查找替换',
    '状态栏字数统计与 LF/CRLF 换行符切换',
    '本地图片显示、浅色/深色主题与语法高亮',
    '专注模式与打字机模式',
    '导入导出 HTML / PDF / 图片 / Word / LaTeX / EPUB（Pandoc 可选）',
  ]
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': `${HOME}#website`,
        url: HOME,
        name: 'inkmark',
        inLanguage: 'zh-CN',
        description:
          'inkmark 是对标 Typora 的桌面 Markdown 编辑器，主打中文输入与大文档性能，安装包约 5–6MB。',
      },
      {
        '@type': 'SoftwareApplication',
        '@id': `${HOME}#software`,
        name: 'inkmark',
        url: HOME,
        description:
          'inkmark 是对标 Typora 的所见即所得 Markdown 编辑器。为中文输入与大文档优化，746KB 文档实测约 220ms/键，无云端、无账号、不收集数据。',
        applicationCategory: 'UtilitiesApplication',
        operatingSystem: 'Windows 10, Windows 11, macOS 12+, Linux',
        softwareVersion: RELEASE.version,
        downloadUrl: `${HOME}#download`,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'CNY' },
        featureList,
        softwareRequirements: softwareRequirements.join('; '),
      },
      {
        '@type': 'FAQPage',
        '@id': `${HOME}#faq`,
        mainEntity: FAQ_ITEMS.map((item) => ({
          '@type': 'Question',
          name: item.question,
          acceptedAnswer: { '@type': 'Answer', text: item.answer },
        })),
      },
    ],
  }
}
