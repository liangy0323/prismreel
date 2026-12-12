import type { LyricLine, LyricWordSpan } from '@prismreel/shared';

import type { EditorialLyricPhrases, LyricTimelineState } from '@/types';

/**
 * 单句歌词切换时的确定性弹簧滚动过渡时长（秒）
 */
const LYRIC_TRANSITION_DURATION_SEC = 0.44;

/**
 * 匹配标准 LRC 行级时间标签（支持 `[mm:ss]`、`[mm:ss.xx]`、`[mm:ss.xxx]` 与冒号小数位）
 */
const LRC_TAG_REGEX = /\[(\d{1,3}):([0-5]?\d)(?:[.:](\d{1,4}))?\]/g;

/**
 * 匹配增强型逐字 LRC 内联时间标签（如 `<00:12.35>`）
 */
const ENHANCED_WORD_TAG_REGEX = /<(\d{1,3}):([0-5]?\d)(?:[.:](\d{1,4}))?>/g;

/**
 * 匹配 LRC 元数据头标签（如 `[ti:]`、`[ar:]`、`[al:]`、`[by:]`、`[offset:]`）
 */
const LRC_META_LINE_REGEX = /^\[[a-zA-Z]+:[^\]]*\]$/;

/**
 * 将秒数格式化为标准 `mm:ss.xx` 时间戳文本（供行级 `[mm:ss.xx]` 与逐字 `<mm:ss.xx>` 共用）
 */
const formatLrcStamp = (rawSec: number): string => {
  const safeSec = Math.max(0, Number.isFinite(rawSec) ? rawSec : 0);
  const minutes = Math.floor(safeSec / 60);
  const remain = safeSec - minutes * 60;
  const wholeSec = Math.floor(remain);
  const centis = Math.round((remain - wholeSec) * 100);
  const adjustedWhole = centis >= 100 ? wholeSec + 1 : wholeSec;
  const adjustedCentis = centis >= 100 ? 0 : centis;
  const mm = String(minutes).padStart(2, '0');
  const ss = String(adjustedWhole).padStart(2, '0');
  const cc = String(adjustedCentis).padStart(2, '0');
  return `${mm}:${ss}.${cc}`;
};

/**
 * 解析单行内容中的增强型逐字 `<mm:ss.xx>` 标签，分离干净纯文本与精确逐字时间片
 */
const parseEnhancedWords = (rawContent: string, lineStartSec: number): { text: string; words?: LyricWordSpan[] } => {
  ENHANCED_WORD_TAG_REGEX.lastIndex = 0;
  const tokens: { startSec: number; index: number; endIndex: number }[] = [];
  let match = ENHANCED_WORD_TAG_REGEX.exec(rawContent);
  while (match !== null) {
    const minutes = Number(match[1] ?? 0);
    const seconds = Number(match[2] ?? 0);
    const fracRaw = match[3] ?? '';
    const fracSec = fracRaw ? Number(fracRaw) / Math.pow(10, fracRaw.length) : 0;
    const totalSec = Math.round((minutes * 60 + seconds + fracSec) * 1000) / 1000;
    if (Number.isFinite(totalSec) && totalSec >= 0) {
      tokens.push({ startSec: totalSec, index: match.index, endIndex: match.index + match[0].length });
    }
    match = ENHANCED_WORD_TAG_REGEX.exec(rawContent);
  }

  if (tokens.length === 0) {
    return { text: rawContent.trim() };
  }

  const words: LyricWordSpan[] = [];
  const leading = rawContent.slice(0, tokens[0]!.index);
  if (leading) {
    words.push({
      startSec: Math.min(lineStartSec, tokens[0]!.startSec),
      endSec: tokens[0]!.startSec,
      text: leading,
    });
  }

  for (let i = 0; i < tokens.length; i += 1) {
    const current = tokens[i]!;
    const next = tokens[i + 1];
    const segText = rawContent.slice(current.endIndex, next ? next.index : rawContent.length);
    if (!segText) {
      continue;
    }
    const endSec = next ? Math.max(current.startSec + 0.05, next.startSec) : current.startSec + 0.45;
    words.push({
      startSec: current.startSec,
      endSec: Math.round(endSec * 1000) / 1000,
      text: segText,
    });
  }

  const cleanText = rawContent.replace(ENHANCED_WORD_TAG_REGEX, '').trim();
  return words.length > 0 ? { text: cleanText, words } : { text: cleanText };
};

/**
 * 解析标准 LRC 与增强型逐字 LRC 文本为按时间升序排列的单语歌词数组
 *
 * 支持单行多时间戳（如 `[00:12.00][01:02.50]副歌句`）与逐字时间标签（如 `[00:12.00]<00:12.00>潮<00:12.40>汐`）；
 * 自动忽略空白行与 `[ti:]` 等元数据头；若整段输入不含任何时间标签，则按每行 4.5 秒分配均匀预览时间戳。
 *
 * @param raw 原始 LRC 或纯文本歌词字符串
 */
export const parseLrcText = (raw: string): LyricLine[] => {
  if (!raw.trim()) {
    return [];
  }

  const offset = Number(/^\s*\[offset:\s*([+-]?\d+)\]\s*$/im.exec(raw)?.[1] ?? 0) / 1000;
  const shift = (time: number) => Math.max(0, Math.round((time - offset) * 1000) / 1000);
  const lines = raw.split(/\r?\n/);
  const timedResult: LyricLine[] = [];
  const plainLines: string[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      continue;
    }

    LRC_TAG_REGEX.lastIndex = 0;
    const timestamps: number[] = [];
    let match = LRC_TAG_REGEX.exec(trimmed);
    while (match !== null) {
      const minutes = Number(match[1] ?? 0);
      const seconds = Number(match[2] ?? 0);
      const fracRaw = match[3] ?? '';
      const fracSec = fracRaw ? Number(fracRaw) / Math.pow(10, fracRaw.length) : 0;
      const totalSec = minutes * 60 + seconds + fracSec;
      if (Number.isFinite(totalSec) && totalSec >= 0) {
        timestamps.push(Math.round(totalSec * 1000) / 1000);
      }
      match = LRC_TAG_REGEX.exec(trimmed);
    }

    if (timestamps.length > 0) {
      const rawContent = trimmed.replace(LRC_TAG_REGEX, '').trim();
      if (!rawContent) {
        continue;
      }
      for (const timeSec of timestamps) {
        const enhanced = parseEnhancedWords(rawContent, timeSec);
        if (!enhanced.text) {
          continue;
        }
        timedResult.push({
          timeSec: shift(timeSec),
          text: enhanced.text,
          ...(enhanced.words && timestamps.length === 1
            ? {
                words: enhanced.words.map((word) => ({
                  ...word,
                  startSec: shift(word.startSec),
                  endSec: shift(word.endSec),
                })),
              }
            : {}),
        });
      }
      continue;
    }

    if (!trimmed.startsWith('[') && !LRC_META_LINE_REGEX.test(trimmed)) {
      plainLines.push(trimmed);
    }
  }

  if (timedResult.length > 0) {
    const grouped: LyricLine[] = [];
    for (const line of timedResult.sort((left, right) => left.timeSec - right.timeSec)) {
      const previous = grouped.at(-1);
      if (previous && previous.timeSec === line.timeSec) {
        if (!previous.text) previous.text = line.text;
        else if (line.text && previous.text !== line.text && previous.translation !== line.text) {
          previous.translation = previous.translation ? previous.translation + ' / ' + line.text : line.text;
        }
      } else grouped.push(line);
    }
    return grouped;
  }

  return plainLines.map((text, index) => ({
    timeSec: Math.round(index * 4.5 * 100) / 100,
    text,
  }));
};

/**
 * 将单语歌词时间轴格式化为标准 `[mm:ss.xx]`（含增强型 `<mm:ss.xx>` 逐字标签无损往返）LRC 文本
 *
 * @param lyrics 歌词数组
 */
export const formatLrcText = (lyrics: readonly LyricLine[]): string => {
  if (lyrics.length === 0) {
    return '';
  }

  return lyrics
    .map((line) => {
      const head = `[${formatLrcStamp(line.timeSec)}]`;
      if (line.words && line.words.length > 0) {
        const body = line.words.map((word) => `<${formatLrcStamp(word.startSec)}>${word.text}`).join('');
        return `${head}${body}`;
      }
      return `${head}${line.text}`;
    })
    .join('\n');
};

/**
 * 确定性弹簧缓出函数（闭式数学曲线，零帧间状态）
 */
const easeOutSpring = (progress: number): number => {
  const clamped = Math.min(1, Math.max(0, progress));
  return 1 - Math.pow(1 - clamped, 3.4);
};

/**
 * 计算单个字符在人声吟唱流光扫色中的相对视觉权重（中文 1.0、拉丁字符 0.56、顿号/逗号 0.85 微停顿）
 */
const getCharVocalWeight = (ch: string): number => {
  if (/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(ch)) {
    return 1.0;
  }
  if (/[，,、；;。！？!?:：—–]/.test(ch)) {
    return 0.85;
  }
  if (/\s/.test(ch)) {
    return 0.3;
  }
  return 0.56;
};

/**
 * 确定性计算单句歌词在指定时刻的流光扫色归一化进度（0~1）
 *
 * - 若携带增强型逐字时间片 `line.words`，严格按逐字时刻分段插值；
 * - 若为普通逐行 LRC，基于句间时长与中英文字符演唱权重自动推导自然流畅的扫色进度。
 *
 * @param line 当前激活歌词行
 * @param nextLineTimeSec 下一句起始时间（无下一句时传 null）
 * @param shiftedTime 扣减偏移后的当前渲染时刻（秒）
 */
export const computeLineSweepProgress = (
  line: LyricLine,
  nextLineTimeSec: number | null,
  shiftedTime: number
): { lineProgress: number; lineDurationSec: number } => {
  const defaultSpan = nextLineTimeSec !== null ? Math.max(0.8, nextLineTimeSec - line.timeSec) : 4.2;
  const naturalDuration = Math.min(6.4, Math.max(1.15, defaultSpan));

  if (shiftedTime <= line.timeSec) {
    return { lineProgress: 0, lineDurationSec: naturalDuration };
  }

  // 1. 增强型逐字 LRC 精确逐字驱动
  if (line.words && line.words.length > 0) {
    const weights = line.words.map((word) => {
      let sum = 0;
      for (const ch of word.text) {
        sum += getCharVocalWeight(ch);
      }
      return Math.max(0.5, sum);
    });
    const totalWeight = weights.reduce((acc, val) => acc + val, 0);
    const lastWord = line.words[line.words.length - 1]!;
    const wordSpanDuration = Math.max(0.4, lastWord.endSec - line.words[0]!.startSec);

    let accumulated = 0;
    for (let i = 0; i < line.words.length; i += 1) {
      const word = line.words[i]!;
      const weight = weights[i]!;
      if (shiftedTime <= word.startSec) {
        return {
          lineProgress: Math.min(1, Math.max(0, accumulated / totalWeight)),
          lineDurationSec: wordSpanDuration,
        };
      }
      if (shiftedTime < word.endSec) {
        const localFrac = (shiftedTime - word.startSec) / Math.max(0.04, word.endSec - word.startSec);
        return {
          lineProgress: Math.min(1, Math.max(0, (accumulated + weight * localFrac) / totalWeight)),
          lineDurationSec: wordSpanDuration,
        };
      }
      accumulated += weight;
    }
    return { lineProgress: 1, lineDurationSec: wordSpanDuration };
  }

  // 2. 普通逐行 LRC 智能字符加权流光推导（末段留 10% 尾韵停顿，节奏感贴合人声咬字）
  const activeSweepSec = Math.max(0.75, naturalDuration * 0.9);
  const elapsed = shiftedTime - line.timeSec;
  if (elapsed >= activeSweepSec) {
    return { lineProgress: 1, lineDurationSec: naturalDuration };
  }

  const chars = [...line.text];
  if (chars.length <= 1) {
    return {
      lineProgress: Math.min(1, Math.max(0, elapsed / activeSweepSec)),
      lineDurationSec: naturalDuration,
    };
  }

  // 按字符视觉与节奏权重构造平滑累加曲线，在标点处产生极自然的微顿感
  const charWeights = chars.map(getCharVocalWeight);
  const totalVocalWeight = charWeights.reduce((acc, w) => acc + w, 0);
  const targetVocalWeight = (elapsed / activeSweepSec) * totalVocalWeight;

  // 视觉宽度占比（中文宽 1.0、拉丁宽 0.56、空格 0.32）用于精确对应画布 X 坐标扫色头位置
  const visualWidths = chars.map((ch) =>
    /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(ch) ? 1.0 : /\s/.test(ch) ? 0.32 : 0.56
  );
  const totalVisualWidth = visualWidths.reduce((acc, w) => acc + w, 0);

  let vocalAcc = 0;
  let visualAcc = 0;
  for (let i = 0; i < chars.length; i += 1) {
    const vw = charWeights[i]!;
    const visW = visualWidths[i]!;
    if (vocalAcc + vw >= targetVocalWeight) {
      const local = (targetVocalWeight - vocalAcc) / Math.max(0.01, vw);
      const rawProgress = (visualAcc + visW * local) / Math.max(0.01, totalVisualWidth);
      return {
        lineProgress: Math.min(1, Math.max(0, rawProgress)),
        lineDurationSec: naturalDuration,
      };
    }
    vocalAcc += vw;
    visualAcc += visW;
  }

  return { lineProgress: 1, lineDurationSec: naturalDuration };
};

/**
 * 将单句歌词智能拆分为「杂志潮流爆发排版」的上层铺垫短语（lead）与核心爆发大字（hero）
 *
 * 严格遵循不截断英文单词、优先按逗号/顿号/分号/破折号切分、短句直接整句大字爆发的排版美学法则。
 *
 * @param rawText 单句歌词纯文本
 */
export const splitEditorialPhrases = (rawText: string): EditorialLyricPhrases => {
  const text = rawText.trim();
  if (!text) {
    return { lead: '', hero: '' };
  }

  // 1. 优先按中文/英文自然停顿标点切分，呈现清晰的呼吸起承转合
  const pauseMatch = /^(.{2,}?)[，,、；;—–]+\s*(.{2,})$/.exec(text);
  if (pauseMatch?.[1] && pauseMatch[2]) {
    return {
      lead: pauseMatch[1].trim(),
      hero: pauseMatch[2].trim(),
    };
  }

  // 2. 英文或带空格词组：按词边界切分，绝不拦腰劈断英文单词
  if (/\s+/.test(text)) {
    const words = text.split(/\s+/).filter(Boolean);
    if (words.length <= 3) {
      return { lead: '', hero: text };
    }
    const splitIdx = Math.max(1, Math.floor(words.length * 0.44));
    return {
      lead: words.slice(0, splitIdx).join(' '),
      hero: words.slice(splitIdx).join(' '),
    };
  }

  // 3. 纯中文连贯长句：<= 7 字直接整句大字冲击；>= 8 字按 40% / 60% 黄金视觉比例拆分两层
  const chars = [...text];
  if (chars.length <= 7) {
    return { lead: '', hero: text };
  }

  const splitAt = Math.max(3, Math.min(chars.length - 3, Math.round(chars.length * 0.42)));
  return {
    lead: chars.slice(0, splitAt).join(''),
    hero: chars.slice(splitAt).join(''),
  };
};

/**
 * 根据当前渲染时刻与时间偏移计算确定性歌词聚焦行、平滑滚动索引与流光扫色进度
 *
 * 严格遵循 `renderAt(t)` 确定性原则：给定相同的 `(lyrics, timeSec, offsetSec)`，
 * 无论正播、拖拽进度条还是离线步进导出，结果必然完全一致。
 *
 * @param lyrics 已按时间升序排列的单语歌词数组
 * @param timeSec 当前渲染时刻（秒）
 * @param offsetSec 用户设置的歌词时间偏移（秒，正值延后出现，负值提前出现）
 */
export const findLyricIndex = (lines: readonly LyricLine[], timeSec: number): number => {
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    if (lines[index]!.timeSec <= timeSec) return index;
  }
  return -1;
};

/**
 * 按播放时间计算歌词高亮行、展示行及切换进度。
 */
export const resolveLyricTimelineState = (
  lyrics: readonly LyricLine[],
  timeSec: number,
  offsetSec = 0
): LyricTimelineState => {
  if (lyrics.length === 0) {
    return {
      activeIndex: -1,
      displayIndex: -1,
      transitionProgress: 1,
      lineProgress: 0,
      lineDurationSec: 4,
    };
  }

  const shiftedTime = timeSec - offsetSec;
  const activeIndex = findLyricIndex(lyrics, shiftedTime);
  if (activeIndex < 0) {
    return { activeIndex: -1, displayIndex: -1, transitionProgress: 1, lineProgress: 0, lineDurationSec: 4 };
  }

  const currentLine = lyrics[activeIndex]!;
  const nextLine = lyrics[activeIndex + 1];
  const sweep = computeLineSweepProgress(currentLine, nextLine ? nextLine.timeSec : null, shiftedTime);

  if (activeIndex === 0) {
    const elapsed = Math.max(0, shiftedTime - currentLine.timeSec);
    const transitionProgress = easeOutSpring(elapsed / LYRIC_TRANSITION_DURATION_SEC);
    return {
      activeIndex: 0,
      displayIndex: 0,
      transitionProgress,
      lineProgress: sweep.lineProgress,
      lineDurationSec: sweep.lineDurationSec,
    };
  }

  const prevLine = lyrics[activeIndex - 1]!;
  const gapSec = Math.max(0.12, currentLine.timeSec - prevLine.timeSec);
  const transitionWindow = Math.min(LYRIC_TRANSITION_DURATION_SEC, gapSec * 0.72);
  const elapsed = Math.max(0, shiftedTime - currentLine.timeSec);
  const transitionProgress = easeOutSpring(elapsed / transitionWindow);

  return {
    activeIndex,
    displayIndex: activeIndex - 1 + transitionProgress,
    transitionProgress,
    lineProgress: sweep.lineProgress,
    lineDurationSec: sweep.lineDurationSec,
  };
};
