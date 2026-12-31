把 Windows 安装包放到这个目录，官网的「下载」栏目默认就指向这里：

    inkmark_0.3.0_x64-setup.exe      （Windows 10/11 x64）
    inkmark_0.3.0_arm64-setup.exe    （Windows 11 ARM64）
    inkmark_0.3.0_x86-setup.exe      （Windows 10 32 位）
    inkmark_0.3.0_amd64.AppImage     （Linux x64 免安装）
    inkmark_0.3.0_amd64.deb          （Linux x64 Debian/Ubuntu）
    inkmark_0.3.0_aarch64.dmg        （macOS 12+ Apple Silicon，待 macOS 主机/CI 构建）
    inkmark_0.3.0_x64.dmg            （macOS 12+ Intel，同上）

npm run build:win 会构建 Windows 三架构并投递到本目录和 G:\；npm run build:linux 会构建 deb / AppImage 并投递到本目录和 G:\；macOS DMG 由 GitHub Actions（build-macos.yml）构建后下载放本目录。
出包后同步更新 site/src/config.ts 里 RELEASE 与各平台 variants 的 version / size / md5 / url。
macOS 安装包需在 macOS 上构建（或 GitHub Actions 的 macOS runner），构建后放到本目录并同步 PLATFORMS 的 macOS variants。
不想把二进制提交进仓库，就把 url 换成网盘或 Release 的直链。
