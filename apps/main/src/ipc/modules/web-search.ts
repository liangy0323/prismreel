import { IPC_CHANNELS } from '@prismreel/shared';

import { getWebSearchSettings, saveWebSearchSettings, testWebSearchConnection } from '@/core/web-search-service';

import { handleRendererRequest } from '../renderer';

/**
 * 注册 AI 导演联网搜索配置读写与连通性测试 IPC 处理器
 */
export const registerWebSearchHandlers = (): void => {
  handleRendererRequest(IPC_CHANNELS.WEB_SEARCH_GET_SETTINGS, () => getWebSearchSettings());
  handleRendererRequest(IPC_CHANNELS.WEB_SEARCH_SAVE_SETTINGS, (_win, input) => saveWebSearchSettings(input));
  handleRendererRequest(IPC_CHANNELS.WEB_SEARCH_TEST, (_win, input) => testWebSearchConnection(input));
};
