import { MessageChannelMain, utilityProcess } from 'electron';
import type { UtilityProcess, WebContents } from 'electron';
import { IPC_CHANNELS } from '@prismreel/shared';

import { getThreeSandboxWorkerPath } from '@/utils';

const THREE_SANDBOX_SERVICE_NAME = 'prismreel-3d-sandbox';

let sandboxProcess: UtilityProcess | null = null;

/**
 * 懒启动隔离的 QuickJS-NG 3D 沙箱进程；进程退出或被终止后下次连接自动重建。
 */
const ensureThreeSandboxProcess = (): UtilityProcess => {
  if (sandboxProcess) {
    return sandboxProcess;
  }
  const child = utilityProcess.fork(getThreeSandboxWorkerPath(), [], {
    serviceName: THREE_SANDBOX_SERVICE_NAME,
  });
  child.on('exit', () => {
    if (sandboxProcess === child) {
      sandboxProcess = null;
    }
  });
  sandboxProcess = child;
  return child;
};

/**
 * 为指定渲染窗口建立直连 3D QuickJS-NG 沙箱进程的 MessagePort。
 */
export const connectThreeSandboxToRenderer = (webContents: WebContents): boolean => {
  const child = ensureThreeSandboxProcess();
  const { port1, port2 } = new MessageChannelMain();
  child.postMessage({ type: 'init-port' }, [port1]);
  webContents.postMessage(IPC_CHANNELS.MUSIC_THREE_SANDBOX_PORT, null, [port2]);
  return true;
};

/**
 * 退出应用或需要强制复位时终止 3D 沙箱进程并释放引用。
 */
export const disposeThreeSandboxProcess = (): void => {
  if (!sandboxProcess) return;
  const child = sandboxProcess;
  sandboxProcess = null;
  try {
    child.kill();
  } catch {
    // 忽略已退出进程异常
  }
};
