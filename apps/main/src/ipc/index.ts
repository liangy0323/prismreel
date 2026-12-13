import { registerAgentHandlers } from './modules/agent';
import { registerAppHandlers } from './modules/app';
import { registerExportHandlers } from './modules/export';
import { registerModelHandlers } from './modules/models';
import { registerThemeHandlers } from './modules/theme';
import { registerUpdateHandlers } from './modules/update';
import { registerWebSearchHandlers } from './modules/web-search';
import { registerWindowHandlers } from './modules/window';

const studioRegistrars = new Map<string, () => void>();
let ipcRegistered = false;

/**
 * 以工坊 ID 登记 IPC 注册函数。启动入口须在注册通用 IPC 前完成登记。
 */
export const registerStudioIpc = (id: string, register: () => void): void => {
  if (ipcRegistered || studioRegistrars.has(id)) {
    throw new Error('无法登记工坊 IPC：应用已注册 IPC 或工坊 ID 重复。');
  }
  studioRegistrars.set(id, register);
};

/**
 * 在主窗口首次加载前注册通用 IPC 与已登记的工坊处理器，应用生命周期内调用一次。
 */
export const registerIpcHandlers = (): void => {
  ipcRegistered = true;
  registerAppHandlers();
  registerWindowHandlers();
  registerThemeHandlers();
  registerAgentHandlers();
  registerExportHandlers();
  registerModelHandlers();
  registerUpdateHandlers();
  registerWebSearchHandlers();
  for (const register of studioRegistrars.values()) register();
};
