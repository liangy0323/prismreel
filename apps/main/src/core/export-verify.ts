import { spawn } from 'node:child_process';
import { stat } from 'node:fs/promises';

import type { VerifyExportedMp4Input, VerifyExportedMp4Result } from '@/types';

const parseStreamKb = (stderr: string, streamKind: 'video' | 'audio'): number | null => {
  const regex = new RegExp(`${streamKind}:(\\d+)(?:kB|KiB)`, 'i');
  const match = stderr.match(regex);
  if (!match?.[1]) return null;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) ? parsed : null;
};

const parseProgressOutTimeSec = (stdout: string): number | null => {
  let latestUs: number | null = null;
  for (const line of stdout.split(/\r?\n/)) {
    if (line.startsWith('out_time_us=')) {
      const value = Number.parseInt(line.slice('out_time_us='.length).trim(), 10);
      if (Number.isFinite(value) && value >= 0) {
        latestUs = value;
      }
    }
  }
  return latestUs !== null ? latestUs / 1_000_000 : null;
};

/**
 * 使用随包 FFmpeg 在零像素重解码前提下校验临时成片 MP4 的容器与音视频流完整性：
 * - 显式 `-map 0:v:0`（声明有音频时追加 `-map 0:a:0`），缺失音轨直接返回非零退出码；
 * - 校验视频与音频均存在非零数据写入且播放时长符合预期（为 AAC 编码尾部填充留出合理容差）；
 * - 全程响应 `AbortSignal`，取消时立即终止校验子进程。
 */
export const verifyExportedMp4 = async (input: VerifyExportedMp4Input): Promise<VerifyExportedMp4Result> => {
  if (input.signal.aborted) {
    return { ok: false, reason: '导出校验已取消。' };
  }

  let fileSize: number;
  try {
    fileSize = (await stat(input.filePath)).size;
  } catch {
    return { ok: false, reason: '导出成片临时文件不存在或无法读取。' };
  }
  if (fileSize <= 0) {
    return { ok: false, reason: '导出成片为空文件。' };
  }

  const args = [
    '-hide_banner',
    '-v',
    'info',
    '-progress',
    'pipe:1',
    '-i',
    input.filePath,
    '-map',
    '0:v:0',
    ...(input.expectAudio ? ['-map', '0:a:0'] : []),
    '-c',
    'copy',
    '-f',
    'null',
    '-',
  ];

  return await new Promise<VerifyExportedMp4Result>((resolve) => {
    let settled = false;
    let stdout = '';
    let stderr = '';

    const child = spawn(input.ffmpegPath, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });

    const finish = (result: VerifyExportedMp4Result): void => {
      if (settled) return;
      settled = true;
      input.signal.removeEventListener('abort', onAbort);
      clearTimeout(timeout);
      resolve(result);
    };

    const killChild = (): void => {
      try {
        if (child.exitCode === null && !child.signalCode) {
          child.kill('SIGTERM');
          const hardKill = setTimeout(() => {
            try {
              if (child.exitCode === null && !child.signalCode) child.kill('SIGKILL');
            } catch {
              // 忽略已退出异常。
            }
          }, 1000);
          hardKill.unref();
        }
      } catch {
        // 忽略已退出异常。
      }
    };

    const onAbort = (): void => {
      killChild();
      finish({ ok: false, reason: '导出校验已取消。' });
    };

    if (input.signal.aborted) {
      onAbort();
      return;
    }
    input.signal.addEventListener('abort', onAbort, { once: true });

    const timeout = setTimeout(() => {
      killChild();
      finish({ ok: false, reason: '成片流完整性校验超时。' });
    }, 30_000);
    timeout.unref();

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout = (stdout + chunk.toString('utf8')).slice(-16_384);
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString('utf8')).slice(-16_384);
    });

    child.once('error', (error) => {
      finish({ ok: false, reason: `成片校验进程启动失败：${error.message}` });
    });

    child.once('close', (code) => {
      if (input.signal.aborted) {
        finish({ ok: false, reason: '导出校验已取消。' });
        return;
      }
      if (code !== 0) {
        const missingAudio = input.expectAudio && /matches no streams|Stream map '0:a:0'/i.test(stderr);
        finish({
          ok: false,
          reason: missingAudio ? '成片校验失败：导出的 MP4 缺少有效音轨。' : '成片校验失败：导出的 MP4 无法正常解析。',
        });
        return;
      }

      const videoKb = parseStreamKb(stderr, 'video');
      if (videoKb !== null && videoKb <= 0) {
        finish({ ok: false, reason: '成片校验失败：视频流数据为空。' });
        return;
      }

      if (input.expectAudio) {
        const audioKb = parseStreamKb(stderr, 'audio');
        if (audioKb === null || audioKb <= 0) {
          finish({ ok: false, reason: '成片校验失败：MP4 未写入有效音频数据。' });
          return;
        }
      }

      const outTimeSec = parseProgressOutTimeSec(stdout);
      if (outTimeSec !== null && input.expectedDurationSec >= 0.5) {
        // 允许 AAC 帧对齐尾部填充与极短首帧差异（下限 0.75× 且至少保留 0.35s 容差）
        const minExpected = Math.max(
          0.15,
          input.expectedDurationSec - Math.max(0.35, input.expectedDurationSec * 0.15)
        );
        if (outTimeSec < minExpected) {
          finish({
            ok: false,
            reason: `成片校验失败：成片有效时长异常（实际 ${outTimeSec.toFixed(2)}s，预期约 ${input.expectedDurationSec.toFixed(2)}s）。`,
          });
          return;
        }
      }

      finish({ ok: true });
    });
  });
};
