import type { ActiveWindowCloseGuardReason, WindowCloseGuardReason } from '@prismreel/shared';

import { getElectronApi } from '@/utils';

import { confirmDialog } from './use-confirm';

const activeTasks = new Map<string, ActiveWindowCloseGuardReason>();
let lastReported: WindowCloseGuardReason | null = null;
let confirming = false;

const resolveGuardReason = (): WindowCloseGuardReason => {
  let hasDirector = false;
  for (const reason of activeTasks.values()) {
    if (reason === 'export') return 'export';
    if (reason === 'director') hasDirector = true;
  }
  return hasDirector ? 'director' : 'none';
};

const syncGuardToMain = (force = false): void => {
  const next = resolveGuardReason();
  if (!force && next === lastReported) return;
  lastReported = next;
  const api = getElectronApi()?.window;
  if (!api?.setCloseGuard) return;
  void api.setCloseGuard(next).catch(() => {
    if (lastReported === next) lastReported = null;
  });
};

const resolveConfirmOptions = (reason: ActiveWindowCloseGuardReason) => {
  if (reason === 'export') {
    return {
      title: '正在导出视频',
      message: '现在关闭会中断当前 MP4 导出，未完成的临时文件将被自动清理。',
      type: 'warning' as const,
      confirmText: '中断并退出',
      cancelText: '继续导出',
    };
  }
  return {
    title: 'AI 导演正在创作',
    message: '现在关闭会中断本轮生成，尚未提交的画面改动不会被保存。',
    type: 'warning' as const,
    confirmText: '中断并退出',
    cancelText: '继续生成',
  };
};

/**
 * 挂载主进程忙碌关闭拦截的全局确认桥接：空闲直接退出，忙碌时弹出主题一致的二次确认框。
 */
export const initWindowCloseGuard = (): (() => void) => {
  const api = getElectronApi()?.window;
  if (!api?.onCloseRequested) return () => {};
  syncGuardToMain(true);
  const unsubscribe = api.onCloseRequested((reason) => {
    if (confirming) return;
    confirming = true;
    void (async () => {
      try {
        const confirmed = await confirmDialog(resolveConfirmOptions(reason));
        if (confirmed) await api.confirmClose();
      } finally {
        confirming = false;
      }
    })();
  });
  return () => {
    unsubscribe();
    lastReported = null;
  };
};

/**
 * 在组件或作用域生命周期内声明高成本任务占用（如导出 MP4 或 AI 导演生成），销毁时自动释放。
 */
export const useBusyWindowGuard = (taskId: string, readReason: () => ActiveWindowCloseGuardReason | null): void => {
  watchEffect(() => {
    const reason = readReason();
    if (reason) activeTasks.set(taskId, reason);
    else activeTasks.delete(taskId);
    syncGuardToMain();
  });
  onScopeDispose(() => {
    activeTasks.delete(taskId);
    syncGuardToMain();
  });
};
