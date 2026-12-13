import { setTimeout as delay } from 'node:timers/promises';
import { DIRECTOR_DEFAULT_FIRST_BYTE_TIMEOUT_MS, DIRECTOR_DEFAULT_STREAM_IDLE_TIMEOUT_MS } from '@prismreel/shared';
import type { DirectorErrorCode, LlmFinishReason, LlmTokenUsage } from '@prismreel/shared';

import type {
  ChatStreamOptions,
  ChatStreamResult,
  ChatWireMessage,
  LlmStreamCallbacks,
  LlmStreamOptions,
  ResolvedModelCredentials,
} from '@/types';

import { isPlainRecord } from './director-values';
import { buildLlmRequest, createProtocolCallReader, normalizeModelEvent } from './llm-provider';
import { readModelFrames } from './llm-response';
import { createThinkSplitter } from './think-splitter';

/**
 * 供公共网关与编排器共享的调用错误，消息可显示给用户。
 */
export class LlmStreamError extends Error {
  public constructor(
    message: string,
    public readonly code: DirectorErrorCode,
    public readonly retryable = false,
    public readonly retryAfterMs?: number
  ) {
    super(message);
    this.name = 'LlmStreamError';
  }
}

const abortError = (): LlmStreamError => new LlmStreamError('已取消本次生成。', 'ABORTED');
const retryableStatuses = new Set([500, 502, 503, 504]);

/**
 * 仅用于端点明确拒绝原生工具调用的情况。鉴权失败、限流或超时走普通错误路径。
 */
export class ToolUnsupportedError extends LlmStreamError {
  public constructor() {
    super(
      '当前模型不支持工具调用，请在设置中切换到支持函数调用的模型（如 DeepSeek、GPT、Claude、Gemini、Qwen 等）。',
      'TOOLS_UNSUPPORTED'
    );
    this.name = 'ToolUnsupportedError';
  }
}

const matchesUnsupportedToolsText = (message: string): boolean =>
  /\b(?:tools|tool calling|function calling)['"]?\s+(?:is |are )?(?:not supported|unsupported)\b|\b(?:does not support|doesn't support|unsupported parameter:?|unknown parameter:?)\s+['"]?(?:tools|tool calling|function calling)\b(?!\[|\.\w)/i.test(
    message
  );

/**
 * 仅读取有限长度的协议错误信息用于判别能力，不向上层暴露可能含有请求内容的响应正文。
 */
const rejectedTools = async (response: Response): Promise<boolean> => {
  const reader = response.body?.getReader();
  if (!reader) return false;
  const decoder = new TextDecoder();
  let text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (text.length + value.byteLength > 8192) return false;
      text += decoder.decode(value, { stream: true });
    }
    const payload: unknown = JSON.parse(text + decoder.decode());
    if (!isPlainRecord(payload)) return false;
    // Ollama 原生错误格式：{ "error": "registry.ollama.ai/... does not support tools" }
    if (typeof payload.error === 'string') return matchesUnsupportedToolsText(payload.error);
    if (!isPlainRecord(payload.error)) return false;
    const { code, param, message } = payload.error;
    if (code === 'tools_not_supported' || code === 'unsupported_tools') return true;
    if (param && param !== 'tools') return false;
    if (param === 'tools' && (code === 'unsupported_parameter' || code === 'unknown_parameter')) return true;
    return typeof message === 'string' && matchesUnsupportedToolsText(message);
  } catch {
    return false;
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
};

const responseError = (status: number, retryAfter?: string): LlmStreamError => {
  if (status >= 300 && status < 400) {
    return new LlmStreamError(
      '模型接口返回重定向（HTTP ' + status + '），请检查协议并填写最终接口地址。',
      'NETWORK_ERROR'
    );
  }
  if (status === 401 || status === 403) {
    return new LlmStreamError('模型鉴权失败，请检查模型设置中的 API Key。', 'AUTH_ERROR');
  }
  if (status === 429) {
    const seconds = retryAfter?.trim() && Number(retryAfter);
    const wait = retryAfter ? Date.parse(retryAfter) - Date.now() : NaN;
    const retryAfterMs = typeof seconds === 'number' && Number.isFinite(seconds) ? seconds * 1000 : wait;
    return new LlmStreamError(
      '模型请求受到限流，请稍后再试。',
      'RATE_LIMIT',
      true,
      Number.isFinite(retryAfterMs) ? Math.min(2000, Math.max(0, retryAfterMs)) : undefined
    );
  }
  return new LlmStreamError(
    '模型服务返回异常（HTTP ' + status + '）。',
    'NETWORK_ERROR',
    retryableStatuses.has(status)
  );
};

const timeoutMs = (value: number | undefined, fallback: number): number =>
  value !== undefined && Number.isSafeInteger(value) && value > 0 && value <= 2_147_483_647 ? value : fallback;

/**
 * 为每次尝试维护首包与空闲计时器。有效模型事件到达后，后续网络活动才重置空闲计时。
 */
const createStreamDeadline = (signal: AbortSignal, options: LlmStreamOptions) => {
  const controller = new AbortController();
  const abort = () => controller.abort(signal.reason);
  if (signal.aborted) abort();
  else signal.addEventListener('abort', abort, { once: true });

  let started = false;
  let failure: LlmStreamError | undefined;
  const expire = () => {
    failure = new LlmStreamError(started ? '等待模型后续输出超时。' : '等待模型首个数据包超时。', 'TIMEOUT', true);
    controller.abort(failure);
  };

  let timer = setTimeout(expire, timeoutMs(options.firstByteTimeoutMs, DIRECTOR_DEFAULT_FIRST_BYTE_TIMEOUT_MS));
  const resetIdle = () => {
    clearTimeout(timer);
    timer = setTimeout(expire, timeoutMs(options.idleTimeoutMs, DIRECTOR_DEFAULT_STREAM_IDLE_TIMEOUT_MS));
  };
  return {
    signal: controller.signal,
    onBytes() {
      if (started) resetIdle();
    },
    onFirstFrame() {
      started = true;
      resetIdle();
    },
    classify(error: unknown): LlmStreamError {
      if (signal.aborted) return abortError();
      if (failure) return failure;
      if (error instanceof LlmStreamError) return error;
      if (error instanceof SyntaxError) return new LlmStreamError('模型返回了无法读取的数据。', 'NETWORK_ERROR');
      if (error instanceof TypeError)
        return new LlmStreamError('模型连接中断，请检查接口地址与网络状态。', 'NETWORK_ERROR', true);
      return new LlmStreamError('模型调用失败，请稍后再试。', 'UNKNOWN');
    },
    close() {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
    },
  };
};

/**
 * 读取一次模型响应，累积可选用量并将正文中的内联思考分流。
 */
const readCompletion = async (
  response: Response,
  protocol: ReturnType<typeof buildLlmRequest>['protocol'],
  callbacks: LlmStreamCallbacks,
  { onBytes, onFirstFrame, signal }: ReturnType<typeof createStreamDeadline>,
  nativeTools: boolean
): Promise<ChatStreamResult> => {
  if (!response.body) throw new LlmStreamError('模型响应体为空。', 'NETWORK_ERROR', true);
  const reader = nativeTools ? createProtocolCallReader(protocol) : undefined;
  let text = '';
  let reasoning = '';
  let finishReason: LlmFinishReason = 'unknown';
  let usage: LlmTokenUsage | undefined;
  let received = false;
  let completed = false;
  const onReasoning = (chunk: string): void => {
    reasoning += chunk;
    callbacks.onReasoningDelta?.(chunk);
  };
  const splitter = createThinkSplitter(onReasoning, (chunk) => {
    text += chunk;
    callbacks.onTextDelta(chunk);
  });

  const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
  for await (const frame of readModelFrames(response.body, contentType, protocol === 'ollama', onBytes)) {
    signal.throwIfAborted();
    const payload = frame.trim();
    if (!payload || payload.toLowerCase() === 'ping') continue;
    if (payload === '[DONE]') {
      completed = true;
      break;
    }
    const raw: unknown = JSON.parse(payload);
    const event = normalizeModelEvent(protocol, raw);
    if (event.errorStatus) throw responseError(event.errorStatus);
    const hasCalls = reader?.push(raw);
    if (
      !received &&
      (hasCalls || event.reasoning || event.text || event.usage || event.finishReason || event.terminal)
    ) {
      received = true;
      onFirstFrame();
    }
    if (event.reasoning) onReasoning(event.reasoning);
    if (event.text) splitter.push(event.text);
    if (event.finishReason) finishReason = event.finishReason;
    if (event.usage) usage = { ...usage, ...event.usage };
    if (event.finishReason || event.terminal) completed = true;
    if (event.terminal) break;
  }

  signal.throwIfAborted();
  if (!received) throw new LlmStreamError('模型未返回有效的数据包。', 'NETWORK_ERROR', true);
  if (!completed && !contentType.includes('application/json'))
    throw new LlmStreamError('模型连接在返回完成标记前中断，请重试。', 'NETWORK_ERROR', true);
  splitter.finish();
  signal.throwIfAborted();
  if (
    usage &&
    usage.totalTokens === undefined &&
    usage.promptTokens !== undefined &&
    usage.completionTokens !== undefined
  ) {
    usage.totalTokens = usage.promptTokens + usage.completionTokens;
  }
  return { text, reasoning, finishReason, ...(usage ? { usage } : {}), ...reader?.finish() };
};

/**
 * 用原生 fetch 读取模型流（全协议均原生支持 Tool Calling）。仅在尚未发出正文或思考分片时对瞬时失败退避重试。
 */
export const streamLlmCompletion = async (
  credentials: ResolvedModelCredentials,
  messages: readonly ChatWireMessage[],
  callbacks: LlmStreamCallbacks,
  signal: AbortSignal,
  options: ChatStreamOptions = {}
): Promise<ChatStreamResult> => {
  if (signal.aborted) throw abortError();

  let request: ReturnType<typeof buildLlmRequest>;
  try {
    request = buildLlmRequest(credentials, messages, options);
  } catch {
    throw new LlmStreamError('模型接口地址无效。', 'NETWORK_ERROR');
  }

  const nativeTools = Boolean(options.tools?.length);
  const maxRetries = options.maxRetries === undefined || options.maxRetries >= 1 ? 1 : 0;
  let emitted = false;
  const forward: LlmStreamCallbacks = {
    onTextDelta: (chunk) => {
      emitted = true;
      callbacks.onTextDelta(chunk);
    },
    onReasoningDelta: (chunk) => {
      emitted = true;
      callbacks.onReasoningDelta?.(chunk);
    },
  };

  for (let attempt = 0; ; attempt += 1) {
    const deadline = createStreamDeadline(signal, options);
    let retryWait: number;
    try {
      const response = await fetch(request.endpoint, {
        method: 'POST',
        headers: request.headers,
        body: JSON.stringify(request.body),
        signal: deadline.signal,
        redirect: 'manual',
      });
      if (!response.ok) {
        if (nativeTools && (response.status === 400 || response.status === 422) && (await rejectedTools(response))) {
          throw new ToolUnsupportedError();
        }
        await response.body?.cancel().catch(() => {});
        throw responseError(response.status, response.headers.get('retry-after') ?? undefined);
      }
      return await readCompletion(response, request.protocol, forward, deadline, nativeTools);
    } catch (cause) {
      const error = deadline.classify(cause);
      if (emitted || !error.retryable || error.code === 'TIMEOUT' || attempt >= maxRetries) throw error;
      retryWait = error.retryAfterMs ?? 200;
    } finally {
      deadline.close();
    }
    try {
      await delay(retryWait, undefined, { signal });
    } catch {
      throw abortError();
    }
  }
};
