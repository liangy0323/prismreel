import { IPC_CHANNELS } from '@prismreel/shared';

import { deleteModelProfile, listModelProfiles, saveModelProfile, setDefaultModelProfile } from '@/core/model-service';

import { handleRendererRequest } from '../renderer';

/**
 * 注册本地 AI 模型配置的 IPC 处理器，统一经主进程 SQLite 与 safeStorage 承载持久化
 */
export const registerModelHandlers = (): void => {
  handleRendererRequest(IPC_CHANNELS.MODELS_LIST, () => listModelProfiles());
  handleRendererRequest(IPC_CHANNELS.MODELS_SAVE, (_win, input: unknown) => saveModelProfile(input));
  handleRendererRequest(IPC_CHANNELS.MODELS_DELETE, (_win, id: unknown) => deleteModelProfile(id));
  handleRendererRequest(IPC_CHANNELS.MODELS_SET_DEFAULT, (_win, id: unknown) => setDefaultModelProfile(id));
};
