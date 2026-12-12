import type { ZIndexController } from '@/types';
/**
 * 按打开顺序分配的相对层级，起始高度由主题令牌提供。
 */
let currentZIndex = 0;

/**
 * 全局弹层层级管理器
 *
 * 为弹窗、抽屉、下拉面板等浮层分配单调递增的相对 z-index，避免多层叠加时错位遮挡。
 */
export const useZIndex = (): ZIndexController => {
  /**
   * 分配并返回下一个可用层级
   */
  const nextZIndex = (): number => {
    currentZIndex += 1;
    return currentZIndex;
  };

  /**
   * 读取当前最高层级
   */
  const getCurrentZIndex = (): number => currentZIndex;

  return {
    nextZIndex,
    getCurrentZIndex,
  };
};
