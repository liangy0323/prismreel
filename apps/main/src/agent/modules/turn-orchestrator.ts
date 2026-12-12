import { DIRECTOR_ACTIONS_FENCE } from '@prismreel/shared';
import type {
  DirectorArtifactBlock,
  DirectorErrorCode,
  StudioReflectRequest,
  StudioTaskRequest,
  StudioTaskResult,
  StudioTurnRequest,
  StudioTurnResult,
} from '@prismreel/shared';

import { createDirectorFenceReader } from './director-fences';
import { parseDirectorOutput } from './director-parser';
import { isNonBlankString, isPlainRecord } from './director-values';
import { LlmStreamError, streamLlmCompletion } from './llm-stream';
import { buildDirectorReflectMessages, buildDirectorTurnMessages } from './prompt-builder';
import { studioRegistry, type StudioDirectorRegistry } from './studio-registry';
import { isStudioRequest } from './studio-request';
import type {
  AgentMessagePort,
  AgentStudioContext,
  DirectorToolChannel,
  LlmStreamOptions,
  LlmStreamResult,
  ReportDirectorStage,
  ResolvedModelCredentials,
  SendDirectorEvent,
  StreamLlm,
  StudioDirectorDefinition,
  StudioRequest,
  StudioTaskDefinition,
  TurnOrchestrator,
} from '@/types';

const messages = {
  INVALID_REQUEST: '导演请求参数不合法，或已超出反思次数上限。',
  UNKNOWN_STUDIO: '当前工坊尚未注册导演。',
  UNKNOWN_TASK: '当前工坊未注册此任务。',
  NO_MODEL: '未找到可用的模型配置，请先配置模型。',
  UNKNOWN: '处理导演请求时发生错误。',
} satisfies Partial<Record<DirectorErrorCode, string>>;

/**
 * 即使工坊处理器暂时未返回，也能在收到取消时立即收口本次请求。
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
 * 创建可在纯 Node 中运行的编排器。依赖可注入以复用网关并离线验证消息序列。
 */
export const createTurnOrchestrator = ({
  registry = studioRegistry,
  streamLlm = streamLlmCompletion,
  toolChannel,
  now = Date.now,
}: {
  registry?: StudioDirectorRegistry;
  streamLlm?: StreamLlm;
  toolChannel?: DirectorToolChannel;
  now?: () => number;
} = {}): TurnOrchestrator => {
  const runTurn = async (
    request: StudioTurnRequest | StudioReflectRequest,
    definition: StudioDirectorDefinition,
    credentials: ResolvedModelCredentials,
    signal: AbortSignal,
    send: SendDirectorEvent,
    status: ReportDirectorStage,
    startedAt: number
  ): Promise<StudioTurnResult> => {
    if (request.type === 'studio-turn' && request.toolSessionId) {
      if (!toolChannel) throw new LlmStreamError('本工坊还未启用原生工具。', 'TOOLS_UNSUPPORTED');
      status('thinking', '正在构思舞台。');
      return toolChannel.run(request, credentials, signal, send);
    }
    const studio = { ...definition, ...definition.configureTurn?.(request.context ?? {}) };
    const reflecting = request.type === 'studio-reflect';
    status(reflecting ? 'reflecting' : 'thinking', reflecting ? '正在修正宿主拒绝的内容。' : '正在构思本轮回复。');

    const visible = request.options?.streamProse ?? !reflecting;
    const blocks: DirectorArtifactBlock[] = [];
    let prose = '';
    let streamingProse = false;
    // 始终拦截工坊的全部代码围栏，避免模型返回本轮未要求的代码时将其显示为聊天正文。
    const reader = createDirectorFenceReader(
      [{ name: DIRECTOR_ACTIONS_FENCE, stage: 'planning-actions' }, ...(definition.artifactFences ?? [])],
      {
        prose: (chunk) => {
          prose += chunk;
          if (!visible) return;
          if (!streamingProse && chunk.trim()) {
            streamingProse = true;
            status('streaming-prose', '正在生成回复正文。');
          }
          send({ type: 'text-delta', requestId: request.requestId, chunk });
        },
        start: (rule) => {
          const stage = rule.stage ?? 'authoring-artifact';
          streamingProse = stage === 'streaming-prose';
          status(stage, stage === 'planning-actions' ? '正在编排工具动作。' : '正在生成产物。');
        },
        block: (block) => blocks.push(block),
      }
    );
    const prompt = reflecting
      ? buildDirectorReflectMessages(studio, request)
      : buildDirectorTurnMessages(studio, request);
    const options: LlmStreamOptions = {
      temperature: request.options?.temperature ?? (reflecting ? 0.25 : undefined),
      maxTokens: request.options?.maxTokens,
    };
    const { finishReason, usage } = await streamLlm(
      credentials,
      prompt,
      {
        onTextDelta: (chunk) => {
          if (!signal.aborted) reader.push(chunk);
        },
        onReasoningDelta: (chunk) => {
          if (visible) send({ type: 'reasoning-delta', requestId: request.requestId, chunk });
        },
      },
      signal,
      options
    );

    if (finishReason === 'aborted') throw new LlmStreamError('已取消本次生成。', 'ABORTED');
    signal.throwIfAborted();
    reader.finish();
    if (blocks.length) status('validating', '正在校验导演输出。');
    const output = parseDirectorOutput(prose, blocks, studio.tools ?? {}, {
      validateArtifact: studio.validateArtifact,
      repairDiagnostics: reflecting ? request.diagnostics : undefined,
      finishReason,
    });
    return {
      type: 'turn-result',
      requestId: request.requestId,
      studioId: request.studioId,
      mode: reflecting ? 'reflect' : 'turn',
      modelName: credentials.name,
      output,
      finishReason,
      usage,
      durationMs: Math.max(0, now() - startedAt),
    };
  };

  const runTask = async (
    request: StudioTaskRequest,
    task: StudioTaskDefinition,
    credentials: ResolvedModelCredentials,
    signal: AbortSignal,
    status: ReportDirectorStage,
    startedAt: number
  ): Promise<StudioTaskResult> => {
    status('running-task', '正在执行工坊任务。');
    let completion: LlmStreamResult | undefined;
    const payload = await task.run(request.payload ?? {}, {
      signal,
      modelName: credentials.name,
      options: request.options,
      streamLlm: async (prompt, callbacks = { onTextDelta: () => {} }, overrides = {}) => {
        signal.throwIfAborted();
        const result = await streamLlm(credentials, prompt, callbacks, signal, {
          temperature: request.options?.temperature,
          maxTokens: request.options?.maxTokens,
          ...overrides,
        });
        if (result.finishReason === 'aborted') throw new LlmStreamError('已取消本次生成。', 'ABORTED');
        completion = result;
        return result;
      },
    });
    return {
      type: 'task-result',
      requestId: request.requestId,
      studioId: request.studioId,
      taskType: request.taskType,
      modelName: credentials.name,
      payload,
      finishReason: completion?.finishReason,
      usage: completion?.usage,
      durationMs: Math.max(0, now() - startedAt),
    };
  };

  const run = async (
    port: Pick<AgentMessagePort, 'postMessage'>,
    raw: unknown,
    context: AgentStudioContext,
    type: StudioRequest['type']
  ): Promise<void> => {
    if (!isStudioRequest(raw) || raw.type !== type) {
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
      const startedAt = now();
      const studio = registry.getStudio(studioId);
      if (!studio) throw new LlmStreamError(messages.UNKNOWN_STUDIO, 'UNKNOWN_STUDIO');

      const task =
        request.type === 'studio-task' && studio.tasks && Object.hasOwn(studio.tasks, request.taskType)
          ? studio.tasks[request.taskType]
          : undefined;
      if (request.type === 'studio-task' && !task) throw new LlmStreamError(messages.UNKNOWN_TASK, 'UNKNOWN_TASK');

      const credentials = await waitForResult(signal, () => context.requestModelCredentials(request.modelId, signal));
      if (!credentials) throw new LlmStreamError(messages.NO_MODEL, 'NO_MODEL');
      const status: ReportDirectorStage = (stage, message) =>
        send({
          type: 'status',
          requestId,
          stage,
          message,
          modelName: credentials.name,
          ...(request.type === 'studio-reflect' ? { attempt: request.attempt } : {}),
        });
      const result = await waitForResult<StudioTurnResult | StudioTaskResult>(signal, () =>
        request.type === 'studio-task'
          ? runTask(request, task!, credentials, signal, status, startedAt)
          : runTurn(request, studio, credentials, signal, send, status, startedAt)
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

  return {
    handleStudioTurn: (port: Pick<AgentMessagePort, 'postMessage'>, raw: unknown, context: AgentStudioContext) =>
      run(port, raw, context, 'studio-turn'),
    handleStudioReflect: (port: Pick<AgentMessagePort, 'postMessage'>, raw: unknown, context: AgentStudioContext) =>
      run(port, raw, context, 'studio-reflect'),
    handleStudioTask: (port: Pick<AgentMessagePort, 'postMessage'>, raw: unknown, context: AgentStudioContext) =>
      run(port, raw, context, 'studio-task'),
  };
};
