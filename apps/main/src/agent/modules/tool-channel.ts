import type { DirectorSessionCall, DirectorToolResult } from '@prismreel/shared';

import type { DirectorToolChannel, ToolSession } from '@/types';
import { isPlainRecord } from './director-values';
import { buildLlmRequest } from './llm-provider';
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
 * 一个制作台一次只执行一个回合，每次响应的一组调用按序交给同一个草稿。
 * 凭据由本次请求传入，会话只保留模型身份与协议历史。端口失效时终止等待。
 */
export const createToolChannel = (studioId: string, createSession: () => ToolSession): DirectorToolChannel => {
  let session: ToolSession | undefined;
  let sessionId: string | undefined;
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
    modelKey = undefined;
    pending = undefined;
  };

  return {
    close,
    receive: (requestId, results) => pending?.(requestId, results),
    run: async (request, credentials, outerSignal, send) => {
      outerSignal.throwIfAborted();
      const { requestId, toolSessionId } = request;
      if (
        !toolSessionId ||
        request.studioId !== studioId ||
        buildLlmRequest(credentials, [], {}).protocol !== 'openai'
      ) {
        close();
        throw new LlmStreamError('该工坊或模型协议尚不支持原生工具。', 'TOOLS_UNSUPPORTED');
      }
      const key = JSON.stringify([credentials.id, credentials.provider, credentials.baseUrl, credentials.modelId]);
      if (toolSessionId !== sessionId || key !== modelKey || active) {
        close();
        sessionId = toolSessionId;
        modelKey = key;
      }
      session ??= createSession();
      const controller = new AbortController();
      active = controller;
      const signal = AbortSignal.any([outerSignal, controller.signal]);
      const start = Date.now();
      let dispatched = false;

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
          dispatched = true;
          try {
            send({ type: 'tool-call-request', requestId, calls });
          } catch (error) {
            cleanup();
            reject(error);
          }
        });
      try {
        const result = await session.run(request, credentials, signal, execute, (stage, step) => {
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
        });
        signal.throwIfAborted();
        return {
          type: 'turn-result',
          requestId,
          studioId,
          mode: 'turn',
          output: { actions: [], replyText: result.text },
          modelName: credentials.name,
          durationMs: Date.now() - start,
          usage: result.usage,
          finishReason: 'stop',
        };
      } catch (error) {
        if (active === controller) close();
        if (!dispatched && error instanceof ToolUnsupportedError)
          throw new LlmStreamError('模型明确拒绝了原生工具。', 'TOOLS_UNSUPPORTED');
        throw error;
      } finally {
        if (active === controller) active = undefined;
      }
    },
  };
};
