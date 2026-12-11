# FFmpeg 分发说明

PrismReel 通过独立 FFmpeg 子进程编码视频。PrismReel 源码采用 MIT 许可证，发行包内的 FFmpeg 二进制及其第三方库遵循随包提供的许可证。

## 获取源码与许可证

- Windows x64 和 macOS x64 的二进制、许可证和上游告知文件来自 [ffmpeg-static b6.1.1](https://github.com/eugeneware/ffmpeg-static/releases/tag/b6.1.1)。Windows 构建者提供了 [实际构建所用的 FFmpeg 源码提交](https://github.com/FFmpeg/FFmpeg/commit/e38092ef93)。macOS x64 源码入口以二进制输出的版本为准。
- macOS ARM64 的发行包在应用签名前从固定的 [FFmpeg 6.1.7 源码](https://ffmpeg.org/releases/ffmpeg-6.1.7.tar.xz) 和 [x264 源码](https://deb.debian.org/debian/pool/main/x/x264/x264_0.165.3223+git20250910.0480cb0.orig.tar.xz) 构建，保留 VideoToolbox 硬件编码和 x264 软件编码。构建步骤和源码 SHA-256 见 [构建脚本](../scripts/build-macos-arm64-ffmpeg.sh)。在 Apple Silicon 上本地打包需要原生 Node.js、Xcode Command Line Tools 和 `pkg-config`（`brew install pkgconf`）。
- 每次发版的 `FFmpeg-*.md` 附件列出实际打包程序的版本、构建参数、SHA-256、有效许可证与源码入口。
- 安装或解压后，在应用资源目录的 `app.asar.unpacked/node_modules/ffmpeg-static/` 中可找到 FFmpeg 和相邻的 `.LICENSE`、`.README` 文件。

发行工作流分别在 Windows x64、macOS ARM64 与 macOS x64 的实际打包目录中运行 `node scripts/verify-packaged-ffmpeg.mjs`，确认构建选项、有效许可证、编码器和随包告知文件，并用随包程序编码、解码带音轨的测试 MP4。[FFmpeg 官方许可证说明](https://www.ffmpeg.org/legal.html)

## English

PrismReel runs the bundled FFmpeg executable as a separate process. PrismReel source is MIT-licensed. FFmpeg and its bundled libraries follow their own licenses. The platform-specific `FFmpeg-*.md` files in each release list the executable version, build configuration, SHA-256, license and source locations. The shipped `.LICENSE` and `.README` files are next to the binary. [Upstream build assets](https://github.com/eugeneware/ffmpeg-static/releases/tag/b6.1.1)
