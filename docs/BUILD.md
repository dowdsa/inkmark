# 构建

## Linux 本机（开发/调试）

```bash
npm run tauri dev
```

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
- `build:win` 里的 `/mnt/g` 投递路径是 WSL 专用的——脚本在 `/mnt/g` 不存在时会跳过投递（不会报错），仍会复制到 `site/public/download/`
