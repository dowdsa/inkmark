把 Windows 安装包放到这个目录，官网的「下载」按钮默认就指向这里：

    inkmark_0.1.1_x64-setup.exe

出包后同步更新 site/src/config.ts 里 RELEASE 的 version / size / md5 / url 四处。
不想把 5MB 的二进制提交进仓库，就把 RELEASE.url 换成网盘或 Release 的直链。
