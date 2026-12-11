import { IPC_CHANNELS } from '@prismreel/shared';

import { connectAgentToRenderer } from '@/agent';

import { handleRendererRequest } from '../renderer';

/**
 * 注册导演连接处理器。渲染端请求时按需启动导演进程，并将直连端口移交给请求方。
 */
export const registerAgentHandlers = (): void => {
  handleRendererRequest(IPC_CHANNELS.AGENT_CONNECT, (win) => {
    const connected = connectAgentToRenderer(win.webContents);
    return { connected };
  });
};
