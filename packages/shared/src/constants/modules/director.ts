/**
 * 注入历史上下文的最大消息数。
 */
export const DIRECTOR_DEFAULT_MAX_HISTORY_TURNS = 12;

/**
 * 注入历史上下文的字符预算。
 */
export const DIRECTOR_DEFAULT_MAX_HISTORY_CHARS = 16_000;

/**
 * 等待模型响应首个数据包的毫秒数。
 */
export const DIRECTOR_DEFAULT_FIRST_BYTE_TIMEOUT_MS = 30_000;

/**
 * 首包之后允许模型流无数据的毫秒数。
 */
export const DIRECTOR_DEFAULT_STREAM_IDLE_TIMEOUT_MS = 25_000;
