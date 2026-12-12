import { afterEach, expect, it, rs } from '@rstest/core';
import { effectScope, nextTick, ref } from 'vue';
import type { ActiveWindowCloseGuardReason, WindowCloseGuardReason } from '@prismreel/shared';
import { initWindowCloseGuard, useBusyWindowGuard, useConfirmHost } from '../../src/composables';

afterEach(() => {
  rs.restoreAllMocks();
  rs.unstubAllGlobals();
});

it('同步忙碌任务优先级并处理关闭二次确认：取消保留任务、确认才放行关闭', async () => {
  const reported: WindowCloseGuardReason[] = [];
  let closeListener: ((reason: ActiveWindowCloseGuardReason) => void) | undefined;
  const confirmClose = rs.fn(async () => {});
  const setCloseGuard = rs.fn(async (reason: WindowCloseGuardReason) => {
    reported.push(reason);
  });
  rs.stubGlobal('window', {
    electronAPI: {
      window: {
        setCloseGuard,
        onCloseRequested: (listener: (reason: ActiveWindowCloseGuardReason) => void) => {
          closeListener = listener;
          return () => {
            closeListener = undefined;
          };
        },
        confirmClose,
      },
    },
  });

  const exporting = ref(false);
  const generating = ref(false);
  const dispose = initWindowCloseGuard();
  expect(reported).toEqual(['none']);

  const scope = effectScope();
  scope.run(() => {
    useBusyWindowGuard('export', () => (exporting.value ? 'export' : null));
    useBusyWindowGuard('director', () => (generating.value ? 'director' : null));
  });

  generating.value = true;
  await nextTick();
  expect(reported.at(-1)).toBe('director');

  exporting.value = true;
  await nextTick();
  expect(reported.at(-1)).toBe('export');

  const confirmHost = useConfirmHost();
  closeListener?.('export');
  closeListener?.('export');
  await nextTick();
  expect(confirmHost.activeRequest.value?.title).toBe('正在导出视频');
  expect(confirmHost.activeRequest.value?.cancelText).toBe('继续导出');
  confirmHost.handleCancel();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(confirmClose).not.toHaveBeenCalled();

  closeListener?.('director');
  await nextTick();
  expect(confirmHost.activeRequest.value?.title).toBe('AI 导演正在创作');
  await confirmHost.handleConfirm();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(confirmClose).toHaveBeenCalledOnce();

  scope.stop();
  expect(reported.at(-1)).toBe('none');
  dispose();
  expect(closeListener).toBeUndefined();
});
