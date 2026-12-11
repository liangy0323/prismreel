import { IPC_CHANNELS } from '@prismreel/shared';

import { getWindowState } from '@/core/window-manager';

import { handleRendererRequest } from '../renderer';

/**
 * 将标题栏的状态查询和窗口控制请求应用到已验证的主窗口。
 */
export const registerWindowHandlers = (): void => {
  handleRendererRequest(IPC_CHANNELS.WINDOW_GET_STATE, getWindowState);

  handleRendererRequest(IPC_CHANNELS.WINDOW_MINIMIZE, (win) => {
    win.minimize();
  });

  handleRendererRequest(IPC_CHANNELS.WINDOW_TOGGLE_ALWAYS_ON_TOP, (win) => {
    win.setAlwaysOnTop(!win.isAlwaysOnTop());
  });

  handleRendererRequest(IPC_CHANNELS.WINDOW_MAXIMIZE, (win) => {
    if (win.isMaximized()) {
      win.unmaximize();
    } else {
      win.maximize();
    }
  });

  handleRendererRequest(IPC_CHANNELS.WINDOW_CLOSE, (win) => {
    win.close();
  });
};
