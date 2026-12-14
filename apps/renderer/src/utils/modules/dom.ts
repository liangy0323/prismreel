/**
 * 判断当前页面是否存在可见的模态弹窗，避免全局快捷键或舞台粘贴穿透到背景工作区
 */
export const hasOpenModalDialog = (): boolean =>
  Array.from(document.querySelectorAll('[aria-modal="true"]')).some((dialog) => dialog.getClientRects().length > 0);
