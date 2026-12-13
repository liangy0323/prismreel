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
