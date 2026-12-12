import type { ToastItem, ToastTone, ToastHost } from '@/types';

const items = shallowRef<ToastItem[]>([]);
const timers = new Map<number, ReturnType<typeof setTimeout>>();
let nextId = 0;

/**
 * 移除提示并清理自动关闭计时器，重复调用时保持队列不变。
 *
 * @param id 提示入队时分配的编号。
 */
export const dismissToast = (id: number): void => {
  clearTimeout(timers.get(id));
  timers.delete(id);
  items.value = items.value.filter((item) => item.id !== id);
};

/**
 * 将提示加入全局队列并安排自动关闭，队列满时释放最早的提示。
 *
 * @param tone 提示级别。
 * @param message 展示给用户的反馈。
 * @param duration 自动关闭前的毫秒数。
 */
const showToast = (tone: ToastTone, message: string, duration = 3200): number => {
  const id = ++nextId;
  if (items.value.length >= 4 && items.value[0]) {
    dismissToast(items.value[0].id);
  }
  items.value = [...items.value, { id, tone, message }];
  timers.set(
    id,
    setTimeout(() => dismissToast(id), duration)
  );
  return id;
};

/**
 * 按语义级别展示非阻断反馈。
 */
export const toast = {
  success: (message: string) => showToast('success', message),
  info: (message: string) => showToast('info', message),
  warning: (message: string) => showToast('warning', message, 4500),
  error: (message: string) => showToast('error', message, 5000),
};

/**
 * 向应用根节点的提示宿主提供只读状态。
 */
export const useToast = (): ToastHost => ({ items: readonly(items), dismissToast });
