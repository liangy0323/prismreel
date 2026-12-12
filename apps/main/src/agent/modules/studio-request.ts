import { DIRECTOR_DEFAULT_MAX_REFLECT_ATTEMPTS } from '@prismreel/shared';

import { isNonBlankString, isPlainRecord, isPositiveInteger } from './director-values';
import type { StudioRequest } from '@/types';

const optionalString = (value: unknown): boolean => value === undefined || typeof value === 'string';

const validOptions = (value: unknown): boolean =>
  value === undefined ||
  (isPlainRecord(value) &&
    (value.temperature === undefined ||
      (typeof value.temperature === 'number' &&
        Number.isFinite(value.temperature) &&
        value.temperature >= 0 &&
        value.temperature <= 2)) &&
    (value.maxTokens === undefined || isPositiveInteger(value.maxTokens)) &&
    (value.streamProse === undefined || typeof value.streamProse === 'boolean') &&
    (value.responseLocale === undefined || value.responseLocale === 'zh-CN' || value.responseLocale === 'en-US'));

const validDiagnostics = (value: unknown): boolean => {
  if (!Array.isArray(value) || !value.length) return false;
  const indices = new Set<number>();
  for (const row of value as unknown[]) {
    if (
      !isPlainRecord(row) ||
      !isPositiveInteger(row.index) ||
      indices.has(row.index) ||
      (row.kind !== 'action-validation' && row.kind !== 'artifact-compile' && row.kind !== 'constraint-violation') ||
      !isNonBlankString(row.message) ||
      !optionalString(row.tool) ||
      !optionalString(row.artifactKey) ||
      !optionalString(row.repairSource)
    )
      return false;
    indices.add(row.index);
  }
  return true;
};

/**
 * 在访问工坊或读取凭据前校验渲染进程发来的通用编排请求。
 */
export const isStudioRequest = (value: unknown): value is StudioRequest => {
  if (
    !isPlainRecord(value) ||
    !isNonBlankString(value.requestId) ||
    !isNonBlankString(value.studioId) ||
    (value.modelId !== null && !isNonBlankString(value.modelId)) ||
    !validOptions(value.options)
  )
    return false;
  if (value.type === 'studio-task') {
    return isNonBlankString(value.taskType) && (value.payload === undefined || isPlainRecord(value.payload));
  }
  if (value.context !== undefined && !isPlainRecord(value.context)) return false;
  if (value.type === 'studio-turn')
    return (
      isNonBlankString(value.prompt) &&
      Array.isArray(value.history) &&
      (value.toolSessionId === undefined ||
        (isNonBlankString(value.toolSessionId) &&
          value.toolSessionId.length <= 128 &&
          value.history.every(
            (item: unknown) =>
              isPlainRecord(item) &&
              (item.role === 'user' || item.role === 'assistant') &&
              typeof item.content === 'string'
          )))
    );
  if (
    value.type !== 'studio-reflect' ||
    !isNonBlankString(value.originalPrompt) ||
    !isPositiveInteger(value.attempt) ||
    (value.maxAttempts !== undefined && !isPositiveInteger(value.maxAttempts))
  )
    return false;

  const limit = Math.min(
    DIRECTOR_DEFAULT_MAX_REFLECT_ATTEMPTS,
    value.maxAttempts ?? DIRECTOR_DEFAULT_MAX_REFLECT_ATTEMPTS
  );
  return value.attempt <= limit && validDiagnostics(value.diagnostics);
};
