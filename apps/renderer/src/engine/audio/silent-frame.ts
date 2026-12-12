import type { AudioTrimRange } from '@prismreel/shared';
import type { EngineAudioFrame } from '@/types';
import { resolveEffectiveClipBounds } from './clip-bounds';
import { AUDIO_SPECTRUM_BANDS } from './pcm-analyzer';

const SILENT_SPECTRUM = Object.freeze(new Array<number>(AUDIO_SPECTRUM_BANDS).fill(0));

/**
 * 没有音轨时只提供时长与裁剪范围，动画仍按场景时钟运行。
 * 频谱只读共享，返回的帧可由导出链路独立调整音效增益。
 */
export const createSilentAudioFrame = (durationSec: number, trim?: AudioTrimRange | null): EngineAudioFrame => ({
  ...resolveEffectiveClipBounds(durationSec, trim),
  bass: 0,
  mid: 0,
  high: 0,
  beat: 0,
  pan: 0,
  spectrum: SILENT_SPECTRUM,
});
