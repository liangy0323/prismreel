import { EXPORT_CREDIT_WINDOW, IPC_CHANNELS, PORT_BRIDGE_TAG } from '@prismreel/shared';
import type {
  ExportAudioOptions,
  ExportVideoEncoderInfo,
  ExportMainMessage,
  ExportRendererMessage,
  PortBridgeWindowMessage,
} from '@prismreel/shared';
import type { ExportProgressSnapshot, ExportRunResult, ExportTaskHandle, Mp4ExportOptions } from '@/types';

const HANDSHAKE_TIMEOUT_MS = 12_000;
const PROGRESS_INTERVAL_MS = 80;

/**
 * 创建由端口回执完成的等待。编码器就绪与文件封装使用不同的完成信号。
 *
 * @returns 等待结果及用于消息分发的完成与拒绝函数。
 */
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
 * 标记由用户主动取消的导出，调用方可据此恢复界面而不显示错误。
 */
export class ExportCanceledError extends Error {
  public constructor(message = '已取消本次视频导出。') {
    super(message);
    this.name = 'ExportCanceledError';
  }
}

/**
 * 在启动主进程编码前订阅专用端口，避免 IPC 回执与端口移交顺序不同导致丢失。
 *
 * @param signal 本次导出取消信号。
 * @returns 等待端口的 Promise 与结束等待时调用的清理函数。
 */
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
      )
        return;
      dispose();
      resolve(event.ports[0]);
    };
    const timer = setTimeout(() => {
      dispose();
      reject(new Error('等待本地 FFmpeg 导出通道握手超时。'));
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
 * 通过二进制 MessagePort 和 Credit Window 将工坊生产的帧写入主进程 FFmpeg。
 * 等到信用额度后才生产下一帧，取消时唤醒等待并关闭本次端口。
 *
 * @param options 主进程编码参数、可选音轨准备回调、帧生产器和进度订阅。
 * @returns 完成结果与取消操作。取消以 ExportCanceledError 拒绝结果。
 */
export const runMp4Export = (options: Mp4ExportOptions): ExportTaskHandle => {
  const control = new AbortController();
  const { signal } = control;
  const exportApi = window.electronAPI?.export;
  const { width, height, fps, durationSec, pixelFormat } = options.start;
  const totalFrames = Math.max(1, Math.round(durationSec * fps));
  let startedAt = performance.now();
  let lastProgressAt = -Infinity;
  let encodedFrames = 0;
  let encoder: ExportVideoEncoderInfo | undefined;
  let hasStarted = false;
  let awaitingFinalOutcome = false;
  let terminalSettled = false;
  let settleCancelFallback: (() => void) | undefined;
  let port: MessagePort | null = null;
  let hostCancel: Promise<unknown> | undefined;

  /**
   * 广播取消后关闭本次编码，重复关闭复用已有请求。
   *
   * @returns 主进程取消请求的结果。端口已结束或取消尚未启动时解析为空。
   */
  const stopHost = async (): Promise<void> => {
    if (!hasStarted || !exportApi) return;
    if (!hostCancel) {
      try {
        port?.postMessage({ type: 'cancel' } satisfies ExportRendererMessage);
      } catch {
        // 端口可能已关，继续通过主进程桥接请求清理。
      }
      hostCancel = exportApi.cancel().catch(() => undefined);
    }
    await hostCancel;
  };

  /**
   * 限频发送编码进度，阶段转换时立即同步。
   *
   * @param phase 当前音轨准备、推帧或封装阶段。
   * @param force 阶段切换时忽略节流间隔。
   */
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
      encoderLabel: encoder?.label ?? '',
      pixelFormat,
    });
  };

  /**
   * 准备音轨、握手并执行单次编码会话。握手、生产帧或编码失败时清理已启动的主进程任务。
   *
   * @returns 主进程确认封装完成后的导出结果。
   */
  const execute = async (): Promise<ExportRunResult> => {
    if (!exportApi) throw new Error('当前环境缺少桌面导出桥接接口，请在 PrismReel 桌面端中执行导出。');
    let audio: ExportAudioOptions = { mode: 'none' };
    if (options.prepareAudio) {
      report('preparing-audio', true);
      const prepared = await options.prepareAudio(signal);
      audio = prepared;
    }
    signal.throwIfAborted();
    const handoff = waitForExportPort(signal);
    let onAbort: (() => void) | undefined;
    let readyTimer: ReturnType<typeof setTimeout> | undefined;
    const yielder = new MessageChannel();
    try {
      const started = await exportApi.start({ ...options.start, audio });
      if (!started.ok) throw new Error(started.reason || '无法启动本地 FFmpeg 导出任务。');
      hasStarted = true;
      encoder = started.encoder;
      port = await handoff.promise;
      signal.throwIfAborted();

      let credits = 0;
      let fault: Error | undefined;
      let wakeCreditWaiter: (() => void) | undefined;
      const ready = deferred<void>();
      const done = deferred<ExportRunResult>();
      void done.promise.catch(() => undefined);
      const fail = (error: Error): void => {
        fault = error;
        ready.reject(error);
        done.reject(error);
        wakeCreditWaiter?.();
      };
      settleCancelFallback = () => {
        if (!terminalSettled) {
          terminalSettled = true;
          fail(new ExportCanceledError());
        }
      };
      onAbort = () => {
        // 全部帧发出后主进程可能已进入不可逆 committing，等待主进程权威终态（done / error / canceled）。
        if (awaitingFinalOutcome) return;
        fail(signal.reason instanceof Error ? signal.reason : new ExportCanceledError());
      };
      signal.addEventListener('abort', onAbort, { once: true });
      readyTimer = setTimeout(() => fail(new Error('等待 FFmpeg 编码器就绪超时。')), HANDSHAKE_TIMEOUT_MS);

      port.addEventListener('message', ({ data }: MessageEvent<ExportMainMessage>) => {
        switch (data?.type) {
          case 'ready':
            credits = Math.min(EXPORT_CREDIT_WINDOW, Math.max(1, data.initialCredits));
            clearTimeout(readyTimer);
            ready.resolve();
            break;
          case 'ack':
            credits = Math.min(EXPORT_CREDIT_WINDOW, credits + 1);
            encodedFrames = data.encodedFrames;
            report('encoding');
            wakeCreditWaiter?.();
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
              encoderLabel: encoder?.label ?? '',
            });
            break;
          case 'error':
            terminalSettled = true;
            fail(new Error(data.message || 'FFmpeg 导出过程中发生错误。'));
            break;
        }
      });
      port.start();
      await ready.promise;
      startedAt = performance.now();
      report('encoding', true);

      for (let seq = 0; seq < totalFrames; seq += 1) {
        while (credits <= 0 && !fault) {
          await new Promise<void>((resolve) => {
            wakeCreditWaiter = resolve;
          });
          wakeCreditWaiter = undefined;
        }
        if (fault) throw fault;
        signal.throwIfAborted();
        credits -= 1;
        const buffer = await options.produceFrame(seq, seq / fps);
        if (fault) throw fault;
        signal.throwIfAborted();
        // Electron 原生接收端通过结构化克隆接收二进制帧，信用窗口约束在途内存。
        port.postMessage({ type: 'frame', seq, buffer } satisfies ExportRendererMessage);
        if (seq % 2 === 1) {
          await new Promise<void>((resolve) => {
            yielder.port1.onmessage = () => resolve();
            yielder.port2.postMessage(null);
          });
        }
      }

      // 最后一帧让出事件循环时，用户仍可能取消或收到编码错误。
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
        // 等待同轮事件循环中可能仍在传输的端口终态消息（done / error / canceled）先行落地。
        await new Promise<void>((resolve) => setTimeout(resolve, 20));
        settleCancelFallback?.();
      }
    },
  };
};
