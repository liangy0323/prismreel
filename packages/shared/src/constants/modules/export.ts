/**
 * 渲染端在等待主进程确认前最多可发送的视频帧数。
 */
export const EXPORT_CREDIT_WINDOW = 6;

/**
 * 预渲染 WAV 可随单次导出请求提交的最大字节数。
 */
export const EXPORT_MAX_RENDERED_WAV_BYTES = 160 * 1024 * 1024;
