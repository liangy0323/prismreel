import type { MusicStageParams } from '@/types';

const equal = (left: unknown, right: unknown): boolean =>
  left === right || JSON.stringify(left) === JSON.stringify(right);
const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * 按字段合并提交时的场景、导演草稿和当前手调状态。数组具有顺序语义，整体比较。
 */
export const mergeDirectorDraft = <T>(base: T, draft: T, live: T): { value: T; conflicts: string[] } => {
  const conflicts: string[] = [];
  const merge = (before: unknown, generated: unknown, current: unknown, path: string): unknown => {
    // 旧工程省略前景配置，第一次并发修改的两个独立开关仍要按字段合并。
    if (path === 'foreground' && before === undefined && object(generated) && object(current)) before = {};
    if (equal(before, generated) || equal(current, generated)) return current;
    if (equal(current, before)) return generated;
    if (object(before) && object(generated) && object(current)) {
      const result = { ...current };
      for (const key of new Set([...Object.keys(before), ...Object.keys(generated)])) {
        const value = merge(before[key], generated[key], current[key], path ? path + '.' + key : key);
        if (value === undefined) delete result[key];
        else result[key] = value;
      }
      return result;
    }
    conflicts.push(path);
    return current;
  };
  return { value: merge(base, draft, live, '') as T, conflicts };
};

/**
 * 提交前合并与写入确认后的现场同步共用同一约束。构图倍率低于原图适配大小时不可裁切铺满。
 */
export const mergeStageDraft = (
  base: MusicStageParams,
  draft: MusicStageParams,
  live: MusicStageParams
): { value: MusicStageParams; conflicts: string[] } => {
  const merged = mergeDirectorDraft(base, draft, live);
  const image = merged.value.backgroundImage;
  if (image && image.zoom < 1 && image.fitMode !== 'contain')
    merged.value = { ...merged.value, backgroundImage: { ...image, fitMode: 'contain' } };
  return merged;
};
