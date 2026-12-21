// 发布数据与各平台下载配置：部署时只改这里
export const FEEDBACK_API = '/api/feedback'

export const RELEASE = {
  version: '0.1.2',
  size: '5.46 MiB',
  md5: '8a2690ee54b1dcb1c02e6dc447e015ed',
  url: './download/inkmark_0.1.2_x64-setup.exe',
  name: 'inkmark_0.1.2_x64-setup.exe',
}

export type PlatformId = 'windows' | 'macos' | 'linux'

export type PlatformVariant = {
  id: string
  label: string
  requirement: string
  available: boolean
  url?: string
  fileName?: string
  size?: string
  md5?: string
  version?: string
}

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
  variants?: PlatformVariant[]
}

// 下载栏目按系统展示；没有安装包时 available: false，页面显示「暂未提供安装包」，不放空链接
export const PLATFORMS: PlatformRelease[] = [
  {
    id: 'windows',
    name: 'Windows',
    requirement: 'Windows 10 / 11 · 支持 x64 / ARM64 / x86',
    format: 'NSIS 安装包（.exe）',
    note: '未签名，首次运行时 Windows 会拦一下：点「更多信息 → 仍要运行」。',
    available: true,
    variants: [
      {
        id: 'x64',
        label: 'x64（64 位 · 推荐）',
        requirement: 'Windows 10 / 11 x64',
        available: true,
        url: RELEASE.url,
        fileName: RELEASE.name,
        size: RELEASE.size,
        md5: RELEASE.md5,
        version: RELEASE.version,
      },
      {
        id: 'arm64',
        label: 'ARM64',
        requirement: 'Windows 11 ARM64',
        available: true,
        url: './download/inkmark_0.1.2_arm64-setup.exe',
        fileName: 'inkmark_0.1.2_arm64-setup.exe',
        size: '5.23 MiB',
        md5: '9911e7bf0fc8d5dbe6a1bda1ce6bf536',
        version: '0.1.2',
      },
      {
        id: 'x86',
        label: 'x86（32 位）',
        requirement: 'Windows 10 32 位',
        available: true,
        url: './download/inkmark_0.1.2_x86-setup.exe',
        fileName: 'inkmark_0.1.2_x86-setup.exe',
        size: '5.25 MiB',
        md5: 'c7ee268bbc7fdbaf514ab5d8d5af55ff',
        version: '0.1.2',
      },
    ],
  },
  {
    id: 'macos',
    name: 'macOS',
    requirement: 'macOS 12+ · Apple Silicon / Intel',
    format: 'DMG 安装包',
    note: 'DMG 未签名：首次打开如被系统拦截，请在「系统设置 → 隐私与安全性」里选择「仍要打开」。',
    available: true,
    variants: [
      {
        id: 'mac-arm64',
        label: 'Apple Silicon（arm64）',
        requirement: 'macOS 12+ · Apple Silicon',
        available: true,
        url: './download/inkmark_0.1.2_aarch64.dmg',
        fileName: 'inkmark_0.1.2_aarch64.dmg',
        size: '5.90 MiB',
        md5: 'd4d0453dd6bc4aa1b81b480a47134b65',
        version: '0.1.2',
      },
      {
        id: 'mac-x64',
        label: 'Intel（x64）',
        requirement: 'macOS 12+ · Intel',
        available: true,
        url: './download/inkmark_0.1.2_x64.dmg',
        fileName: 'inkmark_0.1.2_x64.dmg',
        size: '6.09 MiB',
        md5: '40929661be20fdadf9efd6375975b1dc',
        version: '0.1.2',
      },
    ],
  },
  {
    id: 'linux',
    name: 'Linux',
    requirement: 'Linux x64 · AppImage / deb',
    format: 'AppImage · deb 安装包',
    note: 'AppImage 免安装；deb 适用于 Debian / Ubuntu x64。',
    available: true,
    variants: [
      {
        id: 'appimage',
        label: 'AppImage（x64 · 免安装）',
        requirement: 'Linux x64 · 通用发行版',
        available: true,
        url: './download/inkmark_0.1.2_amd64.AppImage',
        fileName: 'inkmark_0.1.2_amd64.AppImage',
        size: '81.64 MiB',
        md5: '35300c37560e82bc7da6da863a3d55bd',
        version: '0.1.2',
      },
      {
        id: 'deb',
        label: 'deb（x64 · Debian / Ubuntu）',
        requirement: 'Debian / Ubuntu x64',
        available: true,
        url: './download/inkmark_0.1.2_amd64.deb',
        fileName: 'inkmark_0.1.2_amd64.deb',
        size: '6.61 MiB',
        md5: '1b6c5e26495222432f6e05a0cbb508d9',
        version: '0.1.2',
      },
    ],
  },
]
