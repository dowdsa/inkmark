import { PLATFORMS, RELEASE, SITE_ORIGIN, installerSizeRange } from './config.ts'
import { FAQ_ITEMS } from './faq.ts'
import { BENCH_DOC_SIZE, PERF_AFTER_MS } from './perfData.ts'

const HOME = `${SITE_ORIGIN}/`
const PRODUCT_INTRO = 'inkmark 是对标 Typora 的桌面 Markdown 编辑器'

/** 结构化数据：官网 / 软件应用 / 常见问题（SEO + GEO） */
export function buildJsonLd() {
  const availablePlatforms = PLATFORMS.filter((platform) =>
    platform.variants.some((variant) => variant.available),
  )
  const softwareRequirements = availablePlatforms.flatMap((platform) =>
    platform.variants
      .filter((variant) => variant.available)
      .map((variant) => `${platform.name} ${variant.label}: ${variant.requirement}`),
  )
  const featureList = [
    '所见即所得与源码模式',
    '中文输入法与大文档性能优化',
    '自绘标题栏、圆角卡片与胶囊标签界面',
    '行内公式（KaTeX）与 mermaid / flow / sequence 图表',
    '多标签页与 Ctrl+P 快速打开',
    '分栏预览：左边写 Markdown 原文，右边同步看排版效果',
    '文件树与文档列表切换（标题、摘要、日期）',
    '文件树、可折叠大纲与查找替换',
    '字数统计、LF/CRLF 换行符、字符集切换与当前文件路径',
    '偏好设置：语言切换、版本历史、语法标记提示、格式条、斜杠菜单、表情补全、图片上传命令',
    '应用内检查更新：进度条、HTTPS/MD5 校验与 Windows/AppImage 重启更新',
    '本地图片显示、浅色/深色主题与语法高亮',
    '专注模式与打字机模式（所见即所得 / 源码 / 分栏模式均支持）',
    '语法提示：英文重复词与中文标点误用，支持源码模式',
    '文件夹搜索支持区分大小写 / 全字 / 正则；查找替换支持捕获组',
    '图片尺寸语法、Markdown ↔ HTML 图片语法互转与内置 HTTP 图床',
    '警告框、脚注、链接引用、目录、下划线 / 注释 / 内联公式等扩展语法',
    '主题 CSS 热加载、菜单限高滚动与子菜单不溢出',
    '导入导出 HTML / PDF / 图片 / Word / LaTeX / EPUB（PDF 支持页眉页脚，Pandoc 可选）',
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
        description: `${PRODUCT_INTRO}，主打中文输入与大文档性能，安装包约 ${installerSizeRange()}。`,
      },
      {
        '@type': 'SoftwareApplication',
        '@id': `${HOME}#software`,
        name: 'inkmark',
        url: HOME,
        description: `${PRODUCT_INTRO}，为中文输入与大文档优化，${BENCH_DOC_SIZE} 文档实测约 ${PERF_AFTER_MS}ms/键，无云端、无账号、不收集数据。`,
        applicationCategory: 'UtilitiesApplication',
        operatingSystem: availablePlatforms
          .map((platform) => platform.requirement.split('·')[0].trim())
          .join(', '),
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

/** 更新日志 / 反馈页结构化数据：WebPage + BreadcrumbList（首页 → 当前页） */
export function buildSubpageJsonLd(page: 'changelog' | 'feedback') {
  const meta = {
    changelog: {
      url: `${SITE_ORIGIN}/changelog.html`,
      name: '更新日志 · inkmark',
      description: 'inkmark 更新日志：各版本的新增、改进与修复。',
      breadcrumb: '更新日志',
    },
    feedback: {
      url: `${SITE_ORIGIN}/feedback.html`,
      name: '问题反馈 · inkmark',
      description: '向 inkmark 提交应用 Bug 反馈或整改建议。',
      breadcrumb: '问题反馈',
    },
  }[page]
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': `${meta.url}#webpage`,
        url: meta.url,
        name: meta.name,
        description: meta.description,
        inLanguage: 'zh-CN',
        isPartOf: { '@id': `${HOME}#website` },
        primaryImageOfPage: { '@type': 'ImageObject', url: `${SITE_ORIGIN}/assets/og.png`, width: 1200, height: 630 },
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${meta.url}#breadcrumb`,
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: '首页', item: HOME },
          { '@type': 'ListItem', position: 2, name: meta.breadcrumb, item: meta.url },
        ],
      },
    ],
  }
}
