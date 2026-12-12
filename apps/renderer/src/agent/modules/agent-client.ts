import { IPC_CHANNELS, PORT_BRIDGE_TAG } from '@prismreel/shared';
import type {
  AgentClientMessage,
  AgentServerMessage,
  ExecuteDirectorTools,
  PortBridgeWindowMessage,
  StudioReflectRequest,
  StudioTaskRequest,
  StudioTurnRequest,
  StudioTaskResult,
  StudioTurnResult,
} from '@prismreel/shared';

import { getElectronApi, toIpcPayload } from '@/utils';
import type { AgentStreamEvent } from '@/types';

let connecting: Promise<MessagePort> | undefined;

/**
 * 只有网关确认尚未执行且不支持工具的请求才能回到原协议。
 */
export class UnsupportedToolsError extends Error {}

/**
 * 离开工程时释放工作进程内的模型会话，不为清理动作另建连接。
 */
export const closeToolSession = (toolSessionId: string): void => {
  void connecting
    ?.then((port) => {
      port.postMessage({ type: 'close-tool-session', toolSessionId } satisfies AgentClientMessage);
    })
    .catch(() => {
      // 断开时由工作进程负责销毁会话。
    });
};

/**
 * 启动并复用本窗口的导演端口。模型凭据由主进程持有。
 */
const connect = (): Promise<MessagePort> => {
  if (connecting) return connecting;
  const api = getElectronApi()?.agent;
  if (!api) return Promise.reject(new Error('请在桌面端配置模型后使用 AI 导演。'));
  const promise = new Promise<MessagePort>((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      window.removeEventListener('message', accept);
    };
    const fail = (reason: unknown) => {
      cleanup();
      reject(reason);
    };
    const accept = ({ source, data, ports }: MessageEvent<Partial<PortBridgeWindowMessage> | null>) => {
      if (source !== window || data?.tag !== PORT_BRIDGE_TAG || data.channel !== IPC_CHANNELS.AGENT_PORT || !ports[0])
        return;
      cleanup();
      const port = ports[0];
      port.addEventListener(
        'close',
        () => {
          if (connecting === promise) connecting = undefined;
        },
        { once: true }
      );
      port.start();
      resolve(port);
    };
    const timer = window.setTimeout(() => fail(new Error('连接 AI 导演超时。')), 8000);
    window.addEventListener('message', accept);
    void api.connect().then((ok) => {
      if (!ok?.connected) fail(new Error('AI 导演进程无法启动。'));
    }, fail);
  });
  connecting = promise;
  void promise.catch(() => {
    if (connecting === promise) connecting = undefined;
  });
  return promise;
};

/**
 * 按请求编号转交流事件，并在取消、断开、完成或超时时统一释放监听。
 */
const request = async (
  input: StudioTurnRequest | StudioReflectRequest | StudioTaskRequest,
  signal: AbortSignal,
  onEvent: (event: AgentStreamEvent) => void,
  execute?: ExecuteDirectorTools
): Promise<StudioTurnResult | StudioTaskResult> => {
  const pending = connect();
  const port = await pending;
  const discard = () => {
    if (connecting === pending) connecting = undefined;
    port.close();
  };
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    let settled = false;
    let executing = false;
    let dispatched = false;
    const cleanup = () => {
      settled = true;
      clearTimeout(timer);
      port.removeEventListener('message', onMessage);
      port.removeEventListener('close', onClose);
      port.removeEventListener('messageerror', onClose);
      signal.removeEventListener('abort', onAbort);
    };
    const fail = (error: unknown) => {
      cleanup();
      reject(error);
    };
    const cancel = () => {
      try {
        port.postMessage({ type: 'cancel', requestId: input.requestId } satisfies AgentClientMessage);
      } catch {
        /* 端口断开时无需发送取消消息。 */
      }
    };
    const onAbort = () => {
      cancel();
      fail(signal.reason);
    };
    const onClose = () => {
      discard();
      fail(new Error('AI 导演连接中断，请重试。'));
    };
    const onMessage = ({ data }: MessageEvent<AgentServerMessage>) => {
      if (!data || typeof data !== 'object' || !('requestId' in data) || data.requestId !== input.requestId) return;
      switch (data.type) {
        case 'tool-call-request': {
          const { calls, requestId } = data;
          if (!execute || executing || !Array.isArray(calls) || !calls.length) {
            cancel();
            fail(new Error('导演返回了重复或意外的工具调用。'));
            return;
          }
          executing = true;
          dispatched = true;
          void Promise.resolve()
            .then(() => execute(calls))
            .then((results) => {
              if (settled) return;
              executing = false;
              // 观察结果可能引用响应式场景的嵌套字段，MessagePort 不能直接克隆 Vue 代理。
              port.postMessage({
                type: 'tool-call-result',
                requestId,
                results: toIpcPayload(results),
              } satisfies AgentClientMessage);
            })
            .catch((error: unknown) => {
              if (settled) return;
              cancel();
              fail(error);
            });
          break;
        }
        case 'turn-result':
        case 'task-result':
          cleanup();
          resolve(data);
          break;
        case 'error':
          fail(
            data.code === 'TOOLS_UNSUPPORTED' && !dispatched
              ? new UnsupportedToolsError(data.message)
              : new Error(data.message)
          );
          break;
        case 'done':
          fail(new Error(data.aborted ? '本轮已取消。' : '模型未返回回合结果。'));
          break;
        case 'status':
        case 'reasoning-delta':
        case 'text-delta':
          onEvent(data);
          break;
      }
    };
    const timer = window.setTimeout(() => {
      cancel();
      fail(new Error('模型请求超时。'));
    }, 240_000);
    port.addEventListener('message', onMessage);
    port.addEventListener('close', onClose);
    port.addEventListener('messageerror', onClose);
    signal.addEventListener('abort', onAbort, { once: true });
    try {
      port.postMessage(input);
    } catch (error) {
      discard();
      fail(error);
    }
  });
};

/**
 * 执行单轮对话或已授权的定点反思。
 */
export const requestTurn = async (
  input: StudioTurnRequest | StudioReflectRequest,
  signal: AbortSignal,
  onEvent: (event: AgentStreamEvent) => void,
  execute?: ExecuteDirectorTools
): Promise<StudioTurnResult> => {
  const result = await request(input, signal, onEvent, execute);
  if (result.type !== 'turn-result') throw new Error('收到意外的导演消息。');
  return result;
};

/**
 * 复用导演端口执行独立的结构化任务。调用方按工坊契约校验返回载荷。
 */
export const requestTask = async (
  input: StudioTaskRequest,
  signal: AbortSignal,
  onEvent: (event: AgentStreamEvent) => void
): Promise<StudioTaskResult> => {
  const result = await request(input, signal, onEvent);
  if (result.type !== 'task-result' || result.taskType !== input.taskType || result.studioId !== input.studioId)
    throw new Error('收到意外的导演任务结果。');
  return result;
};
