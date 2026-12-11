import { MessageChannelMain, utilityProcess } from 'electron';
import type { UtilityProcess, WebContents } from 'electron';
import { IPC_CHANNELS } from '@prismreel/shared';

import { AGENT_SERVICE_NAME } from '@/constants';
import { getDecryptedModelCredentials } from '@/core/model-service';
import type { AgentMainToWorkerMessage, AgentWorkerToMainMessage } from '@/types';
import { getAgentWorkerPath } from '@/utils';

/**
 * 当前运行中的导演进程，首次连接时创建，并在该进程退出后清空。
 */
let agentProcess: UtilityProcess | null = null;

/**
 * 处理来自 UtilityProcess 的内部凭据解析请求（明文密钥仅经主进程与工作进程私有父端口在内存流转）
 */
const handleWorkerInternalMessage = async (child: UtilityProcess, rawMessage: unknown): Promise<void> => {
  if (!rawMessage || typeof rawMessage !== 'object') {
    return;
  }

  const message = rawMessage as Partial<AgentWorkerToMainMessage>;
  if (message.type !== 'resolve-credentials' || typeof message.lookupId !== 'string') {
    return;
  }

  let credentials: Awaited<ReturnType<typeof getDecryptedModelCredentials>>;
  try {
    credentials = await getDecryptedModelCredentials(typeof message.modelId === 'string' ? message.modelId : null);
  } catch {
    credentials = null;
  }

  if (agentProcess !== child) {
    return;
  }

  const reply: AgentMainToWorkerMessage = {
    type: 'credentials-resolved',
    lookupId: message.lookupId,
    credentials,
  };
  try {
    child.postMessage(reply);
  } catch {
    // 忽略子进程在异步解密期间已退出的尾包发送异常。
  }
};

/**
 * 取得可复用的导演进程，首次调用时启动独立进程。子进程退出后，下次连接会重新创建。
 *
 * @returns 用于接收初始化端口的导演进程。
 */
const ensureAgentProcess = (): UtilityProcess => {
  if (agentProcess) {
    return agentProcess;
  }

  const child = utilityProcess.fork(getAgentWorkerPath(), [], {
    serviceName: AGENT_SERVICE_NAME,
  });

  child.on('message', (message) => {
    void handleWorkerInternalMessage(child, message);
  });

  child.on('exit', () => {
    if (agentProcess === child) {
      agentProcess = null;
    }
  });

  agentProcess = child;
  return child;
};

/**
 * 懒启动导演进程并建立直连通道。移交端口后，渲染端与导演可以直接收发消息。
 *
 * @param webContents 将接收直连端口的渲染进程。
 * @returns 两端端口均已移交时返回 true。创建进程或发送端口失败时由调用方接收异常。
 */
export const connectAgentToRenderer = (webContents: WebContents): boolean => {
  const child = ensureAgentProcess();
  const { port1, port2 } = new MessageChannelMain();

  child.postMessage({ type: 'init-port' } satisfies AgentMainToWorkerMessage, [port1]);
  webContents.postMessage(IPC_CHANNELS.AGENT_PORT, null, [port2]);
  return true;
};

/**
 * 请求当前导演进程退出并清空引用。应用退出时调用，尚未启动导演时直接返回。
 */
export const disposeAgentProcess = (): void => {
  if (!agentProcess) return;
  agentProcess.kill();
  agentProcess = null;
};
