import { execFileSync } from 'node:child_process';
import { globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, join, resolve } from 'node:path';

/**
 * 用随包程序编码并解码一段带音轨的测试视频，验证用户缺少硬件编码器时的 MP4 导出链路。
 * 通过管道传递测试片段，失败时终止校验，不在发行目录留下测试文件。
 *
 * @param {string} binary 已打包的 FFmpeg 可执行文件路径。
 */
function verifySoftwareMp4(binary) {
  const flags = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-xerror'];
  const options = { windowsHide: true, timeout: 15000 };
  const sample = execFileSync(
    binary,
    [
      ...flags,
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=64x64:rate=12',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:sample_rate=44100',
      '-t',
      '0.25',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-movflags',
      '+frag_keyframe+empty_moov',
      '-f',
      'mp4',
      'pipe:1',
    ],
    options
  );
  execFileSync(binary, [...flags, '-i', 'pipe:0', '-map', '0:v:0', '-map', '0:a:0', '-f', 'null', '-'], {
    ...options,
    input: sample,
  });
}

/**
 * 根据实际打包的 FFmpeg 二进制与同目录告知文件生成平台核对报告。
 * 版本和有效许可证以二进制输出为准，避免把 npm 下载标签或通用 README 当作构建事实。
 *
 * @param {string} outputDir 包含免安装程序或 macOS 应用的目录。
 * @param {string} reportDir 保存发行附件报告的目录。
 */
function verifyPackagedFfmpeg(outputDir, reportDir) {
  const executableName = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const binaries = globSync(`**/app.asar.unpacked/node_modules/ffmpeg-static/${executableName}`, { cwd: outputDir });
  if (binaries.length !== 1) {
    throw new Error(`在 ${outputDir} 中期望找到一个随包 FFmpeg，实际找到 ${binaries.length} 个。`);
  }

  const binary = join(outputDir, binaries[0]);
  const licenseFile = readFileSync(binary + '.LICENSE', 'utf8').trim();
  const upstreamReadme = readFileSync(binary + '.README', 'utf8').trim();
  if (!licenseFile || !upstreamReadme) {
    throw new Error('FFmpeg 随包许可证或上游说明为空。');
  }
  const versionText = execFileSync(binary, ['-version'], { encoding: 'utf8', windowsHide: true, timeout: 15000 });
  const configure = /^configuration: (.+)$/m.exec(versionText)?.[1];
  if (configure?.split(/\s+/).includes('--enable-nonfree')) {
    throw new Error('当前 FFmpeg 构建包含 --enable-nonfree，不能用于公开发行。');
  }
  const legalText = execFileSync(binary, ['-hide_banner', '-L'], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 15000,
  });
  const version = /^ffmpeg version (\S+)/m.exec(versionText)?.[1];
  const baseVersion = version?.match(/^\d+\.\d+(?:\.\d+)?/)?.[0];
  const license =
    /under the terms of the (GNU (?:Lesser )?General Public License) as published by .*?version ([\d.]+)/i.exec(
      legalText.replace(/\s+/g, ' ')
    );
  if (!version || !baseVersion || !configure || !license) {
    throw new Error('FFmpeg 输出缺少可核对的版本、配置或许可证。');
  }
  const encoders = execFileSync(binary, ['-hide_banner', '-encoders'], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 15000,
  });
  if (!/^ V\S{5}\s+libx264\s/m.test(encoders)) {
    throw new Error('随包 FFmpeg 缺少 MP4 导出回退用的 libx264 编码器。');
  }
  if (process.platform === 'darwin' && !/^ V\S{5}\s+h264_videotoolbox\s/m.test(encoders)) {
    throw new Error('macOS 随包 FFmpeg 缺少 VideoToolbox H.264 编码器。');
  }
  verifySoftwareMp4(binary);

  const sha = createHash('sha256').update(readFileSync(binary)).digest('hex');
  const source = /^Source Code:\s*(https:\/\/github\.com\/FFmpeg\/FFmpeg\/commit\/[a-f\d]+)\s*$/im.exec(
    upstreamReadme
  )?.[1];
  const upstream = 'https://github.com/eugeneware/ffmpeg-static/releases/tag/b6.1.1';
  const sourceRelease = `https://ffmpeg.org/releases/ffmpeg-${baseVersion}.tar.xz`;
  const x264Source =
    /^x264 source: (https:\/\/deb\.debian\.org\/debian\/pool\/main\/x\/x264\/\S+\.orig\.tar\.xz)$/m.exec(
      upstreamReadme
    )?.[1];
  const buildRecipe = x264Source && 'scripts/build-macos-arm64-ffmpeg.sh';
  const platform = `${process.platform}-${process.arch}`;
  const report = [
    `# FFmpeg · ${platform}`,
    '',
    `- 二进制 / Binary: \`${basename(binary)}\` (${version})`,
    `- SHA-256: \`${sha}\``,
    `- 许可证 / License reported by binary: ${license[1]}, version ${license[2]} or later`,
    buildRecipe
      ? `- 构建脚本 / Build recipe: \`${buildRecipe}\` (PrismReel source release)`
      : `- 构建与上游告知文件 / Upstream binaries and notices: [ffmpeg-static b6.1.1](${upstream})`,
    `- FFmpeg 源码 / FFmpeg source: [${source ? '构建者标明的提交 / Build commit' : '对应版本源码发行包 / Source release'}](${source ?? sourceRelease})`,
    ...(x264Source ? [`- x264 源码 / x264 source: [构建所用源码包 / Build source](${x264Source})`] : []),
    `- 随包附有 \`${basename(binary)}.LICENSE\` 和 \`${basename(binary)}.README\`。`,
    '- MP4 冒烟 / Smoke test: 已用 libx264 和 AAC 编码测试视频，并成功解码两条轨道。',
    '',
    '## Build configuration',
    '',
    '~~~text',
    configure,
    '~~~',
    '',
    '## License output',
    '',
    legalText.trim(),
    '',
  ].join('\n');
  mkdirSync(reportDir, { recursive: true });
  const target = join(reportDir, `FFmpeg-${platform}.md`);
  writeFileSync(target, report, 'utf8');
  console.log(`已核对 FFmpeg ${version} · ${target}`);
}

try {
  verifyPackagedFfmpeg(resolve(process.argv[2] || 'release'), resolve(process.argv[3] || 'release-assets'));
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
