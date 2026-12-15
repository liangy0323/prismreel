import { mkdir, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, normalize, relative } from 'node:path';
import type { Writable } from 'node:stream';
import {
  EXPORT_COMPRESSED_CREDIT_WINDOW,
  EXPORT_CREDIT_WINDOW,
  EXPORT_MAX_COMPRESSED_CHUNK_BYTES,
  EXPORT_MAX_COMPRESSED_INFLIGHT_BYTES,
  EXPORT_MAX_RENDERED_WAV_BYTES,
} from '@prismreel/shared';
import type {
  ExportAudioSourceMode,
  ExportMainMessage,
  ExportPixelFormat,
  ExportQualityPreset,
  ExportRendererMessage,
  ExportStartOptions,
  ExportStartResult,
  ExportVideoEncoderInfo,
  ExportVideoStreamMode,
} from '@prismreel/shared';

import type {
  ActiveExportSession,
  ExportSessionManager,
  ExportSessionPort,
  ExportSessionRuntimeDeps,
  ExportSessionWindowAdapter,
  IncrementalMp4VideoWriter,
} from '@/types';
import {
  buildFfmpegCompressedMuxArgs,
  buildFfmpegExportArgs,
  getVideoEncoderInfo,
  isAllowedExportAudioExtension,
  sanitizeExportFileName,
} from './ffmpeg-args';
import { createMp4VideoWriter } from './mp4-video-writer';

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
 * 校验预渲染 WAV 字节流头部是否为标准 PCM RIFF/WAVE（支持 16-bit 与 24-bit 立体声）。
 */
const isValidRenderedWavBytes = (bytes: Uint8Array): boolean => {
  if (bytes.byteLength <= 44) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const riff = String.fromCharCode(bytes[0]!, bytes[1]!, bytes[2]!, bytes[3]!);
  const wave = String.fromCharCode(bytes[8]!, bytes[9]!, bytes[10]!, bytes[11]!);
  const fmt = String.fromCharCode(bytes[12]!, bytes[13]!, bytes[14]!, bytes[15]!);
  const data = String.fromCharCode(bytes[36]!, bytes[37]!, bytes[38]!, bytes[39]!);
  if (riff !== 'RIFF' || wave !== 'WAVE' || fmt !== 'fmt ' || data !== 'data') return false;
  const audioFormat = view.getUint16(20, true);
  const channels = view.getUint16(22, true);
  const sampleRate = view.getUint32(24, true);
  const bitsPerSample = view.getUint16(34, true);
  const dataSize = view.getUint32(40, true);
  return (
    audioFormat === 1 &&
    (channels === 1 || channels === 2) &&
    sampleRate >= 8_000 &&
    sampleRate <= 192_000 &&
    (bitsPerSample === 16 || bitsPerSample === 24) &&
    dataSize > 0 &&
    44 + dataSize <= bytes.byteLength
  );
};

/**
 * 在同目录为本次导出任务生成唯一临时 MP4 路径（编码并校验成功后原子替换目标文件，失败或取消绝不误删既有成片）
 */
export const buildTempExportOutputPath = (finalOutputPath: string, sessionId: string): string => {
  const dir = dirname(finalOutputPath);
  const name = basename(finalOutputPath, '.mp4');
  return join(dir, `.${name}.${sessionId}.tmp.mp4`);
};

/**
 * 在同目录为 WebCodecs 压缩流生成临时纯视频 MP4 路径
 */
const buildTempExportVideoPath = (finalOutputPath: string, sessionId: string): string => {
  const dir = dirname(finalOutputPath);
  const name = basename(finalOutputPath, '.mp4');
  return join(dir, `.${name}.${sessionId}.video.tmp.mp4`);
};

/**
 * 将已成功写入并验收通过的临时 MP4 原子提交至最终目标路径（Windows 遭遇短时文件锁时自动轻重试，失败绝不破坏原文件）
 */
export const commitTempExportFile = async (tempOutputPath: string, finalOutputPath: string): Promise<number> => {
  const tempInfo = await stat(tempOutputPath);
  if (tempInfo.size <= 0) {
    throw new Error('FFmpeg 输出文件为空。');
  }

  let lastError: unknown = null;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      await rename(tempOutputPath, finalOutputPath);
      const finalInfo = await stat(finalOutputPath);
      return finalInfo.size;
    } catch (error) {
      lastError = error;
      const code = (error as NodeJS.ErrnoException).code;
      if (!['EBUSY', 'EPERM', 'EACCES'].includes(code ?? '') || attempt === 5) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 120 * (attempt + 1)));
    }
  }
  throw lastError instanceof Error ? lastError : new Error('替换最终 MP4 文件失败。');
};

/**
 * 校验并规范化来自渲染进程的导出启动载荷（主进程永不信任渲染进程输入）
 */
const validateExportStartOptions = (
  raw: unknown
): { ok: true; value: ExportStartOptions } | { ok: false; reason: string } => {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, reason: '导出参数无效。' };
  }
  const candidate = raw as Partial<ExportStartOptions>;
  if (
    typeof candidate.width !== 'number' ||
    !Number.isFinite(candidate.width) ||
    candidate.width < 320 ||
    candidate.width > 3840
  ) {
    return { ok: false, reason: '导出视频宽度超出允许范围（320~3840）。' };
  }
  if (
    typeof candidate.height !== 'number' ||
    !Number.isFinite(candidate.height) ||
    candidate.height < 320 ||
    candidate.height > 3840
  ) {
    return { ok: false, reason: '导出视频高度超出允许范围（320~3840）。' };
  }
  if (
    typeof candidate.fps !== 'number' ||
    !Number.isFinite(candidate.fps) ||
    candidate.fps < 15 ||
    candidate.fps > 60
  ) {
    return { ok: false, reason: '导出视频帧率超出允许范围（15~60）。' };
  }
  if (
    typeof candidate.durationSec !== 'number' ||
    !Number.isFinite(candidate.durationSec) ||
    candidate.durationSec <= 0 ||
    candidate.durationSec > 3600
  ) {
    return { ok: false, reason: '导出视频时长不合法。' };
  }
  if (candidate.quality !== undefined && !['standard', 'high', 'master'].includes(candidate.quality)) {
    return { ok: false, reason: '导出画质档位不合法。' };
  }
  if (candidate.pixelFormat !== undefined && !['rgba', 'yuv420p'].includes(candidate.pixelFormat)) {
    return { ok: false, reason: '导出像素格式不合法。' };
  }
  if (candidate.videoStreamMode !== undefined && !['raw', 'webcodecs-h264'].includes(candidate.videoStreamMode)) {
    return { ok: false, reason: '导出视频流传输模式不合法。' };
  }
  if (candidate.outputPath !== undefined && typeof candidate.outputPath !== 'string') {
    return { ok: false, reason: '导出输出路径格式不合法。' };
  }
  if (candidate.suggestedFileName !== undefined && typeof candidate.suggestedFileName !== 'string') {
    return { ok: false, reason: '导出建议文件名格式不合法。' };
  }
  if (candidate.audio !== undefined && (typeof candidate.audio !== 'object' || candidate.audio === null)) {
    return { ok: false, reason: '导出音轨配置格式不合法。' };
  }
  if (candidate.audio && !['none', 'rendered-wav', 'source-file'].includes(candidate.audio.mode)) {
    return { ok: false, reason: '导出音轨模式无效。' };
  }
  if (
    candidate.audio &&
    'audioFilters' in candidate.audio &&
    (candidate.audio as Record<string, unknown>).audioFilters !== undefined
  ) {
    return { ok: false, reason: '导出音频滤镜不受支持，请改用统一离线音频管线。' };
  }
  return { ok: true, value: candidate as ExportStartOptions };
};

/**
 * 清理单次导出任务创建的临时音频、临时纯视频与临时成片文件（绝不触碰用户原有的最终目标路径）
 */
const cleanupTaskTempFiles = async (...paths: Array<string | null | undefined>): Promise<void> => {
  for (const path of paths) {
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
 * 从来自 MessagePort 的二进制载荷安全提取 Node Buffer
 */
const toNodeBuffer = (raw: unknown): Buffer | null => {
  if (raw instanceof ArrayBuffer) {
    return Buffer.from(raw);
  }
  if (ArrayBuffer.isView(raw)) {
    const view = raw as ArrayBufferView;
    return Buffer.from(view.buffer, view.byteOffset, view.byteLength);
  }
  return null;
};

/**
 * 创建单任务并发安全的本地 MP4 导出会话管理器（纯 Node 实现，支持隔离单元测试）
 *
 * 支持两条编码路径与统一安全防线：
 * 1. **原始帧路径 (`raw`)**：6 帧信用窗口校验定长 YUV420p/RGBA 帧送入 FFmpeg 编码；
 * 2. **WebCodecs 压缩帧路径 (`webcodecs-h264`)**：独立接收 `avcC` 配置与变长压缩帧，增量落盘临时纯视频 MP4 后由 FFmpeg `-c:v copy` 混流音频；
 * 3. **可取消收尾与唯一提交点**：混流与双流校验全程保持 `finalizing` 可取消态，取消时立即杀子进程、删临时文件、保留旧 MP4；仅在最终取消复检通过后进入 `committing` 原子替换并返回唯一终态。
 */
export const createExportSessionManager = (deps: ExportSessionRuntimeDeps): ExportSessionManager => {
  const maxRenderedWavBytes = deps.maxRenderedWavBytes ?? EXPORT_MAX_RENDERED_WAV_BYTES;
  const rawCreditWindow = deps.creditWindow ?? EXPORT_CREDIT_WINDOW;
  const compressedCreditWindow = deps.compressedCreditWindow ?? EXPORT_COMPRESSED_CREDIT_WINDOW;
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

  const getLastExportedFilePath = (): string | null => lastExportedFilePath;

  const isRecentExportedFilePath = (targetPath: string): boolean => {
    if (!targetPath) return false;
    return recentExportedPaths.includes(normalize(targetPath));
  };

  const cancelActiveExport = async (): Promise<void> => {
    const current = activeSession;
    if (!current) {
      return;
    }
    await current.cancel();
  };

  const disposeActiveExport = cancelActiveExport;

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

    const streamMode: ExportVideoStreamMode = options.videoStreamMode ?? 'raw';

    // 在第一个 await 之前同步占用会话锁，彻底消除并发启动双导出的竞态窗口。
    sessionCounter += 1;
    const sessionId = `${Date.now()}-${sessionCounter}-${Math.random().toString(36).slice(2, 7)}`;

    let childClosed: Promise<void> | undefined;
    let audioWrite: Promise<void> | undefined;
    let mp4Writer: IncrementalMp4VideoWriter | null = null;
    let mp4WriterInit: Promise<IncrementalMp4VideoWriter> | null = null;
    let finalizeWork: Promise<void> | undefined;
    let retiring: Promise<void> | undefined;
    const finalizeAbort = new AbortController();

    const terminateChild = async (): Promise<void> => {
      const proc = session.child;
      const closedPromise = childClosed;
      if (!proc || !closedPromise) return;
      const killTimer = setTimeout(() => {
        try {
          proc.kill('SIGKILL');
        } catch {
          // 忽略已退出异常。
        }
      }, 1500);
      killTimer.unref();
      try {
        proc.stdin?.destroy();
        if (proc.exitCode === null && !proc.signalCode) proc.kill('SIGTERM');
        await closedPromise;
      } finally {
        clearTimeout(killTimer);
      }
    };

    const session: ActiveExportSession = {
      id: sessionId,
      startedAt: Date.now(),
      win,
      onWindowDestroyed: () => {
        if (activeSession === session) {
          void session.cancel().catch(reportCleanupFailure);
        }
      },
      streamMode,
      phase: 'preparing',
      finalOutputPath: null,
      tempOutputPath: null,
      tempVideoPath: null,
      tempAudioPath: null,
      child: null,
      port: null,
      expectedFrameBytes: 0,
      receivedFrames: 0,
      queue: [],
      inFlightBytes: 0,
      encodedFrames: 0,
      draining: false,
      finishRequested: false,
      canceled: false,
      stderrTail: '',
      listenerDetached: false,
      cancel: () => {
        // 一旦进入不可逆原子提交（rename）或已结束态，仅等待当前收尾完成，保证终态唯一。
        if (session.phase === 'committing' || session.phase === 'settled') {
          return retiring ?? Promise.resolve();
        }
        if (retiring) return retiring;
        session.phase = 'settled';
        session.canceled = true;
        session.queue.length = 0;
        session.inFlightBytes = 0;
        finalizeAbort.abort();
        retiring = (async () => {
          await terminateChild();
          await finalizeWork?.catch(() => undefined);
          await mp4WriterInit?.then((w) => w.abort()).catch(() => undefined);
          await mp4Writer?.abort().catch(() => undefined);
          await audioWrite?.catch(() => undefined);
          await cleanupTaskTempFiles(session.tempAudioPath, session.tempVideoPath, session.tempOutputPath);
        })().finally(() => {
          safePostPortMessage(session.port, { type: 'canceled' });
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

      let activeEncoder: ExportVideoEncoderInfo;
      if (streamMode === 'webcodecs-h264') {
        activeEncoder = getVideoEncoderInfo('webcodecs_h264');
      } else {
        const capabilities = preferHw ? await deps.getCapabilities() : null;
        if (isPreparingAborted()) {
          return await abortPreparing('导出任务已在准备阶段取消。');
        }
        activeEncoder =
          preferHw && capabilities?.preferredEncoder.isHardware
            ? capabilities.preferredEncoder
            : getVideoEncoderInfo('libx264');
      }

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
      if (streamMode === 'webcodecs-h264') {
        session.tempVideoPath = buildTempExportVideoPath(finalOutputPath, sessionId);
      }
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
        if (!isValidRenderedWavBytes(wavView)) {
          return await abortPreparing('预渲染音频 WAV 头部或 PCM 格式无效，无法完成音画混流导出。');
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

      const expectedFrames = Math.max(1, Math.round(options.durationSec * fps));
      const expectAudio = audioMode !== 'none' && Boolean(audioInputPath);
      const { mainPort, rendererPort } = deps.createChannel();
      session.port = mainPort;

      function failSession(message: string): void {
        if (session.phase === 'committing' || session.phase === 'settled') return;
        safePostPortMessage(session.port, { type: 'error', message });
        void session.cancel().catch(reportCleanupFailure);
      }

      /**
       * 统一的收尾验收与原子提交管线（同时服务 raw 与 webcodecs-h264 路径）：
       * 1. 验收期间保持 `finalizing` 可取消态，绝不提前标记 settled；
       * 2. 双流校验通过且复检未取消后，再进入 `committing` 不可逆原子替换并发送唯一终态 `done`。
       */
      const verifyAndCommitTempOutput = async (): Promise<void> => {
        if (session.canceled || session.phase !== 'finalizing' || win.isDestroyed()) {
          return;
        }
        if (deps.verifyExportedFile) {
          const verified = await deps.verifyExportedFile({
            ffmpegPath,
            filePath: session.tempOutputPath!,
            expectedFrames,
            expectAudio,
            expectedDurationSec: options.durationSec,
            signal: finalizeAbort.signal,
          });
          if (session.canceled || session.phase !== 'finalizing' || win.isDestroyed()) {
            return;
          }
          if (!verified.ok) {
            failSession(verified.reason || '成片完整性校验未通过。');
            return;
          }
        }

        // 进入不可逆原子提交点前的最后一次取消检查。
        if (session.canceled || session.phase !== 'finalizing' || win.isDestroyed()) {
          return;
        }
        session.phase = 'committing';
        safePostPortMessage(session.port, { type: 'committing' });
        retiring = (async () => {
          try {
            await cleanupTaskTempFiles(session.tempAudioPath, session.tempVideoPath);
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
            await cleanupTaskTempFiles(session.tempAudioPath, session.tempVideoPath, session.tempOutputPath);
          } finally {
            session.phase = 'settled';
            try {
              session.port?.close();
            } finally {
              detachSessionResources(session);
            }
          }
        })();
        await retiring;
      };

      if (streamMode === 'raw') {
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
        });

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

        session.expectedFrameBytes = pixelFormat === 'yuv420p' ? (width * height * 3) / 2 : width * height * 4;
        session.phase = 'running';

        const drainRawQueue = async (): Promise<void> => {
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
              session.phase = 'finalizing';
              safePostPortMessage(session.port, { type: 'finalizing' });
              if (!child.stdin!.writableEnded) {
                child.stdin!.end();
              }
            }
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code === 'EPIPE') {
              await Promise.race([childClosed, new Promise((resolve) => setTimeout(resolve, 300))]);
            }
            const detail =
              session.stderrTail.trim() || (error instanceof Error ? error.message : '写入视频帧管道失败。');
            failSession(`FFmpeg 帧编码异常：${detail}`);
          } finally {
            session.draining = false;
          }
        };

        child.stderr?.on('data', (chunk: Buffer) => {
          session.stderrTail = (session.stderrTail + chunk.toString('utf8')).slice(-4_096);
        });

        child.stdin.on('error', (error: NodeJS.ErrnoException) => {
          if (session.phase === 'committing' || session.phase === 'settled' || session.canceled) {
            return;
          }
          if (error.code === 'EPIPE') {
            setTimeout(() => {
              if (session.phase !== 'committing' && session.phase !== 'settled' && !session.canceled) {
                failSession('FFmpeg 管道关闭，' + (session.stderrTail.trim() || error.message));
              }
            }, 300).unref();
            return;
          }
          failSession(`FFmpeg 管道写入错误：${error.message}`);
        });

        child.on('close', (code) => {
          if (session.phase === 'committing' || session.phase === 'settled' || session.canceled) {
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
          session.phase = 'finalizing';
          finalizeWork = verifyAndCommitTempOutput();
          void finalizeWork.catch((error) => {
            if (!session.canceled) {
              failSession(error instanceof Error ? error.message : '导出收尾校验失败。');
            }
          });
        });

        mainPort.on('message', (event) => {
          if (session.phase !== 'running') {
            if (event.data?.type === 'cancel') {
              void session.cancel().catch(reportCleanupFailure);
            }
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
            void drainRawQueue();
            return;
          }
          if (msg.type === 'frame') {
            if (msg.seq !== session.receivedFrames || msg.seq >= expectedFrames) {
              failSession('视频帧序号或帧数与导出任务不符。');
              return;
            }
            if (session.receivedFrames - session.encodedFrames >= rawCreditWindow) {
              failSession('超出导出通道的在途帧信用窗口。');
              return;
            }
            const chunk = toNodeBuffer(msg.buffer);
            if (!chunk) {
              failSession('收到无效的视频帧缓冲区载荷。');
              return;
            }
            if (chunk.byteLength !== session.expectedFrameBytes) {
              failSession(
                `视频帧像素字节数不匹配：期望 ${session.expectedFrameBytes} 字节，实际 ${chunk.byteLength} 字节。`
              );
              return;
            }
            session.receivedFrames += 1;
            session.queue.push({ seq: msg.seq, chunk });
            void drainRawQueue();
            return;
          }
          failSession('原始帧导出通道收到无法识别的消息。');
        });
      } else {
        // WebCodecs H.264 压缩帧路径：增量写临时纯视频 MP4 → FFmpeg -c:v copy 混流 → 双流校验 → 原子提交
        let activeAvcConfig: Buffer | null = null;
        session.phase = 'running';

        const runCompressedMuxAndCommit = async (): Promise<void> => {
          if (session.canceled || session.phase !== 'finalizing' || win.isDestroyed()) {
            return;
          }
          if (!mp4Writer) {
            failSession('缺少已初始化的临时纯视频封装器。');
            return;
          }
          await mp4Writer.finalize();
          mp4Writer = null;
          if (session.canceled || session.phase !== 'finalizing' || win.isDestroyed()) {
            return;
          }

          const muxArgs = buildFfmpegCompressedMuxArgs({
            videoInputPath: session.tempVideoPath!,
            outputPath: session.tempOutputPath!,
            quality,
            audioMode,
            audioInputPath,
            trimStartSec: options.audio?.trimStartSec,
            clipDurationSec: options.audio?.clipDurationSec,
            fadeInSec: options.audio?.fadeInSec,
            fadeOutSec: options.audio?.fadeOutSec,
          });

          const muxChild = deps.spawnFfmpeg(ffmpegPath, muxArgs);
          session.child = muxChild;
          let muxStderr = '';
          muxChild.stderr?.on('data', (chunk: Buffer) => {
            muxStderr = (muxStderr + chunk.toString('utf8')).slice(-4_096);
          });

          const muxExitCode = await new Promise<number | null>((resolve, reject) => {
            childClosed = new Promise<void>((closeDone) => {
              muxChild.once('close', (code) => {
                closeDone();
                resolve(code);
              });
            });
            muxChild.once('error', (error) => reject(error));
          });

          session.child = null;
          if (session.canceled || session.phase !== 'finalizing' || win.isDestroyed()) {
            return;
          }
          if (muxExitCode !== 0) {
            failSession('FFmpeg 无损混流封装失败：' + (muxStderr.trim() || String(muxExitCode)));
            return;
          }

          await verifyAndCommitTempOutput();
        };

        const drainCompressedQueue = async (): Promise<void> => {
          if (session.draining || session.phase !== 'running') {
            return;
          }
          session.draining = true;

          try {
            if (mp4WriterInit && !mp4Writer) {
              mp4Writer = await mp4WriterInit;
              mp4WriterInit = null;
            }
            while (session.phase === 'running' && session.queue.length > 0) {
              if (!mp4Writer) {
                throw new Error('压缩帧到达前尚未收到 H.264 解码配置。');
              }
              const next = session.queue.shift()!;
              await mp4Writer.appendSample(next.chunk, next.timestampUs!, next.durationUs!, Boolean(next.isKey));
              if (session.phase !== 'running') {
                return;
              }
              session.inFlightBytes = Math.max(0, session.inFlightBytes - next.chunk.byteLength);
              session.encodedFrames += 1;
              safePostPortMessage(session.port, {
                type: 'ack',
                seq: next.seq,
                encodedFrames: session.encodedFrames,
                bytesAcked: next.chunk.byteLength,
              });
            }

            if (session.phase === 'running' && session.finishRequested && session.queue.length === 0) {
              session.phase = 'finalizing';
              safePostPortMessage(session.port, { type: 'finalizing' });
              finalizeWork = runCompressedMuxAndCommit();
              void finalizeWork.catch((error) => {
                if (!session.canceled) {
                  failSession(error instanceof Error ? error.message : '压缩视频封装失败。');
                }
              });
            }
          } catch (error) {
            if (!session.canceled) {
              failSession(error instanceof Error ? error.message : '写入临时压缩 MP4 失败。');
            }
          } finally {
            session.draining = false;
          }
        };

        mainPort.on('message', (event) => {
          const msg = event.data as ExportRendererMessage | undefined;
          if (msg?.type === 'cancel') {
            void session.cancel().catch(reportCleanupFailure);
            return;
          }
          if (session.phase !== 'running') {
            return;
          }
          if (!msg || typeof msg !== 'object') {
            failSession('压缩导出通道收到无效空消息。');
            return;
          }
          if (session.finishRequested) {
            failSession('结束后仍收到压缩帧或重复结束消息。');
            return;
          }
          if (msg.type === 'video-config') {
            const desc = toNodeBuffer(msg.description);
            if (!desc || desc.byteLength < 7 || desc[0] !== 1) {
              failSession('收到无效的 H.264 avcC 解码配置。');
              return;
            }
            if (activeAvcConfig) {
              if (!activeAvcConfig.equals(desc)) {
                failSession('检测到编码中途 H.264 参数集发生变化，暂不支持流内切换配置。');
              }
              return;
            }
            if (session.receivedFrames > 0) {
              failSession('H.264 解码配置必须在首帧到达前发送。');
              return;
            }
            activeAvcConfig = desc;
            mp4WriterInit = createMp4VideoWriter(session.tempVideoPath!, {
              width,
              height,
              fps,
              avcConfig: desc,
            });
            void drainCompressedQueue();
            return;
          }
          if (msg.type === 'finish') {
            if (session.receivedFrames !== expectedFrames) {
              failSession('压缩导出提前结束，收到的帧数与导出时长不符。');
              return;
            }
            session.finishRequested = true;
            void drainCompressedQueue();
            return;
          }
          if (msg.type === 'encoded-chunk') {
            if (!activeAvcConfig) {
              failSession('压缩帧到达前未收到 H.264 解码配置。');
              return;
            }
            if (msg.seq !== session.receivedFrames || msg.seq >= expectedFrames) {
              failSession('压缩视频帧序号或帧数与导出任务不符。');
              return;
            }
            if (session.receivedFrames - session.encodedFrames >= compressedCreditWindow) {
              failSession('超出压缩导出通道的在途分片信用窗口。');
              return;
            }
            if (!Number.isFinite(msg.timestampUs) || msg.timestampUs < 0) {
              failSession('压缩视频帧时间戳不合法。');
              return;
            }
            const chunk = toNodeBuffer(msg.buffer);
            if (!chunk || chunk.byteLength <= 0 || chunk.byteLength > EXPORT_MAX_COMPRESSED_CHUNK_BYTES) {
              failSession('压缩视频帧载荷为空或超出单包字节上限。');
              return;
            }
            if (session.inFlightBytes + chunk.byteLength > EXPORT_MAX_COMPRESSED_INFLIGHT_BYTES) {
              failSession('超出压缩导出通道的在途累计字节上限。');
              return;
            }
            session.receivedFrames += 1;
            session.inFlightBytes += chunk.byteLength;
            session.queue.push({
              seq: msg.seq,
              chunk,
              timestampUs: msg.timestampUs,
              durationUs: Number.isFinite(msg.durationUs) && msg.durationUs > 0 ? msg.durationUs : 0,
              isKey: Boolean(msg.isKey),
            });
            void drainCompressedQueue();
            return;
          }
          failSession('压缩导出通道收到无法识别的消息。');
        });
      }

      mainPort.on('close', () => {
        if (session.phase === 'running' || session.phase === 'finalizing') {
          void session.cancel().catch(reportCleanupFailure);
        }
      });

      mainPort.start();
      win.postExportPort(rendererPort);
      safePostPortMessage(mainPort, {
        type: 'ready',
        initialCredits: streamMode === 'webcodecs-h264' ? compressedCreditWindow : rawCreditWindow,
      });

      return {
        ok: true,
        outputPath: finalOutputPath,
        encoder: activeEncoder,
      };
    } catch (error) {
      const detail = error instanceof Error ? error.message : '初始化导出任务失败。';
      return await abortPreparing(detail);
    }
  };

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
