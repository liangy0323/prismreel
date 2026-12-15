import type { ThreeSandboxRequest, ThreeSandboxResponse } from '@prismreel/shared';

import type { ThreeSandboxDirectHandler, ThreeSandboxPortConnector } from '@/types';

let portConnector: ThreeSandboxPortConnector | null = null;
let directHandler: ThreeSandboxDirectHandler | null = null;
let activePort: MessagePort | null = null;
let connectingPromise: Promise<MessagePort> | null = null;
let nextRequestId = 1;

const pending = new Map<
  number,
  {
    resolve: (res: ThreeSandboxResponse) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }
>();

const rejectAllPending = (reason: string): void => {
  for (const [id, job] of pending.entries()) {
    clearTimeout(job.timer);
    pending.delete(id);
    job.reject(new Error(reason));
  }
};

const bindPort = (port: MessagePort): void => {
  if (activePort && activePort !== port) {
    try {
      activePort.close();
    } catch {
      // 忽略旧端口关闭异常
    }
  }
  activePort = port;
  port.onmessage = (event: MessageEvent) => {
    const response = event.data as ThreeSandboxResponse | undefined;
    if (!response || typeof response.id !== 'number') return;
    const job = pending.get(response.id);
    if (!job) return;
    clearTimeout(job.timer);
    pending.delete(response.id);
    job.resolve(response);
  };
  port.onmessageerror = () => {
    rejectAllPending('3D 沙箱消息通道序列化异常。');
  };
  port.start();
};

/**
 * 注册桌面宿主提供的隔离 3D 沙箱 MessagePort 连接器（由视图层注入，引擎层保持零 Electron 依赖）。
 */
export const registerThreeSandboxConnector = (connector: ThreeSandboxPortConnector | null): void => {
  portConnector = connector;
  if (!connector && activePort) {
    try {
      activePort.close();
    } catch {
      // 忽略关闭异常
    }
    activePort = null;
  }
};

/**
 * 注册直连沙箱处理器（供单元测试或离屏无端口测试注入）。
 */
export const registerThreeSandboxDirectHandler = (handler: ThreeSandboxDirectHandler | null): void => {
  directHandler = handler;
};

const ensureConnectedPort = async (): Promise<MessagePort> => {
  if (activePort) return activePort;
  if (!portConnector) {
    throw new Error('当前运行环境未连接隔离 3D 沙箱（请确认桌面端 3D 沙箱通道已初始化）。');
  }
  if (!connectingPromise) {
    connectingPromise = portConnector()
      .then((port) => {
        bindPort(port);
        return port;
      })
      .finally(() => {
        connectingPromise = null;
      });
  }
  return connectingPromise;
};

/**
 * 向隔离 QuickJS-NG 3D 沙箱发送单条协议请求并等待结构化结果。
 */
export const requestThreeSandbox = async (
  payload:
    | Omit<Extract<ThreeSandboxRequest, { type: 'ping' }>, 'id'>
    | Omit<Extract<ThreeSandboxRequest, { type: 'build' }>, 'id'>
    | Omit<Extract<ThreeSandboxRequest, { type: 'update' }>, 'id'>
    | Omit<Extract<ThreeSandboxRequest, { type: 'dispose' }>, 'id'>,
  timeoutMs = 5_000
): Promise<ThreeSandboxResponse> => {
  const id = nextRequestId++;
  const request = { ...payload, id } as ThreeSandboxRequest;
  if (directHandler) {
    return directHandler(request);
  }
  const port = await ensureConnectedPort();
  return new Promise<ThreeSandboxResponse>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`3D 沙箱请求超时（${payload.type}，>${timeoutMs}ms）。`));
    }, timeoutMs);
    pending.set(id, { resolve, reject, timer });
    try {
      port.postMessage(request);
    } catch (error) {
      clearTimeout(timer);
      pending.delete(id);
      activePort = null;
      reject(error instanceof Error ? error : new Error('3D 沙箱端口写入失败。'));
    }
  });
};

/**
 * 重置当前渲染端沙箱连接状态并释放挂起请求。
 */
export const resetThreeSandboxClient = (): void => {
  rejectAllPending('3D 沙箱连接已重置。');
  if (activePort) {
    try {
      activePort.close();
    } catch {
      // 忽略关闭异常
    }
    activePort = null;
  }
  connectingPromise = null;
};
