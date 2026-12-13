import type { WebSearchScope } from '@prismreel/shared';

import { AGENT_VERSION } from '@/constants';
import type {
  AgentMessagePort,
  AgentStudioContext,
  AgentWebSearchReply,
  AgentWorkerProcess,
  ResolvedModelCredentials,
  StudioAgentHandler,
  ToolStudio,
} from '@/types';

import { isNonBlankString, isPlainRecord } from './modules/director-values';
import { studioRegistry } from './modules/studio-registry';
import { createToolChannel } from './modules/tool-channel';
import { createToolSession } from './modules/tool-session';
import { createTurnOrchestrator } from './modules/turn-orchestrator';
import { musicToolStudio } from './studios/music-visual/tool-studio';

/**
 * 私有父端口负责工作进程启动与内存中的模型凭据中转。
 */
const parentPort = (process as unknown as AgentWorkerProcess).parentPort;
const toolChannel = createToolChannel((studioId) => {
  const studio = studioRegistry.getStudio(studioId);
  return studio ? createToolSession(studio) : undefined;
});
const orchestrator = createTurnOrchestrator({ registry: studioRegistry, toolChannel });
const studioHandlers = new Map<string, StudioAgentHandler>();
const activeAbortControllers = new Map<string, AbortController>();
const pendingCredentialLookups = new Map<string, (credentials: ResolvedModelCredentials | null) => void>();
const pendingWebSearchLookups = new Map<string, (reply: AgentWebSearchReply) => void>();

let activePort: AgentMessagePort | null = null;
let credentialSeq = 0;
let webSearchSeq = 0;
let latestWebSearchEnabled = false;

/**
 * 通过父端口索取模型凭据。在取消、超时或工作进程重连时立即清除待处理查询。
 */
const requestModelCredentials = (
  modelId: string | null,
  signal?: AbortSignal
): Promise<ResolvedModelCredentials | null> => {
  const parent = parentPort;
  if (!parent || signal?.aborted) return Promise.resolve(null);
  const lookupId = 'cred-' + ++credentialSeq;
  return new Promise((resolve) => {
    const onAbort = () => finish(null);
    const finish = (credentials: ResolvedModelCredentials | null) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      pendingCredentialLookups.delete(lookupId);
      resolve(credentials);
    };
    const timer = setTimeout(onAbort, 5_000);
    signal?.addEventListener('abort', onAbort, { once: true });
    pendingCredentialLookups.set(lookupId, finish);
    try {
      parent.postMessage({ type: 'resolve-credentials', lookupId, modelId });
    } catch {
      finish(null);
    }
  });
};

/**
 * 通过父端口委托主进程执行只读联网检索（继承主进程系统代理与证书），取消或超时立即通知主进程中止。
 */
const requestWebSearch = (query: string, scope: WebSearchScope, signal?: AbortSignal): Promise<AgentWebSearchReply> => {
  const parent = parentPort;
  if (!parent || signal?.aborted) {
    return Promise.resolve({ ok: false, summary: '联网检索已取消。', error: '联网检索已取消。' });
  }
  const lookupId = 'search-' + ++webSearchSeq;
  return new Promise((resolve) => {
    const notifyAbort = () => {
      try {
        parent.postMessage({ type: 'web-search-abort', lookupId });
      } catch {
        // 忽略父端口已断开异常。
      }
    };
    const onAbort = () => {
      notifyAbort();
      finish({ ok: false, summary: '联网检索已取消。', error: '联网检索已取消。' });
    };
    const finish = (reply: AgentWebSearchReply) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      pendingWebSearchLookups.delete(lookupId);
      resolve(reply);
    };
    const timer = setTimeout(() => {
      notifyAbort();
      finish({ ok: false, summary: '联网检索超时。', error: '联网检索超时，请检查网络或代理设置。' });
    }, 15_000);
    signal?.addEventListener('abort', onAbort, { once: true });
    pendingWebSearchLookups.set(lookupId, finish);
    try {
      parent.postMessage({ type: 'web-search', lookupId, query, scope });
    } catch {
      finish({ ok: false, summary: '无法连接主进程执行联网检索。', error: '无法连接主进程执行联网检索。' });
    }
  });
};

const studioContext: AgentStudioContext = {
  requestModelCredentials,
  isWebSearchEnabled: () => latestWebSearchEnabled,
  requestWebSearch,
  startRequest: (requestId) => {
    const previous = activeAbortControllers.get(requestId);
    const controller = new AbortController();
    activeAbortControllers.set(requestId, controller);
    previous?.abort();
    return controller;
  },
  finishRequest: (requestId, controller) => {
    if (activeAbortControllers.get(requestId) === controller) activeAbortControllers.delete(requestId);
  },
  isCurrentRequest: (requestId, controller) => activeAbortControllers.get(requestId) === controller,
};

/**
 * 向默认目录登记工坊的原生工具导演定义，须在工作进程内调用。
 */
export const registerStudioDirector = (studio: ToolStudio): void => {
  studioRegistry.registerStudio(studio);
};

registerStudioDirector(musicToolStudio);

/**
 * 登记低级扩展处理器，只处理公共导演协议之外的消息。
 */
export const registerStudioAgentHandler = (id: string, handle: StudioAgentHandler): void => {
  if (studioHandlers.has(id)) throw new Error('工坊 Agent ID 重复。');
  studioHandlers.set(id, handle);
};

/**
 * 按心跳、取消、单轨导演协议和低级扩展的顺序分发消息。
 */
const handleClientMessage = async (port: AgentMessagePort, message: unknown): Promise<void> => {
  if (!isPlainRecord(message)) return;
  switch (message.type) {
    case 'ping':
      port.postMessage({
        type: 'pong',
        timestamp: Date.now(),
        agentVersion: AGENT_VERSION,
        registeredStudios: studioRegistry.listStudioIds(),
      });
      return;
    case 'cancel':
      if (isNonBlankString(message.requestId)) activeAbortControllers.get(message.requestId)?.abort();
      return;
    case 'tool-call-result':
      if (isNonBlankString(message.requestId)) toolChannel.receive(message.requestId, message.results);
      return;
    case 'close-tool-session':
      if (isNonBlankString(message.toolSessionId)) toolChannel.close(message.toolSessionId);
      return;
    case 'studio-turn':
      return orchestrator.handleStudioTurn(port, message, studioContext);
    default:
      for (const handle of studioHandlers.values()) {
        if (handle(port, message, studioContext)) return;
      }
  }
};

/**
 * 停止失去宿主的请求，并在清理凭据前撤销旧请求对编号的所有权。
 */
const disconnect = (): void => {
  const previous = activePort;
  activePort = null;
  const controllers = [...activeAbortControllers.values()];
  activeAbortControllers.clear();
  for (const controller of controllers) controller.abort();
  toolChannel.close();
  for (const finish of [...pendingCredentialLookups.values()]) finish(null);
  for (const finish of [...pendingWebSearchLookups.values()]) {
    finish({ ok: false, summary: '连接已断开。', error: '连接已断开。' });
  }
  try {
    previous?.close?.();
  } catch {
    // 端口已失效时，本地请求和凭据已清理。
  }
};

parentPort?.on('message', (event) => {
  const data = event.data;
  if (data?.type === 'credentials-resolved') {
    if (typeof data.webSearchEnabled === 'boolean') {
      latestWebSearchEnabled = data.webSearchEnabled;
    }
    pendingCredentialLookups.get(data.lookupId)?.(data.credentials);
    return;
  }
  if (data?.type === 'web-search-resolved') {
    pendingWebSearchLookups.get(data.lookupId)?.(data.result);
    return;
  }

  if (data?.type !== 'init-port') return;
  const port = event.ports?.[0];
  if (!port) return;
  disconnect();
  activePort = port;
  port.on('close', () => {
    if (activePort === port) disconnect();
  });
  port.on('message', ({ data: message }) => {
    if (activePort !== port) return;
    void handleClientMessage(port, message).catch(() => {
      if (activePort !== port) return;
      try {
        port.postMessage({ type: 'error', code: 'UNKNOWN', message: '导演工作进程处理失败。' });
      } catch {
        // 客户端可能在回复错误前断开，此时清理该连接及其请求。
        disconnect();
      }
    });
  });
  port.start();
});
