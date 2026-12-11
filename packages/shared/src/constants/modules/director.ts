/**
 * 供模型输出工具动作的 Markdown 围栏名。
 */
export const DIRECTOR_ACTIONS_FENCE = 'director-actions';

/**
 * 注入提示词的最大历史消息数。
 */
export const DIRECTOR_DEFAULT_MAX_HISTORY_TURNS = 12;

/**
 * 注入提示词的历史字符预算。
 */
export const DIRECTOR_DEFAULT_MAX_HISTORY_CHARS = 16_000;

/**
 * 同一回合允许宿主发起的反思次数上限。
 */
export const DIRECTOR_DEFAULT_MAX_REFLECT_ATTEMPTS = 2;

/**
 * 等待模型响应首个正文数据包的毫秒数。
 */
export const DIRECTOR_DEFAULT_FIRST_BYTE_TIMEOUT_MS = 30_000;

/**
 * 首包之后允许模型流无数据的毫秒数。
 */
export const DIRECTOR_DEFAULT_STREAM_IDLE_TIMEOUT_MS = 25_000;
