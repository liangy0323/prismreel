import { MUSIC_SECTION_KIND_META } from '@prismreel/shared';
import type { AudioTrimRange, DetectedAudioSection, LyricLine, MusicSectionKind } from '@prismreel/shared';

import type { AnalyzedAudioTrack } from '@/types';

import { resolveEffectiveClipBounds } from './clip-bounds';

/**
 * 计算区间 `[startSec, endSec]` 内的平均复合能量与低频峰值
 */
const measureRangeStats = (
  track: AnalyzedAudioTrack,
  startSec: number,
  endSec: number
): { avgEnergy: number; peakBass: number } => {
  const fps = Math.max(1, track.framesPerSec);
  const lo = Math.max(0, Math.min(track.frameCount - 1, Math.floor(startSec * fps)));
  const hi = Math.max(lo + 1, Math.min(track.frameCount, Math.ceil(endSec * fps)));

  let energySum = 0;
  let peakBass = 0;
  let count = 0;

  for (let i = lo; i < hi; i += 1) {
    const bass = track.bassTrack[i] ?? 0;
    const mid = track.midTrack[i] ?? 0;
    const beat = track.beatTrack[i] ?? 0;
    energySum += bass * 0.46 + mid * 0.34 + beat * 0.2;
    if (bass > peakBass) {
      peakBass = bass;
    }
    count += 1;
  }

  return {
    avgEnergy: count > 0 ? Math.round((energySum / count) * 1000) / 1000 : 0.4,
    peakBass: Math.round(peakBass * 1000) / 1000,
  };
};

/**
 * 将原始边界时间向 `±snapWindowSec` 范围内最强的鼓点瞬态对齐，确保切景精准踩在节拍上
 */
const snapBoundaryToNearestBeat = (
  track: AnalyzedAudioTrack,
  rawSec: number,
  minSec: number,
  maxSec: number,
  snapWindowSec = 0.55
): number => {
  const fps = Math.max(1, track.framesPerSec);
  const loSec = Math.max(minSec, rawSec - snapWindowSec);
  const hiSec = Math.min(maxSec, rawSec + snapWindowSec);
  const loIdx = Math.max(0, Math.min(track.frameCount - 1, Math.floor(loSec * fps)));
  const hiIdx = Math.max(loIdx, Math.min(track.frameCount - 1, Math.ceil(hiSec * fps)));

  let bestIdx = Math.round(rawSec * fps);
  let bestScore = -1;

  for (let i = loIdx; i <= hiIdx; i += 1) {
    const beat = track.beatTrack[i] ?? 0;
    const bass = track.bassTrack[i] ?? 0;
    const score = beat * 0.72 + bass * 0.28;
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  if (bestScore < 0.16) {
    return Math.round(rawSec * 10) / 10;
  }
  return Math.round((bestIdx / fps) * 10) / 10;
};

/**
 * 提取落在指定时间区间内的代表性歌词摘录（供 AI 整曲导演理解该段歌词意境）
 */
const pickLyricExcerptForRange = (
  lyrics: readonly LyricLine[] | undefined,
  startSec: number,
  endSec: number
): string | undefined => {
  if (!lyrics || lyrics.length === 0) {
    return undefined;
  }
  const matched = lyrics
    .filter((line) => line.timeSec >= startSec - 0.3 && line.timeSec < endSec - 0.2)
    .slice(0, 2)
    .map((line) => line.text.trim())
    .filter(Boolean);
  if (matched.length === 0) {
    return undefined;
  }
  return matched.join(' / ').slice(0, 96);
};

/**
 * 基于离线 PCM/FFT 低中频能量包络与频谱新奇度曲线，自动将曲目切分为情绪结构段
 * （前奏 `intro` / 主歌 `verse` / 预副歌 `pre-chorus` / 副歌爆发 `chorus` / 间奏 `bridge` / 尾奏 `outro`）
 *
 * 100% 纯 TS 确定性算法，零 DOM 依赖，同时适配 15 秒短视频高潮片段与 4 分钟完整单曲。
 *
 * @param track 离线分析完成的音轨特征
 * @param trim 可选当前生效裁剪区间（仅对生效裁剪片段切分）
 * @param lyrics 可选同步歌词数组（为每段注入对应歌词意境摘要）
 */
export const detectAudioSections = (
  track: AnalyzedAudioTrack,
  trim?: AudioTrimRange | null,
  lyrics?: readonly LyricLine[]
): DetectedAudioSection[] => {
  const bounds = resolveEffectiveClipBounds(track.durationSec, trim);
  const startSec = bounds.trimStartSec;
  const endSec = bounds.trimEndSec;
  const clipSpan = Math.max(1, endSec - startSec);

  // 极短片段（< 6s）保底切出 2 段（起势 → 爆发），长曲目按时长切分 3~6 段
  const targetSections = clipSpan < 7 ? 2 : clipSpan < 16 ? 3 : clipSpan < 45 ? 4 : clipSpan < 110 ? 5 : 6;
  const minSectionDur = Math.max(1.8, Math.min(8, (clipSpan / targetSections) * 0.55));

  // 1. 构造 0.5s 粒度的能量与新奇度（Novelty）序列
  const stepSec = Math.max(0.25, Math.min(0.8, clipSpan / 64));
  const stepCount = Math.max(4, Math.floor(clipSpan / stepSec));
  const energies = new Float64Array(stepCount);
  const novelties = new Float64Array(stepCount);

  for (let i = 0; i < stepCount; i += 1) {
    const t0 = startSec + i * stepSec;
    const t1 = Math.min(endSec, t0 + stepSec);
    energies[i] = measureRangeStats(track, t0, t1).avgEnergy;
  }

  // 多步窗新奇度：衡量前后约 2~3 秒的能量跃升与突变幅度
  const halfKern = Math.max(1, Math.min(4, Math.floor(stepCount / (targetSections * 2))));
  for (let i = halfKern; i < stepCount - halfKern; i += 1) {
    let leftAvg = 0;
    let rightAvg = 0;
    for (let k = 1; k <= halfKern; k += 1) {
      leftAvg += energies[i - k]!;
      rightAvg += energies[i + k]!;
    }
    leftAvg /= halfKern;
    rightAvg /= halfKern;
    const diff = rightAvg - leftAvg;
    // 略微加重能量上升突变权重，使副歌 Drop 进拍边界更精准
    novelties[i] = diff > 0 ? diff * 1.35 : Math.abs(diff) * 0.9;
  }

  // 2. 贪心选取 `targetSections - 1` 个满足最小间距的高新奇度切分点，并向鼓点对齐
  const boundaryCount = targetSections - 1;
  const rawCuts: number[] = [];

  for (let c = 0; c < boundaryCount; c += 1) {
    let bestStep = -1;
    let bestScore = -1;

    for (let i = 1; i < stepCount - 1; i += 1) {
      const candidateSec = startSec + i * stepSec;
      if (candidateSec - startSec < minSectionDur || endSec - candidateSec < minSectionDur) {
        continue;
      }
      if (rawCuts.some((existing) => Math.abs(existing - candidateSec) < minSectionDur)) {
        continue;
      }
      if (novelties[i]! > bestScore) {
        bestScore = novelties[i]!;
        bestStep = i;
      }
    }

    if (bestStep > 0 && bestScore > 0.015) {
      rawCuts.push(startSec + bestStep * stepSec);
    }
  }

  // 若曲目能量极平稳导致峰值不足，按黄金比例均匀补足分镜切点，保证仍有叙事节奏推进
  while (rawCuts.length < boundaryCount) {
    const sorted = [startSec, ...rawCuts.sort((a, b) => a - b), endSec];
    let widestIdx = 0;
    let widestSpan = -1;
    for (let i = 0; i < sorted.length - 1; i += 1) {
      const span = sorted[i + 1]! - sorted[i]!;
      if (span > widestSpan) {
        widestSpan = span;
        widestIdx = i;
      }
    }
    if (widestSpan < minSectionDur * 1.5) {
      break;
    }
    rawCuts.push(sorted[widestIdx]! + widestSpan * 0.5);
  }

  rawCuts.sort((a, b) => a - b);

  // 3. 将切分点微调对齐到最近鼓点并构造有序区间
  const snappedBounds: number[] = [Math.round(startSec * 10) / 10];
  for (let i = 0; i < rawCuts.length; i += 1) {
    const prevBound = snappedBounds[snappedBounds.length - 1]!;
    const nextLimit = i + 1 < rawCuts.length ? rawCuts[i + 1]! - minSectionDur * 0.45 : endSec - minSectionDur * 0.45;
    const minLimit = prevBound + minSectionDur * 0.45;
    const snapped = snapBoundaryToNearestBeat(track, rawCuts[i]!, minLimit, Math.max(minLimit, nextLimit));
    if (snapped > prevBound + 0.6 && snapped < endSec - 0.6) {
      snappedBounds.push(snapped);
    }
  }
  snappedBounds.push(Math.round(endSec * 10) / 10);

  // 4. 测量每段统计能量并依据能量分位 + 曲式位置标注标准情绪段落类型
  const rawSegments = [];
  for (let i = 0; i < snappedBounds.length - 1; i += 1) {
    const s0 = snappedBounds[i]!;
    const s1 = snappedBounds[i + 1]!;
    const stats = measureRangeStats(track, s0, s1);
    rawSegments.push({
      startSec: s0,
      endSec: s1,
      avgEnergy: stats.avgEnergy,
      peakBass: stats.peakBass,
    });
  }

  let maxEnergyIdx = 0;
  let maxEnergy = -1;
  let avgAll = 0;
  for (let i = 0; i < rawSegments.length; i += 1) {
    avgAll += rawSegments[i]!.avgEnergy;
    if (rawSegments[i]!.avgEnergy > maxEnergy) {
      maxEnergy = rawSegments[i]!.avgEnergy;
      maxEnergyIdx = i;
    }
  }
  avgAll /= Math.max(1, rawSegments.length);

  const count = rawSegments.length;
  const kinds: MusicSectionKind[] = new Array<MusicSectionKind>(count).fill('verse');

  for (let i = 0; i < count; i += 1) {
    const seg = rawSegments[i]!;
    if (i === maxEnergyIdx || (seg.avgEnergy >= maxEnergy * 0.9 && seg.avgEnergy > avgAll * 1.08 && i > 0)) {
      kinds[i] = 'chorus';
    } else if (i === 0) {
      kinds[i] = seg.avgEnergy >= maxEnergy * 0.92 ? 'chorus' : 'intro';
    } else if (i === count - 1) {
      kinds[i] = seg.avgEnergy >= maxEnergy * 0.9 ? 'chorus' : 'outro';
    } else if (i === maxEnergyIdx - 1 && count >= 4) {
      kinds[i] = 'pre-chorus';
    } else if (i > maxEnergyIdx && i < count - 1) {
      kinds[i] = 'bridge';
    } else {
      kinds[i] = 'verse';
    }
  }

  return rawSegments.map((seg, index) => {
    const kind = kinds[index]!;
    const meta = MUSIC_SECTION_KIND_META[kind];
    const lyricExcerpt = pickLyricExcerptForRange(lyrics, seg.startSec, seg.endSec);
    return {
      id: `section-${index + 1}`,
      kind,
      label: meta.label,
      startSec: seg.startSec,
      endSec: seg.endSec,
      avgEnergy: seg.avgEnergy,
      peakBass: seg.peakBass,
      ...(lyricExcerpt ? { lyricExcerpt } : {}),
    };
  });
};
