/**
 * 移除文本中可识别的本地绝对路径并合并多余空白。
 */
export const stripLocalPathsFromText = (raw: string): string => {
  if (!raw) {
    return '';
  }

  return (
    raw
      // 1. 引号包裹的 Windows 或 POSIX 绝对路径（允许包含空格与中文）
      .replace(/["'“”‘’](?:[a-zA-Z]:[\\/]|\/)[^"'“”‘’\r\n]+["'“”‘’]/g, ' ')
      // 2. 非引号包裹的 Windows 盘符路径（匹配至换行或空白）
      .replace(/(?:^|[\s,，；;])([a-zA-Z]:[\\/][^\s"'<>|?*]+)/g, ' ')
      // 3. 非引号包裹的 POSIX 常见目录路径（如 /Users/... /home/... /tmp/...）
      .replace(/(?:^|[\s,，；;])(\/(?:Users|home|tmp|var|mnt|Volumes|opt|srv)\/[^\s"'<>|?*]+)/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
};
