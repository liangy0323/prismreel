/**
 * 打包态下将 `app.asar` 内的 `ffmpeg-static` 二进制路径改写为 `app.asar.unpacked` 可执行路径（零 Electron 依赖）
 *
 * @param rawPath `ffmpeg-static` 返回的原始二进制路径
 * @param isPackaged 当前是否处于 Electron 打包运行态
 * @returns 可执行路径；入参为空时返回 null
 */
export const resolveUnpackedFfmpegPath = (rawPath: string | null | undefined, isPackaged: boolean): string | null => {
  if (!rawPath || typeof rawPath !== 'string') {
    return null;
  }
  const trimmed = rawPath.trim();
  if (!trimmed) {
    return null;
  }
  if (!isPackaged) {
    return trimmed;
  }
  return trimmed.replace(/app\.asar([\\/])/i, 'app.asar.unpacked$1');
};
