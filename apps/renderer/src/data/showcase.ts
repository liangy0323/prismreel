import { ChartNoAxesCombined, Disc3, MonitorPlay, Zap } from '@lucide/vue';

import { MUSIC_VISUAL_FLAGSHIPS, MUSIC_VISUAL_FLAGSHIP_SHADER_IDS } from '@prismreel/shared';

import demoDjImg from '@/assets/images/showcase/demo-dj-stage.jpg';
import demoTrainImg from '@/assets/images/showcase/demo-summer-train.jpg';
import demoInkImg from '@/assets/images/showcase/demo-ink-mountain.jpg';
import demoPianoImg from '@/assets/images/showcase/demo-starry-piano.jpg';
import demoAuroraImg from '@/assets/images/showcase/demo-silk-aurora.jpg';
import demoVinylImg from '@/assets/images/showcase/demo-vinyl-3d.jpg';
import studioDataImg from '@/assets/images/showcase/studio-data.jpg';
import studioKineticImg from '@/assets/images/showcase/studio-kinetic.jpg';
import studioMusicImg from '@/assets/images/showcase/studio-music.jpg';
import studioScreenImg from '@/assets/images/showcase/studio-screen.jpg';
import type { InspirationDemoItem, StudioCardItem, StudioNavItem } from '@/types';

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

/**
 * 灵感卡片的展示内容和导演开场提示按舞台编号关联。
 */
const musicDemoDetails = {
  'vinyl-turntable-3d': {
    description: '胡桃木转盘与金属唱臂随鼓点轻震，暗房聚光灯下细微尘埃漂浮',
    mediumTag: '3D 舞台',
    cover: demoVinylImg,
    directorNote:
      '胡桃木复古黑胶舞台已载入，默认开启暖金聚光灯与低频唱臂共振；你可以直接更换专辑封面、微调转速或开启电影胶片颗粒。',
  },
  'starry-piano-3d': {
    description: '星空下的黑色三角钢琴，琴键随旋律起落，金色微尘在光束中漂浮',
    mediumTag: '3D 写实',
    cover: demoPianoImg,
    directorNote: '星夜钢琴已载入。低音到高音会带动不同音区的琴键。你可以调节灯光冷暖、琴键响应或镜头环绕速度。',
  },
  'dj-stage-3d': {
    description: '环形 LED 屏随低音起伏，蓝紫与玫红光束交错扫过 DJ 台和人群',
    mediumTag: '3D 现场',
    cover: demoDjImg,
    directorNote: 'DJ 舞台已载入。导入音乐后，鼓点会带动灯阵、调音台和观众剪影。你可以调整灯光配色或镜头运动速度。',
  },
  'jiangnan-rain': {
    description: '青石半月拱桥映出桥洞满月，细雨涟漪、飞檐暖灯与摇曳垂柳共绘国风画卷',
    mediumTag: '2D 国风',
    cover: demoInkImg,
    directorNote:
      '烟雨江南实时水镜与三层斜雨渲染已就位，河面透视涟漪与暖灯倒影随旋律呼吸；可继续微调雨夜青黛色板、光晕氛围或切换古风字幕。',
  },
  'prism-aurora': {
    description: '翡翠青与香槟金半透明流绸随人声包络呼吸起伏，纯净深空光影',
    mediumTag: '2D 光影',
    cover: demoAuroraImg,
    directorNote:
      'WebGL2 多层丝绸极光着色彩带已绑定音频主频；告诉导演你偏好的冷暖色调或节奏张力，可实时重绘光影与居中歌词。',
  },
  'summer-train': {
    description: '车窗外的稻田与白云缓缓退去，风吹起薄帘，阳光落在摊开的书页上',
    mediumTag: '2D 动画',
    cover: demoTrainImg,
    directorNote: '夏日列车已载入。车厢随节拍轻晃，窗边的光斑跟着旋律闪动。你可以调整列车速度、晴空与稻田的颜色。',
  },
};

/**
 * 创作大厅、灵感预览和精调面板共用旗舰舞台的排列顺序。
 */
export const INSPIRATION_DEMO_LIST: readonly InspirationDemoItem[] = MUSIC_VISUAL_FLAGSHIP_SHADER_IDS.map(
  (shaderId) => ({
    id: MUSIC_VISUAL_FLAGSHIPS[shaderId].demoId,
    title: MUSIC_VISUAL_FLAGSHIPS[shaderId].label,
    studioId: 'music-visual',
    studioLabel: '音乐视效',
    aspectRatio: '16:9',
    ...musicDemoDetails[shaderId],
  })
);
