# FFmpeg 分发说明

PrismReel 通过独立 FFmpeg 子进程编码视频。PrismReel 源码采用 MIT 许可证，发行包内的 FFmpeg 二进制及其第三方库遵循随包提供的许可证。

## 获取源码与许可证

- Windows x64 和 macOS x64 的二进制、许可证和上游告知文件来自 [ffmpeg-static b6.1.1](https://github.com/eugeneware/ffmpeg-static/releases/tag/b6.1.1)。Windows 构建者提供了 [实际构建所用的 FFmpeg 源码提交](https://github.com/FFmpeg/FFmpeg/commit/e38092ef93)。macOS x64 源码入口以二进制输出的版本为准。
- macOS ARM64 的发行包在应用签名前从固定的 [FFmpeg 6.1.7 源码](https://ffmpeg.org/releases/ffmpeg-6.1.7.tar.xz) 和 [x264 源码](https://deb.debian.org/debian/pool/main/x/x264/x264_0.165.3223+git20250910.0480cb0.orig.tar.xz) 构建，保留 VideoToolbox 硬件编码和 x264 软件编码。构建步骤和源码 SHA-256 见 [构建脚本](../scripts/build-macos-arm64-ffmpeg.sh)。在 Apple Silicon 上本地打包需要原生 Node.js、Xcode Command Line Tools 和 `pkg-config`（`brew install pkgconf`）。
- 每次发版的 `FFmpeg-*.md` 附件列出实际打包程序的版本、构建参数、SHA-256、有效许可证与源码入口。
- 安装或解压后，在应用资源目录的 `app.asar.unpacked/node_modules/ffmpeg-static/` 中可找到 FFmpeg 和相邻的 `.LICENSE`、`.README` 文件。

发行工作流分别在 Windows x64、macOS ARM64 与 macOS x64 的实际打包目录中运行 `node scripts/verify-packaged-ffmpeg.mjs`，确认构建选项、有效许可证、编码器和随包告知文件，并用随包程序编码、解码带音轨的测试 MP4。[FFmpeg 官方许可证说明](https://www.ffmpeg.org/legal.html)

## 编码路径与兼容性

视频输出为 H.264 MP4。启用硬件优先时，主进程在本机试编码后选择可用编码器，Windows 探测 NVENC、AMF、QSV 和 Media Foundation，macOS 探测 VideoToolbox。关闭硬件优先或探测不到可用硬件时选择 libx264。音频导出在原始帧编码与 WebCodecs 混流两条路径共用统一的 48 kHz 采样率与 AAC 码率配置（`standard` 256k、`high` / `master` 320k）：原声且具备受控源文件时直接由 FFmpeg 裁剪、结构化淡化并编码 AAC，绕过中间 WAV 与所有 DSP 染色；启用开放声场或变速时由与实时同构的 `OfflineAudioContext` 渲染 48 kHz / 24-bit 立体声 PCM WAV（链尾含 4x 过采样 `-1.0 dBTP` 安全峰值保护）后混流，不再使用 FFmpeg 滤镜字符串近似替代；仅媒体元素可播且请求声场处理时明确提示限制。无音轨工程可单独输出视频。离线 WAV 上限为 160 MiB，超过时会提示缩短片段。[编码器探测](../apps/main/src/core/ffmpeg-export-service.ts) · [导出参数](../apps/main/src/core/ffmpeg-args.ts) · [离线音频](../apps/renderer/src/engine/audio/offline-audio-renderer.ts)

默认子目录名为 `prismreel-download`。Windows 优先尝试可写的 `D:\prismreel-download`，再依次尝试系统视频、下载和桌面目录。macOS 优先使用系统下载目录，再尝试影片和桌面目录。也可以在应用中更改默认目录，或通过保存对话框选择单次输出路径。FFmpeg 写入目标同目录的临时 MP4，确认帧数与编码结果后改名交付。[平台目录解析](../apps/main/src/core/export-dir-resolver.ts) · [编码会话](../apps/main/src/core/export-session-runner.ts)

本机执行 `pnpm package --dir` 后，可运行 `node scripts/verify-packaged-ffmpeg.mjs` 检查随包二进制及许可附件。`node apps/main/tests/smoke/export-audit.mjs` 另行解码实际合成的 RGBA 与 YUV420p 短片，验证画面方向、色块、音轨与取消清理。[技术栈与帧传输](./tech-stack.md) · [发版流程](./publish.md)

## English

PrismReel runs the bundled FFmpeg executable as a separate process. PrismReel source is MIT-licensed. FFmpeg and its bundled libraries follow their own licenses. The platform-specific `FFmpeg-*.md` files in each release list the executable version, build configuration, SHA-256, license and source locations. The shipped `.LICENSE` and `.README` files are next to the binary. [Upstream build assets](https://github.com/eugeneware/ffmpeg-static/releases/tag/b6.1.1)
