import { validateAudioDsp } from '@prismreel/shared';

import type { MusicStageParams } from '@/types';

const equal = (left: unknown, right: unknown): boolean =>
  left === right || JSON.stringify(left) === JSON.stringify(right);
const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const ID_MERGED_COLLECTION_PATHS = new Set(['audioDsp.eq', 'audioDsp.modulation', 'audioDsp.ambience']);

const isIdentifiedArray = (value: unknown): value is Array<Record<string, unknown> & { id: string }> =>
  Array.isArray(value) && value.every((item) => object(item) && typeof item.id === 'string' && item.id.length > 0);

/**
 * 按字段合并提交时的场景、导演草稿和当前手调状态。
 * 普通数组具有整体顺序语义；`audioDsp.eq / modulation / ambience` 按稳定 `id` 执行逐项三向合并，
 * 确保 AI 与用户并发修改不同频段或氛围层时双向保留，同字段冲突时保留用户手调并记录冲突路径。
 */
export const mergeDirectorDraft = <T>(base: T, draft: T, live: T): { value: T; conflicts: string[] } => {
  const conflicts: string[] = [];

  const mergeByIdArray = (
    beforeArr: Array<Record<string, unknown> & { id: string }>,
    draftArr: Array<Record<string, unknown> & { id: string }>,
    liveArr: Array<Record<string, unknown> & { id: string }>,
    path: string
  ): Array<Record<string, unknown> & { id: string }> => {
    const beforeMap = new Map(beforeArr.map((item) => [item.id, item]));
    const draftMap = new Map(draftArr.map((item) => [item.id, item]));

    const result: Array<Record<string, unknown> & { id: string }> = [];
    const seen = new Set<string>();

    // 以 live 顺序为基线，处理保留、并发字段合并与删除冲突
    for (const liveItem of liveArr) {
      const id = liveItem.id;
      seen.add(id);
      const beforeItem = beforeMap.get(id);
      const draftItem = draftMap.get(id);

      if (!beforeItem) {
        // 用户并发新增的条目：若导演也新增了同 ID，保留用户手调并记冲突
        if (draftItem && !equal(draftItem, liveItem)) {
          conflicts.push(`${path}.${id}`);
        }
        result.push(liveItem);
        continue;
      }

      if (!draftItem) {
        // 导演删除了该条目：若用户未改则采纳删除；若用户并发改过则保留用户手调并报删除冲突
        if (!equal(beforeItem, liveItem)) {
          conflicts.push(`${path}.${id}`);
          result.push(liveItem);
        }
        continue;
      }

      // 双方均保留该条目：递归按字段三向合并
      const mergedItem = merge(beforeItem, draftItem, liveItem, `${path}.${id}`);
      result.push(mergedItem as Record<string, unknown> & { id: string });
    }

    // 追加导演新增的条目（排除用户并发删除的旧条目）
    for (const draftItem of draftArr) {
      const id = draftItem.id;
      if (seen.has(id)) continue;
      const beforeItem = beforeMap.get(id);
      if (!beforeItem) {
        result.push(draftItem);
      } else if (!equal(beforeItem, draftItem)) {
        // 用户删除了该条目，导演同时修改了它：保留用户删除决定并报告冲突
        conflicts.push(`${path}.${id}`);
      }
    }

    return result;
  };

  const merge = (before: unknown, generated: unknown, current: unknown, path: string): unknown => {
    // 旧工程省略前景配置，第一次并发修改的两个独立开关仍要按字段合并。
    if (path === 'foreground' && before === undefined && object(generated) && object(current)) before = {};
    if (equal(before, generated) || equal(current, generated)) return current;
    if (equal(current, before)) return generated;
    // 程序化 3D 作品视为原子版本化主体：避免并发逐字段合并破坏源码与参数/摘要一致性。
    if (path === 'custom3dProgram') {
      conflicts.push(path);
      return current;
    }
    if (
      ID_MERGED_COLLECTION_PATHS.has(path) &&
      isIdentifiedArray(before) &&
      isIdentifiedArray(generated) &&
      isIdentifiedArray(current)
    ) {
      return mergeByIdArray(before, generated, current, path);
    }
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
 * 提交前合并与写入确认后的现场同步共用同一约束。构图倍率低于原图适配大小时不可裁切铺满；
 * 若并发合并导致开放声场出现失效引用或越界，则安全回退至现场手调声场并记为冲突。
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
  if (merged.value.audioDsp !== undefined && validateAudioDsp(merged.value.audioDsp).length > 0) {
    merged.value = { ...merged.value, audioDsp: live.audioDsp };
    if (!merged.conflicts.includes('audioDsp')) merged.conflicts.push('audioDsp');
  }
  return merged;
};
