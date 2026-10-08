# 构建

## Linux 本机（开发/调试）

```bash
npm run tauri dev
```

## Windows 安装包（Linux 上交叉编译）

一次性环境（本机已完成）：

```bash
rustup target add x86_64-pc-windows-msvc
cargo install cargo-xwin
apt-get install -y llvm clang nsis
ln -sf /usr/lib/llvm-14/bin/llvm-rc /usr/local/bin/llvm-rc
# Ubuntu 无 clang-cl，用 driver-mode 包装
echo '#!/bin/sh' > /usr/local/bin/clang-cl && echo 'exec clang --driver-mode=cl "$@"' >> /usr/local/bin/clang-cl && chmod +x /usr/local/bin/clang-cl
# Ubuntu 的 nsis 缺 3.09+ 头文件，用 tauri 官方 NSIS 覆盖 Include/
curl -sL -o /tmp/nsis.zip https://github.com/tauri-apps/binary-releases/releases/download/nsis-3.11/nsis-3.11.zip
unzip -q -o /tmp/nsis.zip -d /tmp && cp -r /tmp/nsis-3.11/Include/* /usr/share/nsis/Include/
# bundler 硬编码找 makensis.exe
ln -sf /usr/bin/makensis /usr/local/bin/makensis.exe
```

之后每次打包：

```bash
source ~/.cargo/env
npx tauri build --target x86_64-pc-windows-msvc --runner cargo-xwin
```

产物：`src-tauri/target/x86_64-pc-windows-msvc/release/bundle/nsis/inkmark_<版本>_x64-setup.exe`

注意：交叉编译未签名（无证书）；MSI 类型在 Linux 上不可用，只有 NSIS。
