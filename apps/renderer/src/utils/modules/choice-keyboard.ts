/**
 * 单选组和标签页共用方向键导航，回车和空格由原生按钮处理。
 */
export const handleChoiceKeydown = (event: KeyboardEvent): void => {
  const group = event.currentTarget;
  if (!(group instanceof HTMLElement) || event.altKey || event.ctrlKey || event.metaKey) return;
  const items = Array.from(group.querySelectorAll<HTMLButtonElement>(':scope > button:enabled'));
  const index = items.findIndex((item) => item === event.target);
  if (index < 0) return;
  let next: number;
  switch (event.key) {
    case 'ArrowRight':
    case 'ArrowDown':
      next = (index + 1) % items.length;
      break;
    case 'ArrowLeft':
    case 'ArrowUp':
      next = (index + items.length - 1) % items.length;
      break;
    case 'Home':
      next = 0;
      break;
    case 'End':
      next = items.length - 1;
      break;
    default:
      return;
  }
  event.preventDefault();
  const target = items[next];
  if (target && next !== index) {
    target.focus();
    target.click();
  }
};
