import { AGENT_VERSION } from '@/constants';
import type {
  AgentMessagePort,
  AgentStudioContext,
  AgentWorkerProcess,
  ResolvedModelCredentials,
  StudioAgentHandler,
  StudioDirectorDefinition,
} from '@/types';

import { isNonBlankString, isPlainRecord } from './modules/director-values';
import { studioRegistry } from './modules/studio-registry';
import { createToolChannel } from './modules/tool-channel';
import { createToolSession } from './modules/tool-session';
import { createTurnOrchestrator } from './modules/turn-orchestrator';
import { musicVisualDirector } from './studios/music-visual';
import { musicToolStudio } from './studios/music-visual/tool-studio';

/**
 * 私有父端口负责工作进程启动与内存中的模型凭据中转。
 */
const parentPort = (process as unknown as AgentWorkerProcess).parentPort;
const toolChannel = createToolChannel(musicVisualDirector.studioId, () => createToolSession(musicToolStudio));
const orchestrator = createTurnOrchestrator({ registry: studioRegistry, toolChannel });
const studioHandlers = new Map<string, StudioAgentHandler>();
const activeAbortControllers = new Map<string, AbortController>();
const pendingCredentialLookups = new Map<string, (credentials: ResolvedModelCredentials | null) => void>();

let activePort: AgentMessagePort | null = null;
let credentialSeq = 0;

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

const studioContext: AgentStudioContext = {
  requestModelCredentials,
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
 * 向默认目录登记工坊的导演定义，须在工作进程内调用。
 */
export const registerStudioDirector = (definition: StudioDirectorDefinition): void => {
  studioRegistry.registerStudio(definition);
};

registerStudioDirector(musicVisualDirector);

/**
 * 登记低级扩展处理器，只处理公共导演协议之外的消息。
 */
export const registerStudioAgentHandler = (id: string, handle: StudioAgentHandler): void => {
  if (studioHandlers.has(id)) throw new Error('工坊 Agent ID 重复。');
  studioHandlers.set(id, handle);
};

/**
 * 按心跳、取消、公共导演协议和低级扩展的顺序分发消息。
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
    case 'studio-reflect':
      return orchestrator.handleStudioReflect(port, message, studioContext);
    case 'studio-task':
      return orchestrator.handleStudioTask(port, message, studioContext);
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
  try {
    previous?.close?.();
  } catch {
    // 端口已失效时，本地请求和凭据已清理。
  }
};

parentPort?.on('message', (event) => {
  const data = event.data;
  if (data?.type === 'credentials-resolved') {
    pendingCredentialLookups.get(data.lookupId)?.(data.credentials);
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
