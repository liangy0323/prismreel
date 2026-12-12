import { ipcMain } from 'electron';
import type { BrowserWindow, IpcMainEvent, IpcMainInvokeEvent } from 'electron';
import type { IpcChannel } from '@prismreel/shared';

import { getMainWindow } from '@/core/window-manager';
import { isTrustedRendererUrl } from '@/utils';

const trustedWindow = (event: IpcMainEvent | IpcMainInvokeEvent) => {
  const win = getMainWindow();
  const frame = event.senderFrame;
  if (
    !win ||
    event.sender !== win.webContents ||
    !frame ||
    frame !== event.sender.mainFrame ||
    !isTrustedRendererUrl(frame.url)
  ) {
    throw new Error('仅允许工作台主页面调用此桌面操作。');
  }
  return win;
};
/**
 * 仅供文档即将卸载时提交尚未发出的最后一次编辑。
 */
export function handleFinalSave<A extends unknown[]>(channel: IpcChannel, save: (...args: A) => unknown): void {
  ipcMain.on(channel, (event, ...args: A) => {
    try {
      trustedWindow(event);
      save(...args);
      event.returnValue = true;
    } catch {
      event.returnValue = false;
    }
  });
}

/**
 * 只允许主窗口的工作台顶层页面调用业务 IPC，拒绝其他窗口、子框架和非工作台页面。
 *
 * @param channel 共享契约声明的 IPC 请求通道。
 * @param handler 接收已验证的窗口与请求参数。业务参数由各处理器按需校验。
 */
export const handleRendererRequest = <Args extends unknown[], Result>(
  channel: IpcChannel,
  handler: (win: BrowserWindow, ...args: Args) => Result
): void => {
  ipcMain.handle(channel, (event, ...args: Args) => {
    const win = trustedWindow(event);

    return handler(win, ...args);
  });
};
