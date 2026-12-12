const equal = (left: unknown, right: unknown): boolean => JSON.stringify(left) === JSON.stringify(right);
const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * 按字段合并提交时的场景、导演草稿和当前手调状态。数组具有顺序语义，整体比较。
 */
export const mergeDirectorDraft = <T>(base: T, draft: T, live: T): { value: T; conflicts: string[] } => {
  const conflicts: string[] = [];
  const merge = (before: unknown, generated: unknown, current: unknown, path: string): unknown => {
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
