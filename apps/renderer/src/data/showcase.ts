import { ChartNoAxesCombined, Disc3, MonitorPlay, Zap } from '@lucide/vue';

import studioDataImg from '@/assets/images/showcase/studio-data.jpg';
import studioKineticImg from '@/assets/images/showcase/studio-kinetic.jpg';
import studioMusicImg from '@/assets/images/showcase/studio-music.jpg';
import studioScreenImg from '@/assets/images/showcase/studio-screen.jpg';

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
  '用烟雨江南青石拱桥配暖灯细雨，运河倒影泛起涟漪并保护底部歌词',
] as const;

import demoDjImg from '@/assets/images/showcase/demo-dj-stage.jpg';
import demoMoonImg from '@/assets/images/showcase/demo-moon-tide.jpg';
import demoInkImg from '@/assets/images/showcase/demo-ink-mountain.jpg';
import demoPrismImg from '@/assets/images/showcase/demo-prism-wave.jpg';
import demoAuroraImg from '@/assets/images/showcase/demo-silk-aurora.jpg';
import demoVinylImg from '@/assets/images/showcase/demo-vinyl-3d.jpg';
import type { InspirationDemoItem, StudioCardItem, StudioNavItem } from '@/types';

/**
 * 创作大厅展示的内置灵感，封面和初始参数按场景标识关联。
 */
export const INSPIRATION_DEMO_LIST: readonly InspirationDemoItem[] = [
  {
    id: 'demo-vinyl-3d',
    studioId: 'music-visual',
    studioLabel: '音乐视效',
    title: '3D 复古黑胶唱片机',
    description: '胡桃木转盘与金属唱臂随鼓点轻震，暗房聚光灯下细微尘埃漂浮',
    mediumTag: '3D 舞台',
    aspectRatio: '16:9',
    cover: demoVinylImg,
    directorNote:
      '胡桃木复古黑胶舞台已载入，默认开启暖金聚光灯与低频唱臂共振；你可以直接更换专辑封面、微调转速或开启电影胶片颗粒。',
  },
  {
    id: 'demo-silk-aurora',
    studioId: 'music-visual',
    studioLabel: '音乐视效',
    title: '流体丝绸极光',
    description: '翡翠青与香槟金半透明流绸随人声包络呼吸起伏，纯净深空光影',
    mediumTag: '2D 光影',
    aspectRatio: '16:9',
    cover: demoAuroraImg,
    directorNote:
      'WebGL2 多层丝绸极光着色彩带已绑定音频主频；告诉导演你偏好的冷暖色调或节奏张力，可实时重绘光影与居中歌词。',
  },
  {
    id: 'demo-prism-wave',
    studioId: 'music-visual',
    studioLabel: '音乐视效',
    title: '3D 棱镜声浪雕塑',
    description: '光学棱镜折射清澈光谱与焦散倒影，声波同心环随节拍层层扩散',
    mediumTag: '3D 光学',
    aspectRatio: '16:9',
    cover: demoPrismImg,
    directorNote:
      '中心切割光学棱镜与 8 层声浪同心环已接入实时 FFT 频谱，地面折射焦散随低鼓脉动；支持调整色散强度与环绕运镜。',
  },
  {
    id: 'demo-ink-mountain',
    studioId: 'music-visual',
    studioLabel: '音乐视效',
    title: '烟雨江南',
    description: '青石半月拱桥映出桥洞满月，细雨涟漪、飞檐暖灯与摇曳垂柳共绘国风画卷',
    mediumTag: '2D 国风',
    aspectRatio: '16:9',
    cover: demoInkImg,
    directorNote:
      '烟雨江南实时水镜与三层斜雨渲染已就位，河面透视涟漪与暖灯倒影随旋律呼吸；可继续微调雨夜青黛色板、光晕氛围或切换古风字幕。',
  },
  {
    id: 'demo-dj-stage',
    studioId: 'music-visual',
    studioLabel: '音乐视效',
    title: '3D DJ 舞台',
    description: '环形 LED 屏随低音起伏，蓝紫与玫红光束交错扫过 DJ 台和人群',
    mediumTag: '3D 现场',
    aspectRatio: '16:9',
    cover: demoDjImg,
    directorNote: 'DJ 舞台已载入。导入音乐后，鼓点会带动灯阵、调音台和观众剪影。你可以调整灯光配色或镜头运动速度。',
  },
  {
    id: 'demo-moon-tide',
    studioId: 'music-visual',
    studioLabel: '音乐视效',
    title: '月海潮汐',
    description: '暖月悬在暮紫色的山海之间，薄云掠过月面，碎金波光随节奏起伏',
    mediumTag: '2D 光影',
    aspectRatio: '16:9',
    cover: demoMoonImg,
    directorNote: '月海潮汐已载入。海面反光会跟随鼓点闪动，可以调整暮色、月光色调和波浪速度。',
  },
];
