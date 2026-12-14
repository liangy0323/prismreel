import { ChartNoAxesCombined, Disc3, MonitorPlay, Zap } from '@lucide/vue';

import { MUSIC_VISUAL_FLAGSHIPS } from '@prismreel/shared';

import bambooCover from '@/assets/images/gallery/bamboo-rain.webp';
import blueRooftopCover from '@/assets/images/gallery/blue-rooftop.webp';
import cafeCover from '@/assets/images/gallery/cafe.webp';
import candleHallCover from '@/assets/images/gallery/candle-hall.webp';
import coastCover from '@/assets/images/gallery/coast.webp';
import jellyfishCover from '@/assets/images/gallery/jellyfish.webp';
import livehouseCover from '@/assets/images/gallery/livehouse.webp';
import midnightBarCover from '@/assets/images/gallery/midnight-bar.webp';
import midnightStoreCover from '@/assets/images/gallery/midnight-store.webp';
import neonOverpassCover from '@/assets/images/gallery/neon-overpass.webp';
import orangePierCover from '@/assets/images/gallery/orange-pier.webp';
import overpassCover from '@/assets/images/gallery/overpass.webp';
import pianoCover from '@/assets/images/gallery/piano.webp';
import rainAlleyCover from '@/assets/images/gallery/rain-alley.webp';
import rainWindowCover from '@/assets/images/gallery/rain-window.webp';
import rosehouseCover from '@/assets/images/gallery/rosehouse.webp';
import schoolCover from '@/assets/images/gallery/school.webp';
import seaCurtainCover from '@/assets/images/gallery/sea-curtain.webp';
import spotlightMicCover from '@/assets/images/gallery/spotlight-mic.webp';
import streetlampSnowCover from '@/assets/images/gallery/streetlamp-snow.webp';
import vinylCover from '@/assets/images/gallery/vinyl.webp';
import warmGuitarCover from '@/assets/images/gallery/warm-guitar.webp';
import windMeadowCover from '@/assets/images/gallery/wind-meadow.webp';
import rainCover from '@/assets/images/gallery/jiangnan-rain.jpg';
import studioDataImg from '@/assets/images/studios/data.jpg';
import studioKineticImg from '@/assets/images/studios/kinetic.jpg';
import studioMusicImg from '@/assets/images/studios/music.jpg';
import studioScreenImg from '@/assets/images/studios/screen.jpg';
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
    description: '音频驱动 3D 舞台',
    isReady: true,
    statusLabel: '立即可用',
    cover: studioMusicImg,
  },
  {
    id: 'beat-promo',
    title: '卡点宣发',
    description: '跟随鼓点的文字快闪',
    isReady: false,
    statusLabel: '规划中',
    cover: studioKineticImg,
  },
  {
    id: 'data-motion',
    title: '数据动态',
    description: '动态排行与图表视频',
    isReady: false,
    statusLabel: '规划中',
    cover: studioDataImg,
  },
  {
    id: 'screen-polish',
    title: '录屏成片',
    description: '智能跟焦与录屏精修',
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
  '用烟雨江南的园林水榭配一场细雨，让涟漪打散池中倒影，给底部歌词留白',
] as const;

/**
 * 动态舞台的导演开场提示按引擎编号关联，仅在使用内置动态舞台时展示。
 */
const musicDemoDetails = {
  'vinyl-turntable-3d': {
    directorNote:
      '胡桃木复古黑胶舞台已载入，默认开启暖金聚光灯与低频唱臂共振；你可以直接更换专辑封面、微调转速或开启电影胶片颗粒。',
  },
  'starry-piano-3d': {
    directorNote: '星空钢琴已载入。低音到高音会带动不同音区的琴键。你可以调节灯光冷暖、琴键响应或镜头环绕速度。',
  },
  'jiangnan-rain': {
    directorNote:
      '烟雨江南已载入。低音带动池面起伏，高音点亮细雨和涟漪。你可以调整画面冷暖、放慢雨势，或配上古风字幕。',
  },
  'coastal-sunset': {
    directorNote: '海边落日已载入。窗外掠过护栏和树影，海面泛着夕阳的光。你可以调整车速。',
  },
  'bamboo-rain': {
    directorNote: '竹影素伞已载入。镜头定在回眸的一刻，雨水沿伞骨滴落。你可以调整风雨的强度和速度。',
  },
  'jellyfish-3d': {
    directorNote: '蓝光水母馆已载入。水母在光束下缓慢舒展，你可以调整游动速度或配上歌词。',
  },
  'streetlamp-snow': {
    directorNote: '路灯初雪已载入。你可以调整雪花的飘落速度和灯下的明暗。',
  },
  'rain-alley': {
    directorNote: '雨巷灯影已载入。细雨落在石板路上，积水里的灯影随涟漪轻晃。你可以调整雨速和亮度。',
  },
};

/**
 * 动态舞台条目：进入制作台后直接载入内置实时舞台，后续由 AI 导演在其基础上叠加调整。
 */
const stage = (
  shaderId: keyof typeof musicDemoDetails,
  cover: string,
  title: string,
  description: string,
  mediumTag: string
): InspirationDemoItem => ({
  kind: 'stage',
  id: MUSIC_VISUAL_FLAGSHIPS[shaderId].demoId,
  studioId: 'music-visual',
  studioLabel: '音乐视效',
  aspectRatio: '16:9',
  title,
  description,
  mediumTag,
  cover,
  directorNote: musicDemoDetails[shaderId].directorNote,
});

/**
 * 静态电影原画条目：携带图片背景与可编辑自然语言提示词进入制作台，由真实 AI 导演现场创作。
 */
const artwork = ({
  focus,
  ...item
}: Pick<InspirationDemoItem, 'title' | 'cover' | 'mediumTag' | 'id' | 'description'> & {
  focus: number;
  keywords: string;
  prompt: string;
}): InspirationDemoItem => ({
  ...item,
  kind: 'artwork',
  studioId: 'music-visual',
  studioLabel: '音乐视效',
  aspectRatio: '16:9',
  artworkFocus: { sourceRatio: 16 / 9, focalX: focus, focalY: 0.5 },
});

/**
 * 首页 24 席音乐视效灵感画廊（8 席动态舞台 + 16 席电影原画）。
 * 排序按视觉质感与情绪张力分三梯队，兼顾 4/6/8 列首屏冷暖与动静节奏；退出首页的旧舞台继续在引擎注册表中可用。
 */
export const INSPIRATION_DEMO_LIST: readonly InspirationDemoItem[] = [
  /* ---------- 第一梯队（#1–#8）：首屏王炸区（5 席王牌动态舞台 + 3 席顶流氛围原画，冷暖动静交错） ---------- */
  stage('vinyl-turntable-3d', vinylCover, '午夜黑胶', '窗外下着雨，唱针落在第一道纹路上', '音乐现场'),
  stage('jiangnan-rain', rainCover, '烟雨江南', '一池细雨，轻轻打散水榭和石桥的倒影', '东方意境'),
  artwork({
    id: 'cafe',
    cover: cafeCover,
    title: '老街咖啡馆',
    description: '梧桐叶影落在书页上，咖啡还热着',
    mediumTag: '午后治愈',
    focus: 0.595,
    keywords: '抒情 奶油 午后 读书',
    prompt:
      '以当前图片作为场景背景，开启轻柔慢推运镜与微弱律动呼吸，叠加稀疏的午后叶影光斑与微尘光效，匹配温暖奶油胶片色板与柔和同步歌词排版。',
  }),
  stage('streetlamp-snow', streetlampSnowCover, '路灯初雪', '夜色深蓝，雪花穿过一盏琥珀色的灯', '梦境空灵'),
  {
    ...stage('bamboo-rain', bambooCover, '竹影素伞', '竹林深处，石阶上撑开一把素白油纸伞', '东方意境'),
    keywords: '新中式国风 / 古风 / 戏腔 OST',
  },
  artwork({
    id: 'school',
    cover: schoolCover,
    title: '黄昏教室',
    description: '窗外枫叶红了，吉他还靠在最后一排',
    mediumTag: '青春电影',
    focus: 0.26,
    keywords: '校园 秋枫 夕阳 吉他',
    prompt:
      '以当前图片作为场景背景，加入缓慢的电影漂移运镜与轻柔鼓点呼吸，在画面叠加稀疏的暖金夕阳浮尘与秋日微光光效，配色同步暖橙枫叶暮光胶片感，开启电影感居中歌词。',
  }),
  {
    ...stage('jellyfish-3d', jellyfishCover, '蓝光水母馆', '隔着一面玻璃，看见蓝色的海在呼吸', '梦境空灵'),
    keywords: '清冷梦核 / 梦幻流行 / 迷幻电音',
  },
  artwork({
    id: 'wind-meadow',
    cover: windMeadowCover,
    title: '风吹旷野',
    description: '风从草海深处吹来，分不清是挽留还是告别',
    mediumTag: '青春电影',
    focus: 0.5,
    keywords: '文艺电影 / 后摇 / 独立民谣 / 氛围抒情 / 告别',
    prompt:
      '以当前图片作为场景背景，加入克制缓慢的电影横移漂移运镜与极轻呼吸感，在画面叠加稀疏随风掠过的柔光微尘，配色切为低饱和灰绿与干草胶片文艺色板，开启电影单行歌词。',
  }),

  /* ---------- 第二梯队（#9–#16）：高氛围强情绪区（其余 3 席动态舞台 + 5 席强故事感原画） ---------- */
  stage('starry-piano-3d', pianoCover, '星空钢琴', '星空落入湖面，琴键随旋律起落', '音乐现场'),
  artwork({
    id: 'livehouse',
    cover: livehouseCover,
    title: '地下 Livehouse',
    description: '一支麦克风，一束追光，第一声嘶吼',
    mediumTag: '音乐现场',
    focus: 0.553,
    keywords: '摇滚 乐队',
    prompt:
      '以当前图片作为场景背景，加强鼓点呼吸推拉感，叠加稀疏的舞台光束与烟雾粒子光效，配置高对比暗调现场色板与醒目电影歌词，保留现场张力。',
  }),
  stage('coastal-sunset', coastCover, '海边落日', '耳机里的副歌，和窗外流动的金色海岸', '青春电影'),
  artwork({
    id: 'midnight-bar',
    cover: midnightBarCover,
    title: '深夜酒吧',
    description: '琥珀酒液映着微暗灯光，爵士乐在吧台慢慢散开',
    mediumTag: '霓虹夜色',
    focus: 0.672,
    keywords: '微醺 R&B / 爵士 / 港风抒情 / 深夜慢歌',
    prompt:
      '以当前图片作为场景背景，开启克制缓慢的漂移运镜与轻柔低音呼吸，叠加稀疏的暖金散景光斑与微尘柔光，配色切为深琥珀与暗木胶片爵士色板，开启电影感单行歌词。',
  }),
  stage('rain-alley', rainAlleyCover, '雨巷灯影', '檐灯照着老街，雨声落在青石板上', '霓虹夜色'),
  artwork({
    id: 'neon-overpass',
    cover: neonOverpassCover,
    title: '雨夜高架光轨',
    description: '雨后高架桥上，车灯拉出青蓝与猩红的夜色流光',
    mediumTag: '霓虹夜色',
    focus: 0.568,
    keywords: 'Synthwave / 欧美电音 / 都市夜色 / 节奏卡点',
    prompt:
      '以当前图片作为场景背景，加入轻快律动的鼓点呼吸与缓慢漂移运镜，叠加稀疏的青蓝与猩红都市霓虹微光粒子，同步冷蓝红光赛博胶片色板与强节奏感动态歌词。',
  }),
  artwork({
    id: 'midnight-store',
    cover: midnightStoreCover,
    title: '深夜便利店',
    description: '雨还没停，耳机里刚好放到喜欢的歌',
    mediumTag: '霓虹夜色',
    focus: 0.505,
    keywords: '日系 CityPop / 深夜电台 / Lo-fi',
    prompt:
      '以当前图片作为场景背景，开启安静舒缓的慢漂移运镜与极轻呼吸感，叠加稀疏的雨夜微光光斑与细雨粒子，匹配暖灯与青蓝夜色板，搭配清透简洁的同步歌词。',
  }),
  artwork({
    id: 'sea-curtain',
    cover: seaCurtainCover,
    title: '海风白窗帘',
    description: '海风吹起白纱帘，窗外是整片晃动的晴朗蓝海',
    mediumTag: '午后治愈',
    focus: 0.436,
    keywords: '夏日治愈 / 校园青春 / 初恋甜歌 / 纯音乐',
    prompt:
      '以当前图片作为场景背景，加入轻柔缓慢的漂移运镜与自然呼吸节奏，在画面叠加稀疏的午后暖阳微光光尘与清透光斑，匹配清爽海蓝与暖白胶片色板，开启电影感居中歌词。',
  }),

  /* ---------- 第三梯队（#17–#24）：多元曲风补全区（港风、CityPop、华语慢歌、复古华丽、摇滚现场） ---------- */
  artwork({
    id: 'rain-window',
    cover: rainWindowCover,
    title: '雨夜车窗',
    description: '隔着雨滴，看车尾灯在窗上慢慢化开',
    mediumTag: '霓虹夜色',
    focus: 0.55,
    keywords: '港风复古 / 深夜 R&B / emo',
    prompt:
      '以当前图片作为场景背景，配合缓慢漂移与轻微低音呼吸推拉，叠加稀疏的霓虹雨滴流光与微弱焦外光斑，配色调为港风青绿与暖红对比，开启电影单行歌词。',
  }),
  artwork({
    id: 'orange-pier',
    cover: orangePierCover,
    title: '橘子海栈桥',
    description: '晚霞把海染成橘粉色，木栈桥一直通向海平线',
    mediumTag: '青春电影',
    focus: 0.5,
    keywords: '夏日治愈 / CityPop / 橘子海 / 轻快流行',
    prompt:
      '以当前图片作为场景背景，开启轻快舒展的慢漂移运镜与柔和鼓点呼吸，在画面叠加稀疏的暖橘海风微光粒子，同步橘粉与暮紫治愈色板，开启居中景深歌词。',
  }),
  artwork({
    id: 'blue-rooftop',
    cover: blueRooftopCover,
    title: '蓝调天台',
    description: '天刚暗下去，整座城市亮了起来',
    mediumTag: '霓虹夜色',
    focus: 0.79,
    keywords: '深夜抒情 / 华语慢歌',
    prompt:
      '以当前图片作为场景背景，开启舒缓的电影慢移运镜与轻微压暗护字，叠加稀疏的蓝调城市散景光斑与夜风微光粒子，配色切为深蓝与琥珀暖光，歌词采用景深渐隐排版。',
  }),
  artwork({
    id: 'rosehouse',
    cover: rosehouseCover,
    title: '雾光玫瑰花房',
    description: '午后穿过穹顶，一束光停在玫瑰之间',
    mediumTag: '梦境空灵',
    focus: 0.5,
    keywords: '复古华丽流行 / 钢琴抒情',
    prompt:
      '以当前图片作为场景背景，配置优雅缓慢的电影推镜与微弱鼓点呼吸，在画面叠加稀疏的柔金花房浮尘与轻柔镜头光晕，同步玫瑰粉金色板与景深歌词排版。',
  }),
  artwork({
    id: 'warm-guitar',
    cover: warmGuitarCover,
    title: '暖灯吉他角',
    description: '暖橘台灯亮着，电吉他静静靠在深夜窗边',
    mediumTag: '音乐现场',
    focus: 0.302,
    keywords: '独立摇滚 / 民谣 / Lo-fi / 深夜音乐',
    prompt:
      '以当前图片作为场景背景，开启克制的缓慢漂移运镜与轻度低音呼吸，叠加稀疏的暖琥珀微光颗粒，配色切为深夜暖橘胶片色板，开启克制柔和的同步歌词。',
  }),
  artwork({
    id: 'candle-hall',
    cover: candleHallCover,
    title: '烛光古廊',
    description: '天光斜穿石拱，烛火照亮长廊尽头',
    mediumTag: '梦境空灵',
    focus: 0.5,
    keywords: '宏大抒情 / 钢琴弦乐 / 史诗流行',
    prompt:
      '以当前图片作为场景背景，采用沉稳缓慢的推进运镜，叠加稀疏升腾的暖金烛火火星与光柱浮尘光效，匹配暖金与深棕电影色板，开启留白大气的同步歌词排版。',
  }),
  artwork({
    id: 'overpass',
    cover: overpassCover,
    title: '天桥落日回眸',
    description: '日落穿过旧铁桥，她在风里回头',
    mediumTag: '青春电影',
    focus: 0.5,
    keywords: '电影感抒情 / 怀旧华语金曲',
    prompt:
      '以当前图片作为场景背景，加入慢推电影运镜与轻柔鼓点呼吸，叠加稀疏的夕阳暖金光尘与胶片柔光，配置酒红与暖琥珀复古色板，搭配电影单行歌词并隐藏多余角标。',
  }),
  artwork({
    id: 'spotlight-mic',
    cover: spotlightMicCover,
    title: '聚光孤麦',
    description: '一束猩红顶光落下，空舞台只剩一支复古麦克风',
    mediumTag: '音乐现场',
    focus: 0.494,
    keywords: '暗黑流行 / 欧美 R&B / 摇滚 / 说唱现场',
    prompt:
      '以当前图片作为场景背景，加强随低音鼓点触发的微呼吸推拉运镜，在画面叠加稀疏的暗红舞台追光与漂浮微尘光效，配色同步深红与炭黑高对比色板，开启电影感居中歌词。',
  }),
];
