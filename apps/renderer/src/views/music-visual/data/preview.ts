import {
  MUSIC_VISUAL_FLAGSHIPS,
  MUSIC_VISUAL_FLAGSHIP_SHADER_IDS,
  MUSIC_VISUAL_ARCHIVED_SHADER_IDS,
} from '@prismreel/shared';
import type { MusicVisualShaderId } from '@prismreel/shared';
import type {
  AspectRatio,
  MusicAudioFxPreset,
  MusicCoverAnchor,
  MusicCoverStyle,
  MusicPostFxConfig,
  MusicPostFxPreset,
  MusicScenePalette,
} from '@/types';

/**
 * 将秒数格式化为 mm:ss
 */
export const formatTimecode = (sec: number): string => {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
};

/**
 * 将秒数格式化为高精度 mm:ss.cc（两位百分秒，配合 u-tabular 防止跳动）
 */
export const formatPreciseTimecode = (sec: number): string => {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const mins = Math.floor(safe / 60);
  const wholeSecs = Math.floor(safe % 60);
  const centi = Math.floor((safe - Math.floor(safe)) * 100);
  return `${String(mins).padStart(2, '0')}:${String(wholeSecs).padStart(2, '0')}.${String(centi).padStart(2, '0')}`;
};

/**
 * 将 mm:ss 文本解析为秒数
 */
export const parseDurationLabel = (label: string): number => {
  const parts = label.split(':').map((part) => Number(part));
  if (parts.length === 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
    return Math.max(15, parts[0]! * 60 + parts[1]!);
  }
  return 180;
};

/**
 * 在 PCM 波形数组中查找指定时长内能量最高的高潮片段窗口
 */
export const findLoudestWindow = (
  peaks: readonly number[],
  durationSec: number,
  windowSec: number
): { startSec: number; endSec: number } => {
  const safeDuration = Math.max(1, durationSec);
  const clampedWin = Math.min(safeDuration, Math.max(3, windowSec));
  if (peaks.length === 0 || clampedWin >= safeDuration) {
    return { startSec: 0, endSec: Math.round(safeDuration * 10) / 10 };
  }

  const winBars = Math.max(1, Math.round((clampedWin / safeDuration) * peaks.length));
  let bestSum = -1;
  let bestStartIdx = 0;
  let running = 0;

  for (let i = 0; i < peaks.length; i += 1) {
    running += peaks[i] ?? 0;
    if (i >= winBars) {
      running -= peaks[i - winBars] ?? 0;
    }
    if (i >= winBars - 1 && running > bestSum) {
      bestSum = running;
      bestStartIdx = i - winBars + 1;
    }
  }

  const startSec = Math.round((bestStartIdx / peaks.length) * safeDuration * 10) / 10;
  const endSec = Math.round(Math.min(safeDuration, startSec + clampedWin) * 10) / 10;
  return { startSec, endSec };
};

/**
 * 还原当前旗舰的定稿色板，其他舞台使用中性默认色板。
 */
export const resolveDefaultPalette = (shaderId: MusicVisualShaderId | null): MusicScenePalette => {
  const flagship =
    MUSIC_VISUAL_FLAGSHIP_SHADER_IDS.find((id) => id === shaderId) ??
    MUSIC_VISUAL_ARCHIVED_SHADER_IDS.find((id) => id === shaderId);
  return flagship
    ? { ...MUSIC_VISUAL_FLAGSHIPS[flagship].palette }
    : {
        bg: '#111116',
        c1: '#333443',
        c2: '#747687',
        accent: '#d3d4dd',
      };
};

/**
 * 只在指令明确且无冲突时给出目标画幅。
 */
export const resolvePromptAspectRatio = (prompt: string): AspectRatio | undefined => {
  const portrait = /9\s*[:：]\s*16|竖屏|抖音/.test(prompt);
  const landscape = /16\s*[:：]\s*9|横屏/.test(prompt);
  const square = /1\s*[:：]\s*1|方屏/.test(prompt);
  if (Number(portrait) + Number(landscape) + Number(square) !== 1) return undefined;
  return portrait ? '9:16' : landscape ? '16:9' : '1:1';
};

/**
 * 制作台选择本地素材时传给文件选择器的类型过滤条件。
 */
export const MUSIC_PREVIEW_ACCEPT = [
  'audio/*',
  'image/*',
  '.mp3',
  '.wav',
  '.flac',
  '.aac',
  '.m4a',
  '.ogg',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.lrc',
];

/**
 * 7 态多维空间与氛围声场预设清单
 */
export const AUDIO_FX_PRESETS: readonly {
  id: MusicAudioFxPreset;
  label: string;
  shortLabel: string;
  subtitle: string;
  defaultIntensity: number;
}[] = [
  {
    id: 'off',
    label: '原声高保真',
    shortLabel: '原声',
    subtitle: '纯净无损立体声直出，保留原始混音动态',
    defaultIntensity: 0,
  },
  {
    id: '8d-orbit',
    label: '8D 环绕声场',
    shortLabel: '8D',
    subtitle: '耳机 360° 平滑环绕，联动画面光向与悬浮卡偏转',
    defaultIntensity: 0.72,
  },
  {
    id: 'concert-hall',
    label: 'Live 万人场馆',
    shortLabel: 'Live',
    subtitle: '宽声场体育馆脉冲混响 + 温暖空气感',
    defaultIntensity: 0.7,
  },
  {
    id: 'lofi-vinyl',
    label: '深夜黑胶 Lo-Fi',
    shortLabel: 'Lo-Fi',
    subtitle: '温润中频染色 + 细腻黑胶质感，治愈电台氛围',
    defaultIntensity: 0.68,
  },
  {
    id: 'slowed-reverb',
    label: 'Slowed + Reverb',
    shortLabel: 'Slowed',
    subtitle: '降速降调 + 深邃大混响，歌词与成片时长自动锁相',
    defaultIntensity: 0.76,
  },
  {
    id: 'muffled-room',
    label: '隔壁房间 / 车内',
    shortLabel: '闷响',
    subtitle: '温暖低通隔墙闷响 + 近场反射，雨夜沉浸神效',
    defaultIntensity: 0.72,
  },
  {
    id: 'bass-boost',
    label: '超重低音',
    shortLabel: '重低音',
    subtitle: '80Hz 动态增强 + 智能限幅，同步放大鼓点冲击',
    defaultIntensity: 0.74,
  },
];

/**
 * 3 档电影后期与虚拟镜头预设
 */
export const POST_FX_PRESETS: readonly {
  id: MusicPostFxPreset;
  label: string;
  subtitle: string;
  defaults: Omit<MusicPostFxConfig, 'preset'>;
}[] = [
  {
    id: 'clean',
    label: '纯净原画',
    subtitle: '零后期直出，极致清爽',
    defaults: { bloom: 0, grain: 0, chromaticOnBeat: 0, cameraPunch: 0 },
  },
  {
    id: 'cinema',
    label: '电影胶片',
    subtitle: '柔光泛光 · 35mm 颗粒',
    defaults: { bloom: 0.44, grain: 0.28, chromaticOnBeat: 0.24, cameraPunch: 0.4 },
  },
  {
    id: 'live-punch',
    label: '高能现场',
    subtitle: '强泛光 · 强拍色散脉冲',
    defaults: { bloom: 0.78, grain: 0.34, chromaticOnBeat: 0.68, cameraPunch: 0.78 },
  },
];

/**
 * 3 种电影级智能封面前景融合形态
 */
export const COVER_STYLE_PRESETS: readonly {
  id: MusicCoverStyle;
  label: string;
  subtitle: string;
}[] = [
  { id: 'floating-card', label: '3D 悬浮卡', subtitle: '微透视玻璃卡 · 随 8D 偏转' },
  { id: 'vinyl-sleeve', label: '黑胶封套', subtitle: '真封面封套 + 旋转黑胶' },
  { id: 'corner-badge', label: '电影徽标', subtitle: '紧凑角标 · 避让中心主体' },
];

/**
 * 智能封面 7 方位构图锚点选项
 */
export const COVER_ANCHOR_OPTIONS: readonly { id: MusicCoverAnchor; label: string }[] = [
  { id: 'top-left', label: '左上' },
  { id: 'top-right', label: '右上' },
  { id: 'center-top', label: '中上' },
  { id: 'center-left', label: '左侧' },
  { id: 'bottom-left', label: '左下' },
  { id: 'bottom-right', label: '右下' },
  { id: 'center', label: '居中' },
];
