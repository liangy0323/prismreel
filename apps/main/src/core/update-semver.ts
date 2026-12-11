/**
 * 语义化版本号解析结果（遵循 SemVer 2.0.0 核心规则）
 */
export interface ParsedSemVer {
  /**
   * 主版本号
   */
  major: number;

  /**
   * 次版本号
   */
  minor: number;

  /**
   * 修订版本号
   */
  patch: number;

  /**
   * 预发布标识符列表（正式版本为空数组）
   */
  prerelease: readonly (number | string)[];
}

const SEMVER_PATTERN = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;
const NUMERIC_IDENTIFIER_PATTERN = /^(0|[1-9]\d*)$/;
const PRERELEASE_IDENTIFIER_PATTERN = /^[0-9A-Za-z-]+$/;

/**
 * 解析语义化版本号字符串（允许可选前置 v，并自动忽略 +build 元数据）
 *
 * @param raw 待解析的原始版本号字符串。
 * @returns 合法时返回结构化结果，不合法时返回 null。
 */
export const parseSemVer = (raw: string): ParsedSemVer | null => {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 64) {
    return null;
  }

  const match = SEMVER_PATTERN.exec(trimmed);
  if (!match) {
    return null;
  }

  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (!Number.isSafeInteger(major) || !Number.isSafeInteger(minor) || !Number.isSafeInteger(patch)) {
    return null;
  }

  const prereleaseRaw = match[4];
  if (!prereleaseRaw) {
    return { major, minor, patch, prerelease: [] };
  }

  const parts = prereleaseRaw.split('.');
  const prerelease: (number | string)[] = [];
  for (const part of parts) {
    if (!part || !PRERELEASE_IDENTIFIER_PATTERN.test(part)) {
      return null;
    }
    if (/^\d+$/.test(part)) {
      if (!NUMERIC_IDENTIFIER_PATTERN.test(part)) {
        return null;
      }
      const num = Number(part);
      if (!Number.isSafeInteger(num)) {
        return null;
      }
      prerelease.push(num);
    } else {
      prerelease.push(part);
    }
  }

  return { major, minor, patch, prerelease };
};

/**
 * 比较两个合法语义化版本号的大小关系（严格按 SemVer 2.0.0 优先级规则）
 *
 * @param a 左侧版本号字符串。
 * @param b 右侧版本号字符串。
 * @returns a > b 返回 1，a < b 返回 -1，相等或存在非法版本号时返回 0。
 */
export const compareSemVer = (a: string, b: string): -1 | 0 | 1 => {
  const left = parseSemVer(a);
  const right = parseSemVer(b);
  if (!left || !right) {
    return 0;
  }

  if (left.major !== right.major) return left.major > right.major ? 1 : -1;
  if (left.minor !== right.minor) return left.minor > right.minor ? 1 : -1;
  if (left.patch !== right.patch) return left.patch > right.patch ? 1 : -1;

  const leftPre = left.prerelease;
  const rightPre = right.prerelease;
  if (leftPre.length === 0 && rightPre.length === 0) return 0;
  if (leftPre.length === 0) return 1;
  if (rightPre.length === 0) return -1;

  const len = Math.max(leftPre.length, rightPre.length);
  for (let i = 0; i < len; i += 1) {
    const l = leftPre[i];
    const r = rightPre[i];
    if (l === undefined) return -1;
    if (r === undefined) return 1;
    if (l === r) continue;

    const lIsNum = typeof l === 'number';
    const rIsNum = typeof r === 'number';
    if (lIsNum && rIsNum) {
      return l > r ? 1 : -1;
    }
    if (lIsNum !== rIsNum) {
      return lIsNum ? -1 : 1;
    }
    return l > r ? 1 : -1;
  }

  return 0;
};

/**
 * 判断远端版本是否严格高于当前客户端版本
 *
 * @param remoteVersion 远端清单声明的版本号。
 * @param currentVersion 当前运行的客户端版本号。
 * @returns 两个版本均合法且远端版本严格更新时返回 true。
 */
export const isNewerSemVer = (remoteVersion: string, currentVersion: string): boolean => {
  if (!parseSemVer(remoteVersion) || !parseSemVer(currentVersion)) {
    return false;
  }
  return compareSemVer(remoteVersion, currentVersion) > 0;
};
