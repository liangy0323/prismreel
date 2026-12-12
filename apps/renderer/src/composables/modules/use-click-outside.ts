import type { MaybeRefOrGetter } from 'vue';

import type { ClickOutsideTarget } from '@/types';

/**
 * 监听目标元素集合之外的鼠标按下事件
 *
 * 支持同时排除触发器与 Teleport 到 body 的浮层面板，作用域销毁时自动解绑。
 *
 * @param targets 需要排除在外部判定之外的元素列表
 * @param active 当前是否启用外部点击监听
 * @param onOutside 点击落在全部目标元素外部时的回调
 */
export const useClickOutside = (
  targets: MaybeRefOrGetter<ClickOutsideTarget[]>,
  active: MaybeRefOrGetter<boolean>,
  onOutside: (event: MouseEvent) => void
): void => {
  let isBound = false;

  const handleDocumentMousedown = (event: MouseEvent): void => {
    const eventTarget = event.target;
    if (!(eventTarget instanceof Node)) {
      return;
    }

    const elements = toValue(targets);
    const isInside = elements.some((element) => Boolean(element && element.contains(eventTarget)));
    if (!isInside) {
      onOutside(event);
    }
  };

  const unbind = (): void => {
    if (!isBound || typeof document === 'undefined') {
      return;
    }

    document.removeEventListener('mousedown', handleDocumentMousedown, true);
    isBound = false;
  };

  const bind = (): void => {
    if (isBound || typeof document === 'undefined') {
      return;
    }

    document.addEventListener('mousedown', handleDocumentMousedown, true);
    isBound = true;
  };

  watch(
    () => toValue(active),
    (isActive) => {
      if (isActive) {
        bind();
      } else {
        unbind();
      }
    },
    { immediate: true }
  );

  onScopeDispose(() => {
    unbind();
  });
};
