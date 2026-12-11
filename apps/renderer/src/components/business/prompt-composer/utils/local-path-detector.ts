import type { DetectedLocalImagePath } from '@/types';

const IMAGE_EXT_PATTERN = /\.(png|jpe?g|webp)$/i;

const extractFileName = (filePath: string): string => {
  const segments = filePath.split(/[\\/]/).filter(Boolean);
  return segments[segments.length - 1] ?? filePath;
};

/**
 * 探测用户在创作输入框中粘贴的本机图片绝对路径（仅用于显式「导入这张图」确认条，绝不静默读盘）
 */
export const detectLocalImagePathsInText = (text: string): DetectedLocalImagePath[] => {
  if (!text.trim()) {
    return [];
  }

  const results: DetectedLocalImagePath[] = [];
  const seenPaths = new Set<string>();

  const pushCandidate = (rawMatch: string, innerPath: string): void => {
    const cleaned = innerPath.trim();
    if (!cleaned || !IMAGE_EXT_PATTERN.test(cleaned)) {
      return;
    }
    const key = cleaned.toLowerCase();
    if (seenPaths.has(key)) {
      return;
    }
    seenPaths.add(key);
    results.push({
      rawMatch,
      normalizedPath: cleaned,
      fileName: extractFileName(cleaned),
    });
  };

  const quotedPattern = /(["'“”‘’])((?:[a-zA-Z]:[\\/]|\/)[^"'“”‘’\r\n]+?\.(?:png|jpe?g|webp))\1/gi;
  let masked = text;
  for (const match of text.matchAll(quotedPattern)) {
    const rawMatch = match[0];
    const innerPath = match[2];
    if (rawMatch && innerPath) {
      pushCandidate(rawMatch, innerPath);
      masked = masked.replace(rawMatch, ' '.repeat(rawMatch.length));
    }
  }

  const bareWindowsPattern = /(?<![\w:/\\])([a-z]:[\\/][^\s"'“”‘’<>|?*\r\n]+?\.(?:png|jpe?g|webp))(?![\w\\/])/gi;
  for (const match of masked.matchAll(bareWindowsPattern)) {
    const rawMatch = match[1];
    if (rawMatch) {
      pushCandidate(rawMatch, rawMatch);
      masked = masked.replace(rawMatch, ' '.repeat(rawMatch.length));
    }
  }

  const barePosixPattern =
    /(?:^|[\s,，；;])(\/(?:Users|home|tmp|var|mnt|Volumes|opt|srv)\/[^\s"'“”‘’<>|?*\r\n]+?\.(?:png|jpe?g|webp))(?![\w\\/])/gi;
  for (const match of masked.matchAll(barePosixPattern)) {
    const rawMatch = match[1];
    if (rawMatch) {
      pushCandidate(rawMatch, rawMatch);
    }
  }

  return results;
};

/**
 * 用户确认导入路径图片后，从输入框文本中剥离原始路径片段并规整空白换行
 */
export const removeDetectedPathFromText = (text: string, rawMatch: string): string => {
  if (!text || !rawMatch) {
    return text;
  }
  return text
    .replace(rawMatch, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join('\n')
    .trim();
};
