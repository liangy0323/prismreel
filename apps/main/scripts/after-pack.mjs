import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import electronBuilder from 'electron-builder';

const { Arch } = electronBuilder;

/**
 * 为 Apple Silicon 发行包在签名前替换 FFmpeg 和随包告知文件。
 * 上游 ARM64 二进制启用了不可再分发的构建选项，改用从固定源码构建的版本。
 * 仅写入应用产物，避免修改 pnpm 工作区依赖或影响本地开发。
 *
 * @param {import('electron-builder').AfterPackContext} context Electron Builder 提供的目标平台与产物位置。
 */
export default function prepareMacArm64Ffmpeg(context) {
  if (context.electronPlatformName !== 'darwin' || context.arch !== Arch.arm64) return;
  if (process.platform !== 'darwin' || process.arch !== 'arm64') {
    throw new Error('macOS ARM64 发行包需要在 Apple Silicon 上使用原生 Node.js 打包。');
  }

  const binary = join(
    context.appOutDir,
    `${context.packager.appInfo.productFilename}.app`,
    'Contents',
    'Resources',
    'app.asar.unpacked',
    'node_modules',
    'ffmpeg-static',
    'ffmpeg'
  );
  if (!existsSync(binary)) throw new Error(`找不到随包 FFmpeg：${binary}`);

  const workDir = mkdtempSync(join(tmpdir(), 'prismreel-ffmpeg-'));
  try {
    const script = fileURLToPath(new URL('../../../scripts/build-macos-arm64-ffmpeg.sh', import.meta.url));
    execFileSync('/bin/bash', [script, workDir, binary], { stdio: 'inherit' });
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}
