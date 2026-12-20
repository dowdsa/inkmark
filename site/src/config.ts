// 发布数据与各平台下载配置：部署时只改这里
export const RELEASE = {
  version: '0.1.1',
  size: '5.42 MiB',
  md5: '4de0dd825cef9b01f5c9fa409bca8f8c',
  url: './download/inkmark_0.1.1_x64-setup.exe',
  name: 'inkmark_0.1.1_x64-setup.exe',
}

export type PlatformId = 'windows' | 'macos' | 'linux'

export type PlatformRelease = {
  id: PlatformId
  name: string
  requirement: string
  format: string
  note: string
  available: boolean
  url?: string
  fileName?: string
  size?: string
  md5?: string
  version?: string
}

// 下载栏目按系统展示；没有安装包时 available: false，页面显示「暂未提供安装包」，不放空链接
export const PLATFORMS: PlatformRelease[] = [
  {
    id: 'windows',
    name: 'Windows',
    requirement: 'Windows 10 / 11 · x64',
    format: 'NSIS 安装包（.exe）',
    note: '未签名，首次运行时 Windows 会拦一下：点「更多信息 → 仍要运行」。',
    available: true,
    url: RELEASE.url,
    fileName: RELEASE.name,
    size: RELEASE.size,
    md5: RELEASE.md5,
    version: RELEASE.version,
  },
  {
    id: 'macos',
    name: 'macOS',
    requirement: 'macOS 12+ · Apple Silicon / Intel',
    format: 'DMG 安装包',
    note: '安装包准备中，就绪后在此提供下载。',
    available: false,
  },
  {
    id: 'linux',
    name: 'Linux',
    requirement: 'Linux x64 · AppImage / deb',
    format: 'AppImage · deb 安装包',
    note: '安装包准备中，就绪后在此提供下载。',
    available: false,
  },
]
