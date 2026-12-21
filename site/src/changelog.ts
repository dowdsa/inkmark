type ChangelogGroup = {
  label: string
  items: string[]
}

export type ChangelogRelease = {
  version: string
  date: string
  current?: boolean
  groups: ChangelogGroup[]
}

// 新版本在最上面；改这里后跑 npm run site:build 会自动预渲染进静态 HTML。
export const CHANGELOG: ChangelogRelease[] = [
  {
    version: '0.1.2',
    date: '2026-12-21',
    current: true,
    groups: [
      {
        label: '新增',
        items: [
          '状态栏支持 LF / CRLF 换行符切换，字数面板点击空白或 Esc 关闭',
          '文件树文件夹展开/闭合图标、大纲折叠跳转与搜索框留白',
          '官网独立更新日志页与页面淡出淡入过渡动画',
        ],
      },
      {
        label: '改进',
        items: [
          '界面整体柔和化：配色、圆角、阴影、查找面板、偏好设置与弹窗',
          '正文字号对齐 Typora github 主题基准 16px，标题与界面控件同步上调',
          '深色主题代码块与源码模式语法高亮跟随主题；新增更柔和的浅色/深色主题',
        ],
      },
      {
        label: '修复',
        items: [
          '多标签切换后未保存标记与崩溃快照丢失，文件树根目录被当前文件父目录替换',
          '多标签粘贴图片、本地图片显示、编码写回与大文件搜索截断问题',
          '检查更新失败或返回格式错误时不再误报为已是最新',
        ],
      },
    ],
  },
  {
    version: '0.1.1',
    date: '2026-12-21',
    groups: [
      {
        label: '新增',
        items: [
          'Windows x64 / ARM64 / x86、macOS arm64 / x64、Linux AppImage / deb 安装包',
          '本地图片按文档目录显示，粘贴图片落盘到 assets/ 并插入相对路径',
          '多标签页、全局搜索与崩溃恢复快照（包含未落盘的图片）',
          '导出 HTML 保留公式与图表；Pandoc 导入导出 Word / LaTeX / HTML / EPUB',
          '状态栏右下角新增换行符切换按钮（LF / CRLF）；字数面板点击空白或 Esc 关闭',
        ],
      },
      {
        label: '改进',
        items: [
          '734KB 大文档输入延迟实测降到 ~220ms/键',
          '系统原生标题栏与菜单栏，对齐 Typora 经典模式',
          '支持 GB18030 / UTF-8 BOM 文本按原编码写回',
        ],
      },
      {
        label: '修复',
        items: [
          '多标签切换后未保存标记与快照丢失',
          '外部改动监听、图片重名覆盖与搜索大文件截断问题',
          '导出 HTML 在关闭图表语法时不再偷偷渲染图表',
          '深色主题代码块背景与语法高亮可读性，查找面板排版、大纲点击指针、展开按钮、文件夹展开/闭合图标与文件树根目录保持，整体字号上调一档',
        ],
      },
    ],
  },
]
