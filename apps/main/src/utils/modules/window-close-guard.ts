import type { ActiveWindowCloseGuardReason, WindowCloseGuardReason } from '@prismreel/shared';

/**
 * 判断来自渲染进程的关闭保护原因是否合法。
 */
export const isWindowCloseGuardReason = (value: unknown): value is WindowCloseGuardReason =>
  value === 'none' || value === 'export' || value === 'director';

/**
 * 汇总主进程导出锁与渲染进程上报的忙碌状态，优先保护正在进行的视频导出。
 */
export const resolveWindowCloseGuard = (
  rendererReason: WindowCloseGuardReason,
  hasActiveExport: boolean
): WindowCloseGuardReason => (hasActiveExport ? 'export' : rendererReason);

/**
 * 生成渲染进程不可用时兜底原生关闭确认框的标题、说明与按钮文案。
 */
export const buildNativeCloseGuardCopy = (
  reason: ActiveWindowCloseGuardReason
): { title: string; message: string; detail: string; cancelLabel: string; confirmLabel: string } => {
  if (reason === 'export') {
    return {
      title: '正在导出视频',
      message: '现在关闭会中断当前 MP4 导出。',
      detail: '未完成的临时文件将被自动清理，不会影响已有成片。',
      cancelLabel: '继续导出',
      confirmLabel: '中断并退出',
    };
  }
  return {
    title: 'AI 导演正在创作',
    message: '现在关闭会中断本轮生成。',
    detail: '尚未提交的画面改动不会被保存。',
    cancelLabel: '继续生成',
    confirmLabel: '中断并退出',
  };
};
