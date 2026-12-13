import type { DirectorErrorCode, StudioTurnResult } from '@prismreel/shared';

import type {
  AgentMessagePort,
  AgentStudioContext,
  DirectorToolChannel,
  SendDirectorEvent,
  TurnOrchestrator,
} from '@/types';

import { isNonBlankString, isPlainRecord } from './director-values';
import { LlmStreamError } from './llm-stream';
import { studioRegistry, type StudioDirectorRegistry } from './studio-registry';
import { isStudioRequest } from './studio-request';

const messages = {
  INVALID_REQUEST: '导演请求参数不合法。',
  UNKNOWN_STUDIO: '当前工坊尚未注册导演。',
  NO_MODEL: '未找到可用的模型配置，请先配置模型。',
  UNKNOWN: '处理导演请求时发生错误。',
} satisfies Partial<Record<DirectorErrorCode, string>>;

/**
 * 即使异步处理器尚未返回，也能在收到取消时立即收口本次请求。
 */
const waitForResult = <T>(signal: AbortSignal, work: () => T | Promise<T>): Promise<T> => {
  let abort: () => void;
  const result = new Promise<T>((resolve, reject) => {
    abort = () => reject(signal.reason);
    if (signal.aborted) {
      abort();
      return;
    }
    signal.addEventListener('abort', abort, { once: true });
    void Promise.resolve()
      .then(() => {
        signal.throwIfAborted();
        return work();
      })
      .then(resolve, reject);
  });
  return result.finally(() => signal.removeEventListener('abort', abort));
};

/**
 * 创建纯 Node 单轨编排器：校验请求 → 解析凭据 → 交给原生 ToolChannel 执行闭环。
 */
export const createTurnOrchestrator = ({
  registry = studioRegistry,
  toolChannel,
}: {
  registry?: StudioDirectorRegistry;
  toolChannel: DirectorToolChannel;
}): TurnOrchestrator => {
  const handleStudioTurn = async (
    port: Pick<AgentMessagePort, 'postMessage'>,
    raw: unknown,
    context: AgentStudioContext
  ): Promise<void> => {
    if (!isStudioRequest(raw)) {
      const requestId = isPlainRecord(raw) && isNonBlankString(raw.requestId) ? raw.requestId : undefined;
      port.postMessage({ type: 'error', requestId, code: 'INVALID_REQUEST', message: messages.INVALID_REQUEST });
      return;
    }
    const request = raw;
    const { requestId, studioId } = request;
    const controller = context.startRequest(requestId);
    const { signal } = controller;
    const isCurrent = () => context.isCurrentRequest(requestId, controller);
    const send: SendDirectorEvent = (message) => {
      if (isCurrent() && !signal.aborted) port.postMessage(message);
    };
    try {
      const studio = registry.getStudio(studioId);
      if (!studio) throw new LlmStreamError(messages.UNKNOWN_STUDIO, 'UNKNOWN_STUDIO');

      const credentials = await waitForResult(signal, () => context.requestModelCredentials(request.modelId, signal));
      if (!credentials) throw new LlmStreamError(messages.NO_MODEL, 'NO_MODEL');

      send({
        type: 'status',
        requestId,
        stage: 'thinking',
        message: '正在构思舞台…',
        modelName: credentials.name,
      });

      const webSearch =
        context.isWebSearchEnabled?.() && context.requestWebSearch
          ? (query: string, scope: 'general' | 'music', abortSignal: AbortSignal) =>
              context.requestWebSearch!(query, scope, abortSignal)
          : undefined;

      const result = await waitForResult<StudioTurnResult>(signal, () =>
        toolChannel.run(request, credentials, signal, send, webSearch ? { webSearch } : undefined)
      );
      signal.throwIfAborted();
      send(result);
      send({ type: 'done', requestId });
    } catch (error) {
      if (!isCurrent()) return;
      if (
        signal.aborted ||
        (error instanceof Error && error.name === 'AbortError') ||
        (error instanceof LlmStreamError && error.code === 'ABORTED')
      ) {
        port.postMessage({ type: 'done', requestId, aborted: true });
      } else if (error instanceof LlmStreamError) {
        send({ type: 'error', requestId, code: error.code, message: error.message, retryable: error.retryable });
      } else {
        send({ type: 'error', requestId, code: 'UNKNOWN', message: messages.UNKNOWN });
      }
    } finally {
      context.finishRequest(requestId, controller);
      controller.abort();
    }
  };

  return { handleStudioTurn };
};
