import type { DirectorSessionCall, DirectorToolResult } from '@prismreel/shared';

import type { DirectorToolChannel, ToolSession } from '@/types';

import { isPlainRecord } from './director-values';
import { LlmStreamError } from './llm-stream';
import { ToolUnsupportedError } from './tool-session';

const matchesCalls = (calls: DirectorSessionCall[], results: unknown): results is DirectorToolResult[] =>
  Array.isArray(results) &&
  results.length === calls.length &&
  results.every(
    (row: unknown, index) =>
      isPlainRecord(row) &&
      row.callId === calls[index]?.callId &&
      typeof row.ok === 'boolean' &&
      typeof row.summary === 'string' &&
      (row.error === undefined || typeof row.error === 'string') &&
      (row.data === undefined || isPlainRecord(row.data))
  );

/**
 * 单个制作台端口的统一原生工具通道。支持全协议与多工坊按 studioId 创建会话。
 * 凭据由本次请求传入，会话只保留模型身份与协议历史。端口失效时终止等待。
 */
export const createToolChannel = (
  createSessionForStudio: (studioId: string) => ToolSession | undefined
): DirectorToolChannel => {
  let session: ToolSession | undefined;
  let sessionId: string | undefined;
  let activeStudioId: string | undefined;
  let modelKey: string | undefined;
  let active: AbortController | undefined;
  let pending: DirectorToolChannel['receive'] | undefined;

  const close = (id?: string) => {
    if (id !== undefined && id !== sessionId) return;
    active?.abort();
    session?.reset();
    session = undefined;
    active = undefined;
    sessionId = undefined;
    activeStudioId = undefined;
    modelKey = undefined;
    pending = undefined;
  };

  return {
    close,
    receive: (requestId, results) => pending?.(requestId, results),
    run: async (request, credentials, outerSignal, send, runtime) => {
      outerSignal.throwIfAborted();
      const { requestId, toolSessionId, studioId } = request;
      if (!toolSessionId) {
        close();
        throw new LlmStreamError('缺少工具会话编号。', 'INVALID_REQUEST');
      }
      const key = JSON.stringify([credentials.id, credentials.provider, credentials.baseUrl, credentials.modelId]);
      if (toolSessionId !== sessionId || studioId !== activeStudioId || key !== modelKey || active) {
        close();
        sessionId = toolSessionId;
        activeStudioId = studioId;
        modelKey = key;
      }
      if (!session) {
        const created = createSessionForStudio(studioId);
        if (!created) throw new LlmStreamError('当前工坊尚未注册导演。', 'UNKNOWN_STUDIO');
        session = created;
      }
      const controller = new AbortController();
      active = controller;
      const signal = AbortSignal.any([outerSignal, controller.signal]);
      const start = Date.now();

      const execute = (calls: DirectorSessionCall[]) =>
        new Promise<DirectorToolResult[]>((resolve, reject) => {
          signal.throwIfAborted();
          if (pending || !calls.length || new Set(calls.map(({ callId }) => callId)).size !== calls.length)
            throw new LlmStreamError('导演工具调用顺序异常。', 'INVALID_REQUEST');
          const cleanup = () => {
            clearTimeout(timer);
            signal.removeEventListener('abort', abort);
            pending = undefined;
          };
          const abort = () => {
            cleanup();
            reject(signal.reason);
          };
          const timer = setTimeout(() => {
            cleanup();
            reject(new LlmStreamError('等待舞台工具执行超时。', 'TIMEOUT'));
          }, 30_000);
          signal.addEventListener('abort', abort, { once: true });
          pending = (id, results) => {
            if (id !== requestId) return;
            cleanup();
            if (!matchesCalls(calls, results))
              reject(new LlmStreamError('舞台工具结果未匹配原调用。', 'INVALID_REQUEST'));
            else resolve(results);
          };
          try {
            send({ type: 'tool-call-request', requestId, calls });
          } catch (error) {
            cleanup();
            reject(error);
          }
        });

      try {
        const result = await session.run(request, credentials, signal, execute, {
          webSearch: runtime?.webSearch,
          onProgress: (stage, step) => {
            send({
              type: 'status',
              requestId,
              stage,
              modelName: credentials.name,
              message:
                stage === 'streaming-prose'
                  ? '正在整理导演说明…'
                  : step === 1
                    ? '正在分析画面与创作要求…'
                    : '正在核对第 ' + (step - 1) + ' 轮工具结果…',
            });
          },
          onStatus: (stage, message) => {
            send({
              type: 'status',
              requestId,
              stage,
              modelName: credentials.name,
              message,
            });
          },
          onToolTrace: (trace) => {
            send({
              type: 'tool-trace',
              requestId,
              ...trace,
            });
          },
          onReasoningDelta: (chunk) => {
            send({ type: 'reasoning-delta', requestId, chunk });
          },
        });
        signal.throwIfAborted();
        return {
          type: 'turn-result',
          requestId,
          studioId,
          output: { replyText: result.text },
          modelName: credentials.name,
          durationMs: Date.now() - start,
          usage: result.usage,
          finishReason: 'stop',
        };
      } catch (error) {
        if (active === controller) close();
        if (error instanceof ToolUnsupportedError) {
          throw new LlmStreamError(error.message, 'TOOLS_UNSUPPORTED');
        }
        throw error;
      } finally {
        if (active === controller) active = undefined;
      }
    },
  };
};
