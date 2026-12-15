import {
  EXPORT_COMPRESSED_CREDIT_WINDOW,
  EXPORT_MAX_COMPRESSED_INFLIGHT_BYTES,
  IPC_CHANNELS,
  PORT_BRIDGE_TAG,
} from '@prismreel/shared';
import type {
  ExportAudioOptions,
  ExportMainMessage,
  ExportQualityPreset,
  ExportRendererMessage,
  ExportVideoEncoderInfo,
  PortBridgeWindowMessage,
} from '@prismreel/shared';

import type {
  ExportProgressSnapshot,
  ExportRunResult,
  ExportTaskHandle,
  WebCodecsMp4ExportOptions,
  WebCodecsResolvedConfig,
} from '@/types';

import { ExportCanceledError } from './mp4-session';

const HANDSHAKE_TIMEOUT_MS = 12_000;
const PROGRESS_INTERVAL_MS = 80;
const MAX_ENCODER_QUEUE = 4;
const MAX_ENCODER_INFLIGHT = 8;
const MAX_OUTGOING_QUEUE = 12;

/**
 * 标记 WebCodecs 编码或封装环节发生的可回退异常，由上层清理后切回原始帧 FFmpeg 路径从第 0 帧重试。
 */
export class WebCodecsFallbackError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = 'WebCodecsFallbackError';
  }
}

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((complete, fail) => {
    resolve = complete;
    reject = fail;
  });
  return { promise, resolve, reject };
};

/**
 * 按输出分辨率与帧率的宏块速率动态生成 H.264 Profile/Level 探测顺序（1080p60 优先 Level 4.2）。
 */
export const resolveWebCodecsCodecCandidates = (width: number, height: number, fps: number): string[] => {
  const macroblocksPerSec = Math.ceil(width / 16) * Math.ceil(height / 16) * fps;
  if (macroblocksPerSec <= 245_760) {
    return ['avc1.640028', 'avc1.4d4028', 'avc1.64002a', 'avc1.4d402a'];
  }
  if (macroblocksPerSec <= 522_240) {
    return ['avc1.64002a', 'avc1.4d402a', 'avc1.640033'];
  }
  return ['avc1.640033', 'avc1.640034'];
};

/**
 * 按画质档位与帧率计算与主进程 FFmpeg 一致的目标平均码率（bps）与 2 秒 GOP。
 */
export const resolveWebCodecsBitrate = (
  quality: ExportQualityPreset,
  fps: 30 | 60
): { bitrate: number; gopFrames: number } => {
  const isHighFps = fps > 36;
  const gopFrames = Math.max(30, fps * 2);
  if (quality === 'master') {
    return { bitrate: (isHighFps ? 18_000 : 14_000) * 1000, gopFrames };
  }
  if (quality === 'standard') {
    return { bitrate: (isHighFps ? 6_000 : 4_500) * 1000, gopFrames };
  }
  return { bitrate: (isHighFps ? 11_000 : 8_000) * 1000, gopFrames };
};

/**
 * 探测当前 Electron Chromium 环境是否支持带 AVCC 配置输出的硬件优先 WebCodecs H.264 编码。
 */
export const probeWebCodecsSupport = async (
  width: number,
  height: number,
  fps: 30 | 60,
  quality: ExportQualityPreset
): Promise<WebCodecsResolvedConfig | null> => {
  if (typeof VideoEncoder !== 'function' || typeof VideoFrame !== 'function') {
    return null;
  }
  const { bitrate, gopFrames } = resolveWebCodecsBitrate(quality, fps);
  const candidates = resolveWebCodecsCodecCandidates(width, height, fps);

  for (const codec of candidates) {
    try {
      const support = await VideoEncoder.isConfigSupported({
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        hardwareAcceleration: 'prefer-hardware',
        latencyMode: 'quality',
        bitrateMode: 'variable',
        avc: { format: 'avc' },
      });
      if (support.supported) {
        return { codec, width, height, fps, bitrate, gopFrames };
      }
    } catch {
      // 忽略单个候选不支持的异常，继续尝试下一候选等级。
    }
  }
  return null;
};

const toCleanArrayBuffer = (source: AllowSharedBufferSource): ArrayBuffer => {
  if (source instanceof ArrayBuffer) {
    return source.slice(0);
  }
  const view = ArrayBuffer.isView(source)
    ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength)
    : new Uint8Array(source);
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  return copy.buffer;
};

const buffersEqual = (a: ArrayBuffer, b: ArrayBuffer): boolean => {
  if (a.byteLength !== b.byteLength) return false;
  const va = new Uint8Array(a);
  const vb = new Uint8Array(b);
  for (let i = 0; i < va.byteLength; i += 1) {
    if (va[i] !== vb[i]) return false;
  }
  return true;
};

const waitForExportPort = (signal: AbortSignal) => {
  let dispose = (): void => {};
  const promise = new Promise<MessagePort>((resolve, reject) => {
    const onAbort = (): void => {
      dispose();
      reject(signal.reason);
    };
    const onMessage = (event: MessageEvent<PortBridgeWindowMessage>): void => {
      if (
        event.source !== window ||
        event.data?.tag !== PORT_BRIDGE_TAG ||
        event.data.channel !== IPC_CHANNELS.EXPORT_PORT ||
        !event.ports[0]
      ) {
        return;
      }
      dispose();
      resolve(event.ports[0]);
    };
    const timer = setTimeout(() => {
      dispose();
      reject(new WebCodecsFallbackError('等待本地导出通道握手超时。'));
    }, HANDSHAKE_TIMEOUT_MS);
    dispose = () => {
      clearTimeout(timer);
      window.removeEventListener('message', onMessage);
      signal.removeEventListener('abort', onAbort);
    };
    window.addEventListener('message', onMessage);
    signal.addEventListener('abort', onAbort, { once: true });
  });
  void promise.catch(() => undefined);
  return { promise, dispose };
};

/**
 * WebCodecs GPU 零读回 MP4 导出会话：
 * - 直接用 `new VideoFrame(canvas)` 采样 GPU 合成画布，并在 `finally` 内立即 `frame.close()`；
 * - 独立发送 `video-config`（avcC）与严格单调的 `encoded-chunk` 压缩分片，主进程增量封装临时 MP4 后 `-c:v copy` 无损混流；
 * - 三段独立背压（编码器队列 / 待发送队列 / 主进程在途数量与字节数），无死锁且不爆显存；
 * - 遇到不支持、帧重排、配置突变或异常时抛出 `WebCodecsFallbackError`，由调用方无缝回退原始帧路径。
 */
export const runWebCodecsMp4Export = (options: WebCodecsMp4ExportOptions): ExportTaskHandle => {
  const control = new AbortController();
  const { signal } = control;
  const exportApi = window.electronAPI?.export;
  const { width, height, fps, durationSec } = options.start;
  const { codec, bitrate, gopFrames } = options.codecConfig;
  const totalFrames = Math.max(1, Math.round(durationSec * fps));

  let startedAt = performance.now();
  let lastProgressAt = -Infinity;
  let encodedFrames = 0;
  let encoderInfo: ExportVideoEncoderInfo | undefined;
  let hasStarted = false;
  let awaitingFinalOutcome = false;
  let terminalSettled = false;
  let settleCancelFallback: (() => void) | undefined;
  let port: MessagePort | null = null;
  let hostCancel: Promise<unknown> | undefined;

  const stopHost = async (): Promise<void> => {
    if (!hasStarted || !exportApi) return;
    if (!hostCancel) {
      try {
        port?.postMessage({ type: 'cancel' } satisfies ExportRendererMessage);
      } catch {
        // 端口可能已关闭，继续通过 IPC 清理。
      }
      hostCancel = exportApi.cancel().catch(() => undefined);
    }
    await hostCancel;
  };

  const report = (phase: ExportProgressSnapshot['phase'], force = false): void => {
    const now = performance.now();
    if (!force && now - lastProgressAt < PROGRESS_INTERVAL_MS) return;
    lastProgressAt = now;
    const elapsedSec = Math.max(0.05, (now - startedAt) / 1000);
    const fpsAchieved = encodedFrames / elapsedSec;
    const ratio =
      phase === 'committing'
        ? 0.995
        : phase === 'finalizing'
          ? 0.99
          : phase === 'preparing-audio'
            ? 0.02
            : Math.min(0.98, 0.03 + (encodedFrames / totalFrames) * 0.95);
    options.onProgress?.({
      phase,
      encodedFrames,
      totalFrames,
      percent: Math.round(ratio * 1000) / 10,
      fpsAchieved: Math.round(fpsAchieved * 10) / 10,
      etaSec: phase === 'encoding' && fpsAchieved > 0.5 ? Math.max(0, totalFrames - encodedFrames) / fpsAchieved : null,
      encoderLabel: encoderInfo?.label ?? 'GPU 硬件加速 · WebCodecs H.264',
      pixelFormat: 'yuv420p',
    });
  };

  const execute = async (): Promise<ExportRunResult> => {
    if (!exportApi) throw new Error('当前环境缺少桌面导出桥接接口，请在 PrismReel 桌面端中执行导出。');
    let audio: ExportAudioOptions = { mode: 'none' };
    if (options.prepareAudio) {
      report('preparing-audio', true);
      audio = await options.prepareAudio(signal);
    }
    signal.throwIfAborted();

    const handoff = waitForExportPort(signal);
    let onAbort: (() => void) | undefined;
    let readyTimer: ReturnType<typeof setTimeout> | undefined;
    let videoEncoder: VideoEncoder | null = null;
    const yielder = new MessageChannel();

    try {
      const started = await exportApi.start({
        ...options.start,
        videoStreamMode: 'webcodecs-h264',
        audio,
      });
      if (!started.ok) throw new Error(started.reason || '无法启动本地 WebCodecs 导出会话。');
      hasStarted = true;
      encoderInfo = started.encoder;
      port = await handoff.promise;
      signal.throwIfAborted();

      let credits = 0;
      let maxCredits = EXPORT_COMPRESSED_CREDIT_WINDOW;
      let inFlightCount = 0;
      let inFlightBytes = 0;
      let submittedFrames = 0;
      let emittedChunks = 0;
      let lastEmittedTimestampUs = -1;
      let sentDescription: ArrayBuffer | null = null;
      let fault: Error | undefined;
      const outgoingQueue: ExportRendererMessage[] = [];
      const waiters = new Set<() => void>();

      const notifyWaiters = (): void => {
        for (const wake of waiters) wake();
        waiters.clear();
      };

      const waitForSignal = (): Promise<void> =>
        new Promise<void>((resolve) => {
          waiters.add(resolve);
        });

      const ready = deferred<void>();
      const done = deferred<ExportRunResult>();
      void done.promise.catch(() => undefined);

      const fail = (error: Error): void => {
        if (fault) return;
        fault = error;
        ready.reject(error);
        done.reject(error);
        notifyWaiters();
      };

      const pumpOutgoing = (): void => {
        if (fault || !port) return;
        while (outgoingQueue.length > 0 && !fault) {
          const head = outgoingQueue[0]!;
          if (head.type === 'video-config') {
            outgoingQueue.shift();
            port.postMessage(head);
            continue;
          }
          if (head.type === 'encoded-chunk') {
            const bytes = head.buffer.byteLength;
            if (credits <= 0) break;
            if (inFlightCount > 0 && inFlightBytes + bytes > EXPORT_MAX_COMPRESSED_INFLIGHT_BYTES) break;
            outgoingQueue.shift();
            credits -= 1;
            inFlightCount += 1;
            inFlightBytes += bytes;
            port.postMessage(head);
            continue;
          }
          break;
        }
        notifyWaiters();
      };

      settleCancelFallback = () => {
        if (!terminalSettled) {
          terminalSettled = true;
          fail(new ExportCanceledError());
        }
      };

      onAbort = () => {
        if (awaitingFinalOutcome) return;
        fail(signal.reason instanceof Error ? signal.reason : new ExportCanceledError());
      };
      signal.addEventListener('abort', onAbort, { once: true });
      readyTimer = setTimeout(
        () => fail(new WebCodecsFallbackError('等待导出封装通道就绪超时。')),
        HANDSHAKE_TIMEOUT_MS
      );

      port.addEventListener('message', ({ data }: MessageEvent<ExportMainMessage>) => {
        switch (data?.type) {
          case 'ready':
            maxCredits = Math.min(EXPORT_COMPRESSED_CREDIT_WINDOW, Math.max(1, data.initialCredits));
            credits = maxCredits;
            clearTimeout(readyTimer);
            ready.resolve();
            pumpOutgoing();
            break;
          case 'ack':
            credits = Math.min(maxCredits, credits + 1);
            inFlightCount = Math.max(0, inFlightCount - 1);
            inFlightBytes = Math.max(0, inFlightBytes - (data.bytesAcked ?? 0));
            encodedFrames = data.encodedFrames;
            report('encoding');
            pumpOutgoing();
            break;
          case 'finalizing':
            report('finalizing', true);
            break;
          case 'committing':
            report('committing', true);
            break;
          case 'canceled':
            terminalSettled = true;
            fail(new ExportCanceledError());
            break;
          case 'done':
            terminalSettled = true;
            encodedFrames = totalFrames;
            done.resolve({
              outputPath: data.outputPath,
              durationMs: data.durationMs,
              fileSizeBytes: data.fileSizeBytes,
              width,
              height,
              fps,
              encoderLabel: encoderInfo?.label ?? 'GPU 硬件加速 · WebCodecs H.264',
            });
            break;
          case 'error':
            terminalSettled = true;
            fail(new Error(data.message || '导出封装过程中发生错误。'));
            break;
        }
      });
      port.start();
      await ready.promise;

      videoEncoder = new VideoEncoder({
        output: (chunk, metadata) => {
          if (fault || signal.aborted) return;
          try {
            const rawDesc = metadata?.decoderConfig?.description;
            if (rawDesc) {
              const descBuf = toCleanArrayBuffer(rawDesc);
              if (!sentDescription) {
                sentDescription = descBuf;
                outgoingQueue.push({
                  type: 'video-config',
                  description: descBuf,
                  codec,
                  width,
                  height,
                  fps,
                });
              } else if (!buffersEqual(sentDescription, descBuf)) {
                fail(new WebCodecsFallbackError('WebCodecs 编码中途发生参数集变更，回退原始帧编码。'));
                return;
              }
            }
            if (!sentDescription) {
              fail(new WebCodecsFallbackError('WebCodecs 首帧未提供 H.264 avcC 解码配置，回退原始帧编码。'));
              return;
            }
            if (chunk.timestamp <= lastEmittedTimestampUs) {
              fail(new WebCodecsFallbackError('检测到编码器帧重排或重复时间戳，回退原始帧编码。'));
              return;
            }
            lastEmittedTimestampUs = chunk.timestamp;
            const outBytes = new Uint8Array(chunk.byteLength);
            chunk.copyTo(outBytes);
            const seq = emittedChunks;
            emittedChunks += 1;
            outgoingQueue.push({
              type: 'encoded-chunk',
              seq,
              timestampUs: chunk.timestamp,
              durationUs: chunk.duration && chunk.duration > 0 ? chunk.duration : Math.round(1_000_000 / fps),
              isKey: chunk.type === 'key',
              buffer: outBytes.buffer,
            });
            pumpOutgoing();
          } catch (error) {
            fail(
              new WebCodecsFallbackError(
                error instanceof Error ? `WebCodecs 输出处理异常：${error.message}` : 'WebCodecs 输出处理异常。'
              )
            );
          }
        },
        error: (error) => {
          fail(new WebCodecsFallbackError(`WebCodecs 硬件编码器异常：${error.message || '未知错误'}`));
        },
      });

      videoEncoder.configure({
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        hardwareAcceleration: 'prefer-hardware',
        latencyMode: 'quality',
        bitrateMode: 'variable',
        avc: { format: 'avc' },
      });

      startedAt = performance.now();
      report('encoding', true);

      for (let seq = 0; seq < totalFrames; seq += 1) {
        while (
          !fault &&
          !signal.aborted &&
          (videoEncoder.encodeQueueSize >= MAX_ENCODER_QUEUE ||
            submittedFrames - emittedChunks >= MAX_ENCODER_INFLIGHT ||
            outgoingQueue.length >= MAX_OUTGOING_QUEUE)
        ) {
          await waitForSignal();
        }
        if (fault) throw fault;
        signal.throwIfAborted();

        const canvas = await options.produceCanvas(seq, seq / fps);
        if (fault) throw fault;
        signal.throwIfAborted();

        const timestampUs = Math.round((seq * 1_000_000) / fps);
        const nextTimestampUs = Math.round(((seq + 1) * 1_000_000) / fps);
        const durationUs = Math.max(1, nextTimestampUs - timestampUs);
        const frame = new VideoFrame(canvas, { timestamp: timestampUs, duration: durationUs });
        try {
          videoEncoder.encode(frame, { keyFrame: seq % gopFrames === 0 });
          submittedFrames += 1;
        } finally {
          frame.close();
        }

        if (seq % 2 === 1) {
          await new Promise<void>((resolve) => {
            yielder.port1.onmessage = () => resolve();
            yielder.port2.postMessage(null);
          });
        }
      }

      if (fault) throw fault;
      signal.throwIfAborted();

      await videoEncoder.flush();
      if (fault) throw fault;
      signal.throwIfAborted();

      if (emittedChunks !== totalFrames) {
        throw new WebCodecsFallbackError(
          `WebCodecs 输出帧数不匹配（预期 ${totalFrames}，实际 ${emittedChunks}），回退原始帧编码。`
        );
      }

      // 等待全部已产出压缩分片发出后再发送 finish。
      while (!fault && !signal.aborted && outgoingQueue.length > 0) {
        pumpOutgoing();
        if (outgoingQueue.length > 0) {
          await waitForSignal();
        }
      }
      if (fault) throw fault;
      signal.throwIfAborted();

      awaitingFinalOutcome = true;
      port.postMessage({ type: 'finish' } satisfies ExportRendererMessage);
      return await done.promise;
    } catch (error) {
      if (!terminalSettled) {
        await stopHost();
      }
      throw error;
    } finally {
      clearTimeout(readyTimer);
      handoff.dispose();
      if (onAbort) signal.removeEventListener('abort', onAbort);
      settleCancelFallback = undefined;
      if (videoEncoder) {
        try {
          if (videoEncoder.state !== 'closed') videoEncoder.close();
        } catch {
          // 忽略已关闭编码器异常。
        }
      }
      yielder.port1.close();
      yielder.port2.close();
      port?.close();
      port = null;
      hasStarted = false;
    }
  };

  return {
    promise: execute(),
    cancel: async () => {
      control.abort(new ExportCanceledError());
      await stopHost();
      if (awaitingFinalOutcome && !terminalSettled) {
        await new Promise<void>((resolve) => setTimeout(resolve, 20));
        settleCancelFallback?.();
      }
    },
  };
};
