import { IPC_CHANNELS, PORT_BRIDGE_TAG } from '@prismreel/shared';
import type {
  AgentClientMessage,
  AgentServerMessage,
  PortBridgeWindowMessage,
  StudioReflectRequest,
  StudioTaskRequest,
  StudioTurnRequest,
  StudioTaskResult,
  StudioTurnResult,
} from '@prismreel/shared';

import { getElectronApi } from '@/utils';

let connecting: Promise<MessagePort> | undefined;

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

export type AgentStreamEvent = Extract<AgentServerMessage, { type: 'status' | 'reasoning-delta' | 'text-delta' }>;

/**
 * 按请求编号转交流事件，并在取消、断开、完成或超时时统一释放监听。
 */
const request = async (
  input: StudioTurnRequest | StudioReflectRequest | StudioTaskRequest,
  signal: AbortSignal,
  onEvent: (event: AgentStreamEvent) => void
): Promise<StudioTurnResult | StudioTaskResult> => {
  const pending = connect();
  const port = await pending;
  const discard = () => {
    if (connecting === pending) connecting = undefined;
    port.close();
  };
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const cleanup = () => {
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
        case 'turn-result':
        case 'task-result':
          cleanup();
          resolve(data);
          break;
        case 'error':
          fail(new Error(data.message));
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
      discard();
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
  onEvent: (event: AgentStreamEvent) => void
): Promise<StudioTurnResult> => {
  const result = await request(input, signal, onEvent);
  if (result.type !== 'turn-result') throw new Error('收到意外的导演消息。');
  return result;
};
