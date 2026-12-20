把 Windows 安装包放到这个目录，官网的「下载」栏目默认就指向这里：

    inkmark_0.1.1_x64-setup.exe      （Windows 10/11 x64）
    inkmark_0.1.1_arm64-setup.exe    （Windows 11 ARM64）
    inkmark_0.1.1_x86-setup.exe      （Windows 10 32 位）
    inkmark_0.1.1_amd64.AppImage     （Linux x64 免安装）
    inkmark_0.1.1_amd64.deb          （Linux x64 Debian/Ubuntu）

npm run build:win 会构建 Windows 三架构并投递到本目录和 G:\；npm run build:linux 会构建 deb / AppImage 并投递到本目录和 G:\。
出包后同步更新 site/src/config.ts 里 RELEASE 与 Windows variants 的 version / size / md5 / url。
macOS 安装包需在 macOS 上构建，就绪后放到本目录，并在 PLATFORMS 对应项填 url/fileName/size/md5/version 并设 available: true。
不想把二进制提交进仓库，就把 url 换成网盘或 Release 的直链。
