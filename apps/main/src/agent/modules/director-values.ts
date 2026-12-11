/**
 * 只接受普通对象或无原型对象作为模型载荷、工具参数和工坊上下文。
 */
export const isPlainRecord = (value: unknown): value is Record<string, unknown> => {
  if (!value || typeof value !== 'object') return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

/**
 * 判断跨进程字段是否为正整数。
 */
export const isPositiveInteger = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value > 0;

/**
 * 判断跨进程文本是否含可用内容。
 */
export const isNonBlankString = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;
