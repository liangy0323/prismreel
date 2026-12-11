import type { AudioTrimRange } from '@prismreel/shared';

/**
 * 解析当前生效的合法时长与裁剪起止区间
 *
 * @param durationSec 原始音频时长（秒）
 * @param trim 可选裁剪配置
 */
export const resolveEffectiveClipBounds = (
  durationSec?: number,
  trim?: AudioTrimRange | null
): { durationSec: number; trimStartSec: number; trimEndSec: number } => {
  const safeDuration = typeof durationSec === 'number' && Number.isFinite(durationSec) ? Math.max(0, durationSec) : 0;

  const rawStart = trim && Number.isFinite(trim.startSec) ? Math.max(0, trim.startSec) : 0;
  const trimStartSec = Math.min(rawStart, Math.max(0, safeDuration - 1));
  const rawEnd = trim && Number.isFinite(trim.endSec) && trim.endSec > trimStartSec ? trim.endSec : safeDuration;
  const trimEndSec = Math.min(safeDuration, Math.max(trimStartSec + 1, rawEnd));

  return {
    durationSec: safeDuration,
    trimStartSec,
    trimEndSec,
  };
};
