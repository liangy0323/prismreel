import { IPC_CHANNELS, PORT_BRIDGE_TAG } from '@prismreel/shared';
import type {
  AgentClientMessage,
  AgentServerMessage,
  DirectorErrorCode,
  ExecuteDirectorTools,
  PortBridgeWindowMessage,
  StudioTurnRequest,
  StudioTurnResult,
} from '@prismreel/shared';

import type { AgentStreamEvent } from '@/types';
import { getElectronApi, toIpcPayload } from '@/utils';

let connecting: Promise<MessagePort> | undefined;

/**
 * 导演跨进程错误，携带结构化错误码供制作台区分“模型不支持工具”、“达到上限”与网络异常。
 */
export class DirectorClientError extends Error {
  public constructor(
    message: string,
    public readonly code: DirectorErrorCode
  ) {
    super(message);
    this.name = 'DirectorClientError';
  }
}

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
 * 执行单轨原生工具会话回合：经 MessagePort 双向转发工具请求与流式进度/思考事件。
 */
export const requestTurn = async (
  input: StudioTurnRequest,
  signal: AbortSignal,
  onEvent: (event: AgentStreamEvent) => void,
  execute: ExecuteDirectorTools
): Promise<StudioTurnResult> => {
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
      fail(new DirectorClientError('AI 导演连接中断，请重试。', 'NETWORK_ERROR'));
    };
    const onMessage = ({ data }: MessageEvent<AgentServerMessage>) => {
      if (!data || typeof data !== 'object' || !('requestId' in data) || data.requestId !== input.requestId) return;
      switch (data.type) {
        case 'tool-call-request': {
          const { calls, requestId } = data;
          if (executing || !Array.isArray(calls) || !calls.length) {
            cancel();
            fail(new DirectorClientError('导演返回了重复或意外的工具调用。', 'INVALID_REQUEST'));
            return;
          }
          executing = true;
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
          cleanup();
          resolve(data);
          break;
        case 'error':
          fail(new DirectorClientError(data.message, data.code));
          break;
        case 'done':
          fail(
            new DirectorClientError(
              data.aborted ? '本轮已取消。' : '模型未返回回合结果。',
              data.aborted ? 'ABORTED' : 'NETWORK_ERROR'
            )
          );
          break;
        case 'status':
        case 'tool-trace':
        case 'reasoning-delta':
        case 'text-delta':
          onEvent(data);
          break;
      }
    };
    const timer = window.setTimeout(() => {
      cancel();
      fail(new DirectorClientError('模型请求超时。', 'TIMEOUT'));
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
