import type { SameTargetHandlers } from '@/types';
/**
 * 遮罩同目标点击判定
 *
 * 仅当 mousedown 与 mouseup 均发生在遮罩元素自身时，才在 click 阶段触发关闭，
 * 避免在弹窗内拖选文本并松手到遮罩上导致误关闭。
 *
 * @param handleClick 满足同目标条件时执行的点击回调
 */
export const useSameTarget = (handleClick?: (event: MouseEvent) => void): SameTargetHandlers => {
  if (!handleClick) {
    return {
      onClick: (): void => undefined,
      onMousedown: (): void => undefined,
      onMouseup: (): void => undefined,
    };
  }

  let isMousedownTarget = false;
  let isMouseupTarget = false;

  const onClick = (event: MouseEvent): void => {
    if (isMousedownTarget && isMouseupTarget) {
      handleClick(event);
    }
    isMousedownTarget = false;
    isMouseupTarget = false;
  };

  const onMousedown = (event: MouseEvent): void => {
    isMousedownTarget = event.target === event.currentTarget;
  };

  const onMouseup = (event: MouseEvent): void => {
    isMouseupTarget = event.target === event.currentTarget;
  };

  return {
    onClick,
    onMousedown,
    onMouseup,
  };
};
