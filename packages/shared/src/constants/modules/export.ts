/**
 * 渲染端在等待主进程确认前最多可发送的原始视频帧数。
 */
export const EXPORT_CREDIT_WINDOW = 6;

/**
 * WebCodecs 压缩帧路径下，渲染端在等待主进程确认前最多可并发在途的压缩分片数。
 */
export const EXPORT_COMPRESSED_CREDIT_WINDOW = 16;

/**
 * WebCodecs 压缩帧路径下单个 H.264 压缩包允许的最大字节数（防异常载荷）。
 */
export const EXPORT_MAX_COMPRESSED_CHUNK_BYTES = 16 * 1024 * 1024;

/**
 * WebCodecs 压缩帧路径下主进程未确认在途压缩数据的最大累计字节数。
 */
export const EXPORT_MAX_COMPRESSED_INFLIGHT_BYTES = 24 * 1024 * 1024;

/**
 * 预渲染 WAV 可随单次导出请求提交的最大字节数。
 */
export const EXPORT_MAX_RENDERED_WAV_BYTES = 160 * 1024 * 1024;

/**
 * 导出音频统一目标采样率（48 kHz，对齐桌面声卡与主流视频平台规格，减少非整数倍重采样）。
 */
export const EXPORT_AUDIO_SAMPLE_RATE = 48_000;

/**
 * 导出音频声道数（立体声）。
 */
export const EXPORT_AUDIO_CHANNELS = 2;

/**
 * 离线预渲染中间 WAV 的默认 PCM 位深（24-bit Little-Endian，FFmpeg 原生直读）。
 */
export const EXPORT_AUDIO_WAV_BITS_PER_SAMPLE = 24;

/**
 * 导出画质档位对应的 AAC 音频码率。
 */
export const EXPORT_AUDIO_AAC_BITRATES = {
  standard: '256k',
  high: '320k',
  master: '320k',
} as const;
