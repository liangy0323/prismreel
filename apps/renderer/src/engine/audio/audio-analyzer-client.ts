import type {
  AnalyzedAudioTrack,
  AudioWorkerAnalyzeRequest,
  AudioWorkerAnalyzeResponse,
  PendingWorkerJob,
} from '@/types';

import { DEFAULT_WAVEFORM_BAR_COUNT } from './pcm-analyzer';

let sharedWorker: Worker | null = null;
let isWorkerUnavailable = false;
let nextRequestId = 1;
const pendingJobs = new Map<number, PendingWorkerJob>();

/**
 * 将立体声或多声道 `AudioBuffer` 混合为独立单声道 `Float32Array`，用于零拷贝转移给分析 Worker
 *
 * @param audioBuffer 已解码的 Web Audio 音频缓冲区
 */
export const downmixAudioBufferToMono = (audioBuffer: AudioBuffer): Float32Array => {
  const length = audioBuffer.length;
  const channels = audioBuffer.numberOfChannels;
  const mono = new Float32Array(length);

  if (channels <= 0 || length === 0) {
    return mono;
  }

  if (channels === 1) {
    mono.set(audioBuffer.getChannelData(0));
    return mono;
  }

  const left = audioBuffer.getChannelData(0);
  const right = audioBuffer.getChannelData(1);
  for (let i = 0; i < length; i += 1) {
    mono[i] = (left[i]! + right[i]!) * 0.5;
  }
  return mono;
};

/**
 * 懒创建音频分析专用 Web Worker（遵循按需懒加载与进程/线程隔离铁律）
 */
const ensureAnalysisWorker = (): Worker | null => {
  if (isWorkerUnavailable || typeof Worker === 'undefined') {
    return null;
  }
  if (sharedWorker) {
    return sharedWorker;
  }

  try {
    const worker = new Worker(new URL('./audio-analysis.worker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = (event: MessageEvent<AudioWorkerAnalyzeResponse>): void => {
      const { requestId, result, error } = event.data;
      const pending = pendingJobs.get(requestId);
      if (!pending) {
        return;
      }
      pendingJobs.delete(requestId);
      if (result) {
        pending.resolve(result);
      } else {
        pending.reject(new Error(error || '音频分析 Worker 返回空结果。'));
      }
    };
    worker.onerror = (): void => {
      isWorkerUnavailable = true;
      for (const job of pendingJobs.values()) {
        job.reject(new Error('音频分析 Worker 异常中断。'));
      }
      pendingJobs.clear();
      worker.terminate();
      if (sharedWorker === worker) {
        sharedWorker = null;
      }
    };

    sharedWorker = worker;
    return worker;
  } catch {
    isWorkerUnavailable = true;
    return null;
  }
};

/**
 * 将已解码的 `AudioBuffer` 送入独立 Web Worker 执行离线波形、FFT 与节拍包络提取
 *
 * 使用 Transferable `ArrayBuffer` 零拷贝移交 PCM 样本。
 *
 * @param audioBuffer 已解码音频缓冲
 * @param barCount 波形柱条数量（默认 160）
 */
export const analyzeAudioBufferInWorker = async (
  audioBuffer: AudioBuffer,
  barCount = DEFAULT_WAVEFORM_BAR_COUNT
): Promise<AnalyzedAudioTrack> => {
  const worker = ensureAnalysisWorker();
  if (!worker) throw new Error('音频分析 Worker 不可用。');

  const mono = downmixAudioBufferToMono(audioBuffer);
  const requestId = nextRequestId++;
  return new Promise<AnalyzedAudioTrack>((resolve, reject) => {
    pendingJobs.set(requestId, { resolve, reject });
    const payload: AudioWorkerAnalyzeRequest = {
      requestId,
      channelData: mono,
      sampleRate: audioBuffer.sampleRate,
      barCount,
    };
    try {
      worker.postMessage(payload, [mono.buffer]);
    } catch (error) {
      pendingJobs.delete(requestId);
      reject(error);
    }
  });
};

/**
 * 终止并清理音频分析 Web Worker，避免离开工作区后常驻后台线程
 */
export const disposeAudioAnalysisWorker = (): void => {
  if (sharedWorker) {
    sharedWorker.terminate();
    sharedWorker = null;
  }
  for (const job of pendingJobs.values()) {
    job.reject(new Error('音频分析线程已释放。'));
  }
  pendingJobs.clear();
};
