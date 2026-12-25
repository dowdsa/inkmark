// 发布数据与各平台下载配置：部署时只改这里
export const FEEDBACK_API = '/api/feedback'

export const RELEASE = {
  version: '0.2.1',
  size: '5.59 MiB',
  md5: '1ceaedcdfc4526c50e36ce9db9f0a457',
  url: './download/inkmark_0.2.1_x64-setup.exe',
  name: 'inkmark_0.2.1_x64-setup.exe',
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
        url: './download/inkmark_0.2.1_arm64-setup.exe',
        fileName: 'inkmark_0.2.1_arm64-setup.exe',
        size: '5.34 MiB',
        md5: 'a5195330cbeba0ac126724d2b8d2bbd9',
        version: '0.2.1',
      },
      {
        id: 'x86',
        label: 'x86（32 位）',
        requirement: 'Windows 10 32 位',
        available: true,
        url: './download/inkmark_0.2.1_x86-setup.exe',
        fileName: 'inkmark_0.2.1_x86-setup.exe',
        size: '5.37 MiB',
        md5: 'b27af376e6f4ca510a5ac553c5965001',
        version: '0.2.1',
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
        url: './download/inkmark_0.2.1_aarch64.dmg',
        fileName: 'inkmark_0.2.1_aarch64.dmg',
        size: '6.78 MiB',
        md5: '4c7252f233f7d3bd0184d5cf6fba574c',
        version: '0.2.1',
      },
      {
        id: 'mac-x64',
        label: 'Intel（x64）',
        requirement: 'macOS 12+ · Intel',
        available: true,
        url: './download/inkmark_0.2.1_x64.dmg',
        fileName: 'inkmark_0.2.1_x64.dmg',
        size: '7.09 MiB',
        md5: 'd9e6d72f1413d3024fe88af9e272b161',
        version: '0.2.1',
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
        url: './download/inkmark_0.2.1_amd64.AppImage',
        fileName: 'inkmark_0.2.1_amd64.AppImage',
        size: '82.64 MiB',
        md5: '3cd9c97073cb7e580583bc6785ec096f',
        version: '0.2.1',
      },
      {
        id: 'deb',
        label: 'deb（x64 · Debian / Ubuntu）',
        requirement: 'Debian / Ubuntu x64',
        available: true,
        url: './download/inkmark_0.2.1_amd64.deb',
        fileName: 'inkmark_0.2.1_amd64.deb',
        size: '7.70 MiB',
        md5: '945801ad0c812504b615e921da58452a',
        version: '0.2.1',
      },
    ],
  },
]
