import type { MaybeRefOrGetter } from 'vue';

import type { EscapeStackEntry } from '@/types';

const escapeStack: EscapeStackEntry[] = [];
let isKeydownBound = false;

/**
 * 全局 Escape 按键分发器，仅触发栈顶弹层的关闭回调
 */
const handleGlobalKeydown = (event: KeyboardEvent): void => {
  if (event.key !== 'Escape' || escapeStack.length === 0) {
    return;
  }

  const topEntry = escapeStack[escapeStack.length - 1];
  if (!topEntry) {
    return;
  }

  event.stopPropagation();
  topEntry.handler();
};

const ensureListenerBound = (): void => {
  if (isKeydownBound || typeof window === 'undefined') {
    return;
  }

  window.addEventListener('keydown', handleGlobalKeydown);
  isKeydownBound = true;
};

const cleanupListenerIfEmpty = (): void => {
  if (!isKeydownBound || escapeStack.length > 0 || typeof window === 'undefined') {
    return;
  }

  window.removeEventListener('keydown', handleGlobalKeydown);
  isKeydownBound = false;
};

/**
 * 弹层 Escape 关闭栈
 *
 * 确保多层弹层或弹窗内展开下拉菜单时，按 Escape 仅关闭最顶层激活浮层。
 *
 * @param active 当前弹层是否处于激活状态
 * @param onEscape 处于栈顶且按下 Escape 时的关闭回调
 */
export const useEscapeStack = (active: MaybeRefOrGetter<boolean>, onEscape: () => void): void => {
  const entryId = Symbol('escape-entry');

  const removeEntry = (): void => {
    const index = escapeStack.findIndex((item) => item.id === entryId);
    if (index !== -1) {
      escapeStack.splice(index, 1);
    }
    cleanupListenerIfEmpty();
  };

  const pushEntry = (): void => {
    removeEntry();
    escapeStack.push({ id: entryId, handler: onEscape });
    ensureListenerBound();
  };

  watch(
    () => toValue(active),
    (isActive) => {
      if (isActive) {
        pushEntry();
      } else {
        removeEntry();
      }
    },
    { immediate: true }
  );

  onScopeDispose(() => {
    removeEntry();
  });
};
