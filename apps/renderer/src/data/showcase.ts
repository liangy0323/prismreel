import { ChartNoAxesCombined, Disc3, MonitorPlay, Zap } from '@lucide/vue';

import studioDataImg from '@/assets/images/showcase/studio-data.jpg';
import studioKineticImg from '@/assets/images/showcase/studio-kinetic.jpg';
import studioMusicImg from '@/assets/images/showcase/studio-music.jpg';
import studioScreenImg from '@/assets/images/showcase/studio-screen.jpg';
import type { StudioCardItem, StudioNavItem } from '@/layouts/types';

/**
 * 侧边栏场景工坊入口列表（与创作大厅四席工坊严格一一对应）
 */
export const STUDIO_NAV_LIST: readonly StudioNavItem[] = [
  {
    id: 'music-visual',
    label: '音乐视效',
    isReady: true,
    icon: Disc3,
    tooltip: '进入音乐视效工坊',
  },
  {
    id: 'beat-promo',
    label: '卡点宣发',
    isReady: false,
    icon: Zap,
    badge: '规划中',
    tooltip: '规划中 · 鼓点节拍与发布会大字报快闪',
  },
  {
    id: 'data-motion',
    label: '数据动态',
    isReady: false,
    icon: ChartNoAxesCombined,
    badge: '规划中',
    tooltip: '规划中 · 动态排行竞赛与图表生长视频',
  },
  {
    id: 'screen-polish',
    label: '录屏成片',
    isReady: false,
    icon: MonitorPlay,
    badge: '规划中',
    tooltip: '规划中 · 自动跟焦运镜与丝滑产品演示精修',
  },
];

/**
 * 「创作」首页上半区四席左图右文工坊横卡
 */
export const STUDIO_CARD_LIST: readonly StudioCardItem[] = [
  {
    id: 'music-visual',
    title: '音乐视效',
    description: '音频驱动光影与 3D 舞台',
    isReady: true,
    statusLabel: '立即可用',
    cover: studioMusicImg,
  },
  {
    id: 'beat-promo',
    title: '卡点宣发',
    description: '鼓点卡点与文字快闪成片',
    isReady: false,
    statusLabel: '规划中',
    cover: studioKineticImg,
  },
  {
    id: 'data-motion',
    title: '数据动态',
    description: '动态排行与图表生长视频',
    isReady: false,
    statusLabel: '规划中',
    cover: studioDataImg,
  },
  {
    id: 'screen-polish',
    title: '录屏成片',
    description: '智能跟焦与产品录屏精修',
    isReady: false,
    statusLabel: '规划中',
    cover: studioScreenImg,
  },
];

/**
 * 音乐视效起手页快捷创作意图建议
 */
export const MUSIC_STUDIO_QUICK_PROMPTS = [
  '根据歌曲节奏原创 2D 流体极光并开启电影胶片感',
  '搭建一台 3D 复古黑胶唱片机舞台，适配 9:16 竖屏',
  '用青玉水墨五重远山配清冷明月，缓慢推镜并保护居中歌词',
] as const;
