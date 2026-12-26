# 构建

## 环境要求

- Node.js `26.15`（`.nvmrc` 固定到 minor；用 nvm 时在仓库根执行 `nvm use`，CI 也按 `.nvmrc` 安装）
- Rust 工具链见 AGENTS.md（Linux 本机构建需 WebKitGTK/GTK 3 开发库）

## Linux 本机（开发/调试）

```bash
npm run tauri dev
```

## Linux 安装包（Linux 本机构建）

依赖（本机已装）：WebKitGTK 4.1 / GTK 3 开发库、`dpkg-deb`、`fakeroot`；
AppImage 打包时 Tauri 会自动下载 `linuxdeploy`。

```bash
source ~/.cargo/env
npm run build:linux            # deb + AppImage
npm run build:linux:deb        # 只构建 deb
npm run build:linux:appimage   # 只构建 AppImage
```

产物：`src-tauri/target/release/bundle/deb/inkmark_<版本>_amd64.deb` 与
`.../bundle/appimage/inkmark_<版本>_amd64.AppImage`；脚本自动投递到 `/mnt/g` 与 `site/public/download/`。
注意：deb 依赖 `libwebkit2gtk-4.1-0`、`libgtk-3-0`；AppImage 体积较大（内置依赖，约 81 MiB）但免安装。

## macOS 安装包（需 macOS 主机或 GitHub Actions macOS runner）

Tauri 的 macOS 打包需要 Apple SDK、`hdiutil`、`codesign`，**不能从 Linux 交叉编译**。
本机没有 macOS 设备时，用 `.github/workflows/build-macos.yml` 的 GitHub Actions `macos-15-intel` runner 构建
（`macos-15` 现在指向 arm64 runner，容量紧张时排队 15 分钟会被取消；x64 的 `macos-15-intel` 交叉编译两个架构）
（私有仓库私有可用；手动触发 `workflow_dispatch`，产物作为 Actions artifact 上传）：

```bash
gh workflow run build-macos.yml -R <owner>/inkmark
gh run watch -R <owner>/inkmark
gh run download <run-id> -R <owner>/inkmark -D /tmp/macos-artifacts
```

workflow 构建 `aarch64-apple-darwin`（Apple Silicon）和 `x86_64-apple-darwin`（Intel）两个矩阵任务，
每个任务跑 `npm run build:mac:<arch>` 并上传 `inkmark-macos-<arch>` artifact。
也可以在任何真实 macOS 主机上直接跑（先装 Xcode command line tools、Rust、Node）：

```bash
rustup target add aarch64-apple-darwin x86_64-apple-darwin
npm run build:mac              # Apple Silicon + Intel
npm run build:mac:arm64        # 只构建 Apple Silicon
npm run build:mac:x64          # 只构建 Intel
```

产物：`src-tauri/target/<target>/release/bundle/dmg/inkmark_<版本>_<arch>.dmg`（当前已生成
`inkmark_0.2.1_aarch64.dmg` 6.78 MiB 与 `inkmark_0.2.1_x64.dmg` 7.09 MiB，放在 `site/public/download/` 与 `G:\`）。
macOS 的 `print_to_pdf` 用 `WKWebView.printOperationWithPrintInfo` + `NSPrintInfo(NSPrintSaveJob)` 直接写 PDF；
Linux 用 WebKitGTK `PrintOperation` 打到 GTK「Print to File」；两端的自定义页眉/页脚由 `printpdf`+`lopdf` overlay 合成（需要系统有可嵌入字体）；
DMG 未签名时首次打开需在「系统设置 → 隐私与安全性」里选择「仍要打开」。每次出包后把 md5/size 填进
`site/src/config.ts` 的 macOS `variants` 并运行 `npm run site:check`。

## Windows 安装包（Linux 上交叉编译）

一次性环境（本机已完成，**2026-10-09 实测修正过**）：

```bash
rustup target add x86_64-pc-windows-msvc aarch64-pc-windows-msvc i686-pc-windows-msvc
cargo install cargo-xwin
apt-get install -y llvm clang nsis
ln -sf /usr/bin/makensis /usr/local/bin/makensis.exe    # bundler 硬编码找 makensis.exe
```

> ARM64 / x86 必须走 `XWIN_CROSS_COMPILER=clang`（`build:win` 已自动设置）：
> cargo-xwin 默认的 clang-cl 后端会把 MSVC 的 `/imsvc` 原样传给 clang，而 clang 只认 `-isystem`；
> 切到 clang 后端后 cargo-xwin 会生成兼容参数，编译通过。
>
> 本文档以前还写过三步，实测**都不需要**，已删：
> ① 给 `llvm-rc` 建软链 —— llvm 18 自带 `/usr/bin/llvm-rc`；
> ② 写 `clang-cl` 的 driver-mode 包装脚本 —— 链接走 `lld-link`，没用到 clang-cl；
> ③ 用 tauri 官方 nsis-3.11 覆盖 `/usr/share/nsis/Include/` —— Ubuntu 24.04 的 nsis 3.09 直接能用。
> 编译日志里会有 `clang-cl ... exit status: 1` 的警告（`cc` crate 探测编译器家族失败），**不影响产物**。

之后每次打包（一条命令，编译完全部三架构并自动投递到 G:\ 与 `site/public/download/`）：

```bash
source ~/.cargo/env
npm run build:win              # x64 + ARM64 + x86
npm run build:win:x64          # 只构建 x64
npm run build:win:arm64        # 只构建 ARM64
npm run build:win:x86          # 只构建 x86（32 位）
```

产物：`src-tauri/target/<target>/release/bundle/nsis/inkmark_<版本>_{x64,arm64,x86}-setup.exe`。
`build:win` 由 `scripts/build-windows.cjs` 依次调用 `tauri build --runner cargo-xwin --bundles nsis`，
并把安装包复制到 `/mnt/g`（= Windows 的 `G:\`）与 `site/public/download/`。只想编译不投递就自己跑：

```bash
npx tauri build --target x86_64-pc-windows-msvc --runner cargo-xwin --bundles nsis
XWIN_CROSS_COMPILER=clang npx tauri build --target aarch64-pc-windows-msvc --runner cargo-xwin --bundles nsis
XWIN_CROSS_COMPILER=clang npx tauri build --target i686-pc-windows-msvc --runner cargo-xwin --bundles nsis
```

支持范围：Windows 10/11 x64、Windows 11 ARM64、Windows 10 32 位（x86）。Tauri 2 / Rust 现行工具链不支持 Windows 7/8，未验证。

注意：

- **`--bundles nsis` 必须加**：tauri.conf.json 里 `targets` 是 `"all"`，Windows 目标下会连带尝试 MSI(WiX)，而 WiX 在 Linux 上不可用
- 交叉编译未签名（无证书），装的时候会有 SmartScreen 提示，点「更多信息 → 仍要运行」
- 安装程序运行时需要 WebView2（Win10/11 自带；缺失会去下 bootstrapper，要联网）
- 升级安装直接在旧版本上覆盖，不再弹出卸载/重装页面：`src-tauri/nsis/installer.nsi` 基于 Tauri CLI 2.12.1 的模板修改（`PageReinstall` 在升级时跳过页面），`tauri.conf.json` 的 `bundle.windows.nsis.template` 指向它；升级 Tauri CLI 时需同步该模板
- `build:win` 里的 `/mnt/g` 投递路径是 WSL 专用的——脚本在 `/mnt/g` 不存在时会跳过投递（不会报错），仍会复制到 `site/public/download/`
