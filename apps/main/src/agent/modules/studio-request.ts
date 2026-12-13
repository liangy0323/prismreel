import type { StudioRequest } from '@/types';

import { isNonBlankString, isPlainRecord, isPositiveInteger } from './director-values';

const validOptions = (value: unknown): boolean =>
  value === undefined ||
  (isPlainRecord(value) &&
    (value.temperature === undefined ||
      (typeof value.temperature === 'number' &&
        Number.isFinite(value.temperature) &&
        value.temperature >= 0 &&
        value.temperature <= 2)) &&
    (value.maxTokens === undefined || isPositiveInteger(value.maxTokens)) &&
    (value.responseLocale === undefined || value.responseLocale === 'zh-CN' || value.responseLocale === 'en-US'));

/**
 * 在访问工坊或读取凭据前校验渲染进程发来的单轨导演回合请求。
 */
export const isStudioRequest = (value: unknown): value is StudioRequest => {
  if (
    !isPlainRecord(value) ||
    value.type !== 'studio-turn' ||
    !isNonBlankString(value.requestId) ||
    !isNonBlankString(value.studioId) ||
    (value.modelId !== null && !isNonBlankString(value.modelId)) ||
    !isNonBlankString(value.toolSessionId) ||
    value.toolSessionId.length > 128 ||
    !isNonBlankString(value.prompt) ||
    !Array.isArray(value.history) ||
    !validOptions(value.options)
  ) {
    return false;
  }
  if (value.context !== undefined && !isPlainRecord(value.context)) return false;
  return value.history.every(
    (item: unknown) =>
      isPlainRecord(item) && (item.role === 'user' || item.role === 'assistant') && typeof item.content === 'string'
  );
};
