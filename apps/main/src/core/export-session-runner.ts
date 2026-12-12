import { mkdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, normalize, relative } from 'node:path';
import type { Writable } from 'node:stream';
import { EXPORT_CREDIT_WINDOW, EXPORT_MAX_RENDERED_WAV_BYTES } from '@prismreel/shared';
import type {
  ExportAudioSourceMode,
  ExportMainMessage,
  ExportPixelFormat,
  ExportQualityPreset,
  ExportRendererMessage,
  ExportStartOptions,
  ExportStartResult,
  ExportVideoEncoderInfo,
} from '@prismreel/shared';

import {
  buildFfmpegExportArgs,
  getVideoEncoderInfo,
  isAllowedExportAudioExtension,
  sanitizeExportFileName,
} from './ffmpeg-args';
import type {
  ActiveExportSession,
  ExportSessionPort,
  ExportSessionRuntimeDeps,
  ExportSessionWindowAdapter,
  ExportSessionManager,
} from '@/types';

/**
 * 为单次导出任务生成与最终目标同目录的专用临时文件路径（确保同卷原子替换，取消/失败绝不误删用户原有 MP4）
 *
 * @param finalOutputPath 用户确认的最终输出 MP4 绝对路径
 * @param sessionId 本次导出会话唯一标识
 * @returns 同目录下的临时 MP4 绝对路径
 */
export const buildTempExportOutputPath = (finalOutputPath: string, sessionId: string): string => {
  return join(dirname(finalOutputPath), `.prismreel-export-${sessionId}.tmp.mp4`);
};

/**
 * 校验目标路径是否位于指定根目录之内（防止路径穿越写出受控目录外）
 */
const isPathInsideDirectory = (targetPath: string, rootDir: string): boolean => {
  const normTarget = normalize(targetPath);
  const normRoot = normalize(rootDir);
  const rel = relative(normRoot, normTarget);
  return Boolean(rel) && !rel.startsWith('..') && !isAbsolute(rel);
};

/**
 * 将已成功落盘的临时 MP4 原子替换为最终目标文件（Windows 遭遇短时文件锁时自动轻重试）
 *
 * 失败时仅清理临时文件，绝不删除或损坏原有目标路径上的既有文件。
 *
 * @param tempOutputPath 本次导出产出的临时 MP4 绝对路径
 * @param finalOutputPath 用户确认的最终目标 MP4 绝对路径
 * @returns 替换后最终文件的字节大小
 */
export const commitTempExportFile = async (tempOutputPath: string, finalOutputPath: string): Promise<number> => {
  const tempInfo = await stat(tempOutputPath);
  if (tempInfo.size <= 0) {
    throw new Error('FFmpeg 导出的临时 MP4 文件为空，已中止替换以保护原有文件。');
  }

  let lastError: unknown = null;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      await rename(tempOutputPath, finalOutputPath);
      const finalInfo = await stat(finalOutputPath);
      return finalInfo.size;
    } catch (error) {
      lastError = error;
      const code = (error as NodeJS.ErrnoException | null)?.code;
      if (code === 'EPERM' || code === 'EBUSY' || code === 'EACCES') {
        await new Promise((resolve) => setTimeout(resolve, 100 * (attempt + 1)));
        continue;
      }
      break;
    }
  }

  throw lastError instanceof Error ? lastError : new Error('将临时 MP4 替换到最终保存路径失败。');
};

/**
 * 渲染端只可选用处理当前音轨的滤镜，避免在主进程 FFmpeg 中引入额外的输入、输出或命令。
 */
const allowedAudioFilters = new Set([
  'acompressor',
  'aecho',
  'afade',
  'alimiter',
  'anull',
  'apulsator',
  'aresample',
  'asetrate',
  'atempo',
  'bass',
  'equalizer',
  'highpass',
  'lowpass',
  'pan',
  'treble',
  'volume',
]);

/**
 * 检查每项是否为白名单中的单个滤镜，拒绝图连接、文件参数和转义后的额外指令。
 */
const isAllowedAudioFilter = (raw: unknown): boolean => {
  if (typeof raw !== 'string') return false;
  const filter = raw.trim();
  if (!filter) return true;
  const name = /^([a-z_]+)(?:=[a-z\d_.:+%()|= -]+)?$/i.exec(filter)?.[1];
  return name !== undefined && allowedAudioFilters.has(name);
};

/**
 * 校验主进程 IPC 收到的导出启动参数基础结构，防止畸形载荷穿透至底层编码器
 */
export const validateExportStartOptions = (
  raw: unknown
): { ok: true; value: ExportStartOptions } | { ok: false; reason: string } => {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, reason: '导出参数无效。' };
  }
  const candidate = raw as Partial<ExportStartOptions>;
  if (
    typeof candidate.width !== 'number' ||
    !Number.isFinite(candidate.width) ||
    typeof candidate.height !== 'number' ||
    !Number.isFinite(candidate.height) ||
    typeof candidate.fps !== 'number' ||
    !Number.isFinite(candidate.fps)
  ) {
    return { ok: false, reason: '视频分辨率或帧率参数不合法。' };
  }
  if (
    typeof candidate.durationSec !== 'number' ||
    !Number.isFinite(candidate.durationSec) ||
    candidate.durationSec <= 0 ||
    !Number.isSafeInteger(Math.round(candidate.durationSec * candidate.fps))
  ) {
    return { ok: false, reason: '导出时长无效。' };
  }
  if (candidate.outputPath !== undefined && typeof candidate.outputPath !== 'string') {
    return { ok: false, reason: '导出目标路径格式不合法。' };
  }
  if (candidate.audio !== undefined && (typeof candidate.audio !== 'object' || candidate.audio === null)) {
    return { ok: false, reason: '导出音轨配置格式不合法。' };
  }
  if (candidate.audio && !['none', 'rendered-wav', 'source-file'].includes(candidate.audio.mode)) {
    return { ok: false, reason: '导出音轨模式无效。' };
  }
  const audioFilters = candidate.audio?.audioFilters;
  if (audioFilters !== undefined && (!Array.isArray(audioFilters) || !audioFilters.every(isAllowedAudioFilter))) {
    return { ok: false, reason: '导出音频滤镜不受支持。' };
  }
  return { ok: true, value: candidate as ExportStartOptions };
};

/**
 * 清理单次导出任务创建的临时音频与临时视频文件（绝不触碰用户原有的最终目标路径）
 */
const cleanupTaskTempFiles = async (tempAudioPath: string | null, tempOutputPath: string | null): Promise<void> => {
  for (const path of [tempAudioPath, tempOutputPath]) {
    if (!path) continue;
    for (let attempt = 0; ; attempt++) {
      try {
        await rm(path, { force: true });
        break;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        if (attempt === 5 || !['EBUSY', 'EPERM', 'EACCES'].includes(code ?? '')) throw error;
        await new Promise((resolve) => setTimeout(resolve, 120 * (attempt + 1)));
      }
    }
  }
};

/**
 * 将单帧原始视频缓冲区写入 FFmpeg stdin，并在内核管道满时等待 drain 事件背压
 */
const writeChunkWithBackpressure = (stdin: Writable, chunk: Buffer): Promise<void> => {
  if (stdin.destroyed || stdin.writableEnded) {
    return Promise.reject(new Error('FFmpeg 帧输入管道已关闭。'));
  }

  const accepted = stdin.write(chunk);
  if (accepted) {
    return Promise.resolve();
  }

  return new Promise<void>((resolve, reject) => {
    const cleanup = (): void => {
      stdin.off('drain', onDrain);
      stdin.off('error', onError);
      stdin.off('close', onClose);
    };
    const onDrain = (): void => {
      cleanup();
      resolve();
    };
    const onError = (error: Error): void => {
      cleanup();
      reject(error);
    };
    const onClose = (): void => {
      cleanup();
      reject(new Error('FFmpeg 输入管道在写入完成前关闭。'));
    };

    stdin.once('drain', onDrain);
    stdin.once('error', onError);
    stdin.once('close', onClose);
  });
};

/**
 * 安全向渲染端导出端口发送一条控制/背压消息
 */
const safePostPortMessage = (port: ExportSessionPort | null, message: ExportMainMessage): void => {
  if (!port) {
    return;
  }
  try {
    port.postMessage(message);
  } catch {
    // 窗口或端口已关闭时忽略发送异常。
  }
};

/**
 * 创建单任务并发安全的本地 FFmpeg MP4 导出会话管理器（纯 Node 实现，支持隔离单元测试）
 *
 * 核心安全与一致性保障：
 * 1. 在第一个 `await` 之前立即登记 `preparing` 会话锁，彻底拦截并发重叠导出；
 * 2. 所有导出写入同目录任务临时文件，仅在编码退出码为 0 后原子替换目标文件，取消或失败绝不误删原有 MP4；
 * 3. 对超限预渲染 WAV 严格拒绝返回明确错误，绝不静默降级为无音轨 `-an`；
 * 4. 所有终态（完成、报错、取消、退出）统一显式注销窗口 `destroyed` 监听并释放会话锁，零闭包残留；
 * 5. 自定义输出路径须通过主进程保存对话框白名单校验或位于默认导出目录内，拦截越权落盘。
 */
export const createExportSessionManager = (deps: ExportSessionRuntimeDeps): ExportSessionManager => {
  const maxRenderedWavBytes = deps.maxRenderedWavBytes ?? EXPORT_MAX_RENDERED_WAV_BYTES;
  const creditWindow = deps.creditWindow ?? EXPORT_CREDIT_WINDOW;
  const reportCleanupFailure = (error: unknown): void => {
    console.error('导出临时文件清理失败。', error);
  };

  let activeSession: ActiveExportSession | null = null;
  let lastExportedFilePath: string | null = null;
  const recentExportedPaths: string[] = [];
  const MAX_RECENT_EXPORTED_PATHS = 24;
  let sessionCounter = 0;
  const approvedSavePaths = new Set<string>();

  const recordExportedFilePath = (filePath: string): void => {
    const normalized = normalize(filePath);
    lastExportedFilePath = filePath;
    const existing = recentExportedPaths.indexOf(normalized);
    if (existing !== -1) recentExportedPaths.splice(existing, 1);
    recentExportedPaths.push(normalized);
    if (recentExportedPaths.length > MAX_RECENT_EXPORTED_PATHS) {
      recentExportedPaths.shift();
    }
  };

  /**
   * 登记经主进程原生保存对话框确认的输出路径白名单（最多保留最近 32 条防无界增长）
   */
  const registerApprovedSavePath = (filePath: string): void => {
    const normalized = normalize(filePath.trim());
    if (!normalized || !isAbsolute(normalized)) {
      return;
    }
    approvedSavePaths.add(normalized);
    if (approvedSavePaths.size > 32) {
      const oldest = approvedSavePaths.values().next().value;
      if (oldest) {
        approvedSavePaths.delete(oldest);
      }
    }
  };

  /**
   * 释放窗口销毁监听与全局活动会话引用（确保所有终态幂等清理，零监听累积）
   */
  const detachSessionResources = (session: ActiveExportSession): void => {
    if (!session.listenerDetached) {
      session.listenerDetached = true;
      try {
        session.win.offDestroyed(session.onWindowDestroyed);
      } catch {
        // 窗口已销毁时忽略解绑异常。
      }
    }
    if (activeSession === session) {
      activeSession = null;
    }
  };

  /**
   * 查询最近一次成功落盘的 MP4 路径（供单测与兼容调用使用）
   */
  const getLastExportedFilePath = (): string | null => lastExportedFilePath;

  /**
   * 检查目标路径是否在近期成功导出的成片白名单内（支持队列中多条已完成成片分别定位）
   */
  const isRecentExportedFilePath = (targetPath: string): boolean => {
    if (!targetPath) return false;
    return recentExportedPaths.includes(normalize(targetPath));
  };

  /**
   * 取消当前正在准备或编码中的导出会话，仅清理本次任务的临时文件
   */
  const cancelActiveExport = async (): Promise<void> => {
    const current = activeSession;
    if (!current) {
      return;
    }
    await current.cancel();
  };

  /**
   * 应用退出前等待编码子进程关闭并回收本次任务临时文件
   */
  const disposeActiveExport = cancelActiveExport;

  /**
   * 启动一次本地 FFmpeg 二进制流背压 MP4 导出会话
   *
   * 副作用：在默认导出目录或用户已确认的保存目录中创建任务临时 MP4 文件（以及可选临时 WAV 文件），
   * 编码成功后原子替换最终目标 MP4 并通过 `postExportPort` 下发直连 `MessagePort`。
   * 失败或取消时仅删除本次任务临时文件并返回失败原因或向端口发送 `error` 消息，不破坏原有文件。
   */
  const startExportSession = async (
    win: ExportSessionWindowAdapter,
    rawOptions: unknown
  ): Promise<ExportStartResult> => {
    if (activeSession) {
      return {
        ok: false,
        reason: '当前已有视频正在导出，请等待完成或先取消后再开始新任务。',
      };
    }

    const validated = validateExportStartOptions(rawOptions);
    if (!validated.ok) {
      return validated;
    }
    const options = validated.value;

    const ffmpegPath = deps.resolveFfmpegPath();
    if (!ffmpegPath) {
      return {
        ok: false,
        reason: '未找到内置 FFmpeg 编码组件，请重新安装依赖或检查运行环境。',
      };
    }

    // 在第一个 await 之前同步占用会话锁，彻底消除并发启动双 FFmpeg 的竞态窗口。
    sessionCounter += 1;
    const sessionId = `${Date.now()}-${sessionCounter}-${Math.random().toString(36).slice(2, 7)}`;

    let childClosed: Promise<void> | undefined;
    let audioWrite: Promise<void> | undefined;
    let retiring: Promise<void> | undefined;
    const session: ActiveExportSession = {
      id: sessionId,
      startedAt: Date.now(),
      win,
      onWindowDestroyed: () => {
        if (activeSession === session) {
          void session.cancel().catch(reportCleanupFailure);
        }
      },
      phase: 'preparing',
      finalOutputPath: null,
      tempOutputPath: null,
      tempAudioPath: null,
      child: null,
      port: null,
      expectedFrameBytes: 0,
      receivedFrames: 0,
      queue: [],
      encodedFrames: 0,
      draining: false,
      finishRequested: false,
      canceled: false,
      stderrTail: '',
      listenerDetached: false,
      cancel: () => {
        if (retiring) return retiring;
        session.phase = 'settled';
        session.canceled = true;
        session.queue.length = 0;
        retiring = (async () => {
          const proc = session.child;
          if (proc && childClosed) {
            const killTimer = setTimeout(() => proc.kill('SIGKILL'), 1500);
            killTimer.unref();
            try {
              proc.stdin?.destroy();
              if (proc.exitCode === null && !proc.signalCode) proc.kill('SIGTERM');
              await childClosed;
            } finally {
              clearTimeout(killTimer);
            }
          }
          await audioWrite?.catch(() => undefined);
          await cleanupTaskTempFiles(session.tempAudioPath, session.tempOutputPath);
        })().finally(() => {
          try {
            session.port?.close();
          } finally {
            detachSessionResources(session);
          }
        });
        return retiring;
      },
    };

    activeSession = session;
    win.onDestroyed(session.onWindowDestroyed);

    const isPreparingAborted = (): boolean => session.canceled || session.phase === 'settled' || win.isDestroyed();

    const abortPreparing = async (reason: string): Promise<ExportStartResult> => {
      await session.cancel();
      return { ok: false, reason };
    };

    try {
      const rawWidth = Math.round(options.width);
      const rawHeight = Math.round(options.height);
      const width = Math.min(3840, Math.max(320, Math.floor(rawWidth / 2) * 2));
      const height = Math.min(3840, Math.max(320, Math.floor(rawHeight / 2) * 2));
      const fps = Math.min(60, Math.max(15, Math.round(options.fps)));
      const quality: ExportQualityPreset =
        options.quality === 'standard' || options.quality === 'master' ? options.quality : 'high';
      const pixelFormat: ExportPixelFormat = options.pixelFormat === 'yuv420p' ? 'yuv420p' : 'rgba';
      const preferHw = options.preferHardwareEncoder !== false;
      const capabilities = preferHw ? await deps.getCapabilities() : null;

      if (isPreparingAborted()) {
        return await abortPreparing('导出任务已在准备阶段取消。');
      }

      const activeEncoder: ExportVideoEncoderInfo =
        preferHw && capabilities?.preferredEncoder.isHardware
          ? capabilities.preferredEncoder
          : getVideoEncoderInfo('libx264');

      const defaultDir = deps.getDefaultExportDir();
      let finalOutputPath: string;
      if (options.outputPath?.trim()) {
        const normalizedOut = normalize(options.outputPath.trim());
        if (!isAbsolute(normalizedOut)) {
          return await abortPreparing('导出输出路径必须为绝对路径。');
        }
        const withExt = normalizedOut.toLowerCase().endsWith('.mp4') ? normalizedOut : `${normalizedOut}.mp4`;
        const isApproved = approvedSavePaths.has(withExt) || isPathInsideDirectory(withExt, defaultDir);
        if (!isApproved) {
          return await abortPreparing('自定义保存路径未经系统保存对话框确认，请重新选择保存位置。');
        }
        finalOutputPath = withExt;
      } else {
        const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 23) + '-' + sessionId.slice(-5);
        const baseName = sanitizeExportFileName(options.suggestedFileName).replace(/\.mp4$/i, '');
        finalOutputPath = join(defaultDir, `${baseName}-${stamp}.mp4`);
      }

      session.finalOutputPath = finalOutputPath;
      session.tempOutputPath = buildTempExportOutputPath(finalOutputPath, sessionId);
      await mkdir(dirname(finalOutputPath), { recursive: true });

      if (isPreparingAborted()) {
        return await abortPreparing('导出任务已在准备阶段取消。');
      }

      // 校验音轨模式：对超限或无效预渲染 WAV 显式拒绝，绝不静默降级为 `-an` 静音视频。
      let audioMode: ExportAudioSourceMode = 'none';
      let audioInputPath: string | undefined;

      if (options.audio?.mode === 'rendered-wav') {
        const wavView = options.audio.wavBytes;
        if (!wavView || !(wavView instanceof Uint8Array) || wavView.byteLength <= 44) {
          return await abortPreparing('预渲染音频数据为空或格式无效，无法完成音画混流导出。');
        }
        if (wavView.byteLength > maxRenderedWavBytes) {
          const limitMb = Math.round(maxRenderedWavBytes / (1024 * 1024));
          return await abortPreparing(
            `预渲染音频体积超出 ${limitMb} MB 上限，无法按离线 WAV 模式导出。请缩短裁剪区间或使用本地原音频直读混流。`
          );
        }

        const tempAudioPath = join(tmpdir(), `prismreel-export-audio-${sessionId}.wav`);
        session.tempAudioPath = tempAudioPath;
        const wavBuf = Buffer.from(wavView.buffer, wavView.byteOffset, wavView.byteLength);
        audioWrite = writeFile(tempAudioPath, wavBuf);
        await audioWrite;

        if (isPreparingAborted()) {
          return await abortPreparing('导出任务已在音频准备阶段取消。');
        }

        audioMode = 'rendered-wav';
        audioInputPath = tempAudioPath;
      } else if (options.audio?.mode === 'source-file') {
        const rawSource = options.audio.sourceAsset
          ? await deps.resolveSourceAsset?.(options.audio.sourceAsset)
          : options.audio.sourcePath?.trim();
        if (!rawSource) {
          return await abortPreparing('缺少原始本地音频文件路径，请重新导入音频后再导出。');
        }
        const normalizedAudio = normalize(rawSource);
        if (!isAbsolute(normalizedAudio) || !isAllowedExportAudioExtension(normalizedAudio)) {
          return await abortPreparing('音频源路径不合法或不在支持的音频格式白名单中。');
        }
        const root = deps.getSourceAssetsRoot?.();
        if (!root || !isPathInsideDirectory(normalizedAudio, root)) {
          return await abortPreparing('请选择已导入到受控资产目录的音轨。');
        }
        const [source, allowedRoot] = await Promise.all([realpath(normalizedAudio), realpath(root)]);
        if (
          !isPathInsideDirectory(source, allowedRoot) ||
          !isAllowedExportAudioExtension(source) ||
          !(await stat(source)).isFile()
        ) {
          return await abortPreparing('原音轨未通过受控资产校验。');
        }
        if (isPreparingAborted()) return await abortPreparing('导出任务已取消。');
        audioMode = 'source-file';
        audioInputPath = source;
      }

      const ffmpegArgs = buildFfmpegExportArgs({
        width,
        height,
        fps,
        quality,
        pixelFormat,
        videoEncoder: activeEncoder.encoder,
        outputPath: session.tempOutputPath,
        audioMode,
        audioInputPath,
        trimStartSec: options.audio?.trimStartSec,
        clipDurationSec: options.audio?.clipDurationSec,
        fadeInSec: options.audio?.fadeInSec,
        fadeOutSec: options.audio?.fadeOutSec,
        audioFilters: options.audio?.audioFilters,
      });

      const expectedFrames = Math.max(1, Math.round(options.durationSec * fps));
      const child = deps.spawnFfmpeg(ffmpegPath, ffmpegArgs);
      session.child = child;
      childClosed = new Promise<void>((resolve) => child.once('close', () => resolve()));
      child.on('error', (error) => failSession('启动 FFmpeg 子进程失败：' + error.message));
      if (!child.stdin) {
        try {
          child.kill('SIGKILL');
        } catch {
          // 忽略退出异常。
        }
        return await abortPreparing('无法打开 FFmpeg 标准输入管道。');
      }

      const { mainPort, rendererPort } = deps.createChannel();
      session.port = mainPort;
      session.expectedFrameBytes = pixelFormat === 'yuv420p' ? (width * height * 3) / 2 : width * height * 4;
      session.phase = 'running';

      function failSession(message: string): void {
        if (session.phase === 'settled') return;
        safePostPortMessage(session.port, { type: 'error', message });
        void session.cancel().catch(reportCleanupFailure);
      }

      const drainFrameQueue = async (): Promise<void> => {
        if (session.draining || session.phase !== 'running') {
          return;
        }
        session.draining = true;

        try {
          while (session.phase === 'running' && session.queue.length > 0) {
            const next = session.queue.shift()!;
            await writeChunkWithBackpressure(child.stdin!, next.chunk);
            if (session.phase !== 'running') {
              return;
            }
            session.encodedFrames += 1;
            safePostPortMessage(session.port, {
              type: 'ack',
              seq: next.seq,
              encodedFrames: session.encodedFrames,
            });
          }

          if (session.phase === 'running' && session.finishRequested && session.queue.length === 0) {
            safePostPortMessage(session.port, { type: 'finalizing' });
            if (!child.stdin!.writableEnded) {
              child.stdin!.end();
            }
          }
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === 'EPIPE')
            await Promise.race([childClosed, new Promise((resolve) => setTimeout(resolve, 300))]);
          const detail = session.stderrTail.trim() || (error instanceof Error ? error.message : '写入视频帧管道失败。');
          failSession(`FFmpeg 帧编码异常：${detail}`);
        } finally {
          session.draining = false;
        }
      };

      child.stderr?.on('data', (chunk: Buffer) => {
        session.stderrTail = (session.stderrTail + chunk.toString('utf8')).slice(-4_096);
      });

      child.stdin.on('error', (error: NodeJS.ErrnoException) => {
        if (session.phase === 'settled' || session.canceled) {
          return;
        }
        if (error.code === 'EPIPE') {
          setTimeout(() => {
            if (session.phase !== 'settled' && !session.canceled)
              failSession('FFmpeg 管道关闭，' + (session.stderrTail.trim() || error.message));
          }, 300).unref();
          return;
        }
        failSession(`FFmpeg 管道写入错误：${error.message}`);
      });

      child.on('close', (code) => {
        if (session.phase === 'settled') {
          return;
        }
        if (code !== 0) {
          failSession('FFmpeg 导出失败：' + (session.stderrTail.trim() || String(code)));
          return;
        }
        if (!session.finishRequested || session.encodedFrames !== expectedFrames) {
          failSession('FFmpeg 提前退出，实际帧数与导出时长不符。');
          return;
        }
        session.phase = 'settled';
        retiring = (async () => {
          try {
            await cleanupTaskTempFiles(session.tempAudioPath, null);
            const fileSizeBytes = await commitTempExportFile(session.tempOutputPath!, finalOutputPath);
            recordExportedFilePath(finalOutputPath);
            safePostPortMessage(session.port, {
              type: 'done',
              outputPath: finalOutputPath,
              durationMs: Math.max(1, Date.now() - session.startedAt),
              fileSizeBytes,
            });
          } catch (error) {
            const detail = error instanceof Error ? error.message : '替换最终 MP4 文件失败。';
            safePostPortMessage(session.port, {
              type: 'error',
              message: `导出收尾失败：${detail}`,
            });
            await cleanupTaskTempFiles(session.tempAudioPath, session.tempOutputPath);
          } finally {
            try {
              session.port?.close();
            } finally {
              detachSessionResources(session);
            }
          }
        })();
        void retiring.catch(reportCleanupFailure);
      });

      mainPort.on('message', (event) => {
        if (session.phase !== 'running') {
          return;
        }
        const msg = event.data as ExportRendererMessage | undefined;
        if (!msg || typeof msg !== 'object') {
          failSession('导出通道收到无效空消息，请检查二进制帧传输格式。');
          return;
        }

        if (msg.type === 'cancel') {
          void session.cancel().catch(reportCleanupFailure);
          return;
        }

        if (session.finishRequested) {
          failSession('结束后仍收到导出帧或重复结束消息。');
          return;
        }
        if (msg.type === 'finish') {
          if (session.receivedFrames !== expectedFrames) {
            failSession('导出提前结束，收到的帧数与导出时长不符。');
            return;
          }
          session.finishRequested = true;
          void drainFrameQueue();
          return;
        }

        if (msg.type === 'frame') {
          if (msg.seq !== session.receivedFrames || msg.seq >= expectedFrames) {
            failSession('视频帧序号或帧数与导出任务不符。');
            return;
          }
          if (session.receivedFrames - session.encodedFrames >= creditWindow) {
            failSession('超出导出通道的在途帧信用窗口。');
            return;
          }
          const raw = msg.buffer;
          let chunk: Buffer;
          if (raw instanceof ArrayBuffer) {
            chunk = Buffer.from(raw);
          } else if (ArrayBuffer.isView(raw)) {
            const view = raw as ArrayBufferView;
            chunk = Buffer.from(view.buffer, view.byteOffset, view.byteLength);
          } else {
            failSession('收到无效的视频帧缓冲区载荷。');
            return;
          }

          if (chunk.byteLength !== session.expectedFrameBytes) {
            failSession(
              `视频帧像素字节数不匹配：期望 ${session.expectedFrameBytes} 字节，实际 ${chunk.byteLength} 字节。`
            );
            return;
          }

          session.receivedFrames++;
          session.queue.push({ seq: msg.seq, chunk });
          void drainFrameQueue();
        } else {
          failSession('无法识别的导出消息。');
        }
      });
      mainPort.on('close', () => {
        if (session.phase === 'running') void session.cancel().catch(reportCleanupFailure);
      });

      mainPort.start();
      win.postExportPort(rendererPort);
      safePostPortMessage(mainPort, {
        type: 'ready',
        initialCredits: creditWindow,
      });

      return {
        ok: true,
        outputPath: finalOutputPath,
        encoder: activeEncoder,
      };
    } catch (error) {
      const detail = error instanceof Error ? error.message : '初始化 FFmpeg 导出任务失败。';
      return await abortPreparing(detail);
    }
  };

  /**
   * 判断当前是否存在正在准备或编码中的视频导出会话（供应用更新流程做防打断拦截）
   */
  const hasActiveExport = (): boolean => activeSession !== null;

  return {
    registerApprovedSavePath,
    getLastExportedFilePath,
    isRecentExportedFilePath,
    hasActiveExport,
    startExportSession,
    cancelActiveExport,
    disposeActiveExport,
  };
};
