import type { AudioDspSpec } from './audio-dsp';
import type { DirectorActionTraceItem } from './director';
import type { AspectRatio, Custom3DCameraPatch, Custom3DProgramSpec, Custom3DSceneSpec } from './scene';
import type {
  AudioTrimRange,
  LyricLine,
  MusicAudioFxPreset,
  MusicCoverSource,
  MusicCoverStyle,
  MusicCoverAnchor,
  MusicForegroundVisibility,
  MusicImageInput,
  MusicPostFxConfig,
  MusicVisualBackgroundImage,
  MusicVisualShaderId,
  MusicVisualLyricStyle,
  MusicVisualSafeAreaPreset,
  MusicVisualStoryboard,
  MusicAssetAttribution,
} from './music-visual';

/**
 * 制作台前景、封面和背景共同使用的色板。
 */
export interface MusicScenePalette {
  /**
   * 铺满舞台的背景基色
   */
  bg: string;
  /**
   * 画面主色
   */
  c1: string;
  /**
   * 与主色搭配的辅助色
   */
  c2: string;
  /**
   * 支持多色渐变时的第三种颜色
   */
  c3?: string;
  /**
   * 高光及重点元素的强调色
   */
  accent: string;
}

/**
 * 工程封面与从本地受控资产提取的构图信息。
 */
export interface MusicStageCover {
  /**
   * 舞台是否展示封面
   */
  enabled: boolean;
  /**
   * 封面素材的取得方式
   */
  source: MusicCoverSource;
  /**
   * 持久化后用于读取封面图片的受控标识
   */
  assetId?: string;
  /**
   * 当前选中候选的标识，供选择列表回显
   */
  candidateId?: string;
  /**
   * 当前预览使用的图片数据地址
   */
  dataUrl: string;
  /**
   * 展示在封面选择面板中的标题
   */
  title: string;
  /**
   * 图片来源或创作者署名
   */
  attribution?: string;
  /**
   * 保存素材来源页面及授权条款的结构化信息
   */
  licenseAttribution?: MusicAssetAttribution;
  /**
   * 决定卡片、唱片套或角标等展示形态
   */
  style: MusicCoverStyle;
  /**
   * 区分自动推荐构图与用户手动定位
   */
  placementMode: 'auto-ai' | 'manual';
  /**
   * 相对于舞台宽高的归一化位置
   */
  position?: {
    /**
     * 相对画面宽度的水平位置
     */
    xRatio: number;
    /**
     * 相对画面高度的垂直位置
     */
    yRatio: number;
  };
  /**
   * 手动放置时对齐的画面区域
   */
  anchor: MusicCoverAnchor;
  /**
   * 相对于默认封面尺寸的缩放倍数
   */
  scale: number;
  /**
   * 选择当前构图的说明
   */
  reason: string;
  /**
   * 从封面提取、可应用到舞台的颜色组合
   */
  extractedPalette: MusicScenePalette;
}

/**
 * 制作台、个人模板和导演版本共用的完整可编辑舞台快照。
 */
export interface MusicStageParams {
  /**
   * 预览与导出共用的目标画幅
   */
  aspectRatio: AspectRatio;
  /**
   * 原创工程在首次生成或手动选择画面前为 null。
   */
  shaderId: MusicVisualShaderId | null;
  /**
   * 原创着色舞台使用的片段程序源码
   */
  customFragmentShader?: string;
  /**
   * 自定义三维舞台的旧版受限声明式场景描述（与 `custom3dProgram` 互斥）
   */
  custom3dScene?: Custom3DSceneSpec;
  /**
   * 自定义三维舞台的开放程序化作品载荷（与 `custom3dScene` 互斥）
   */
  custom3dProgram?: Custom3DProgramSpec;
  /**
   * 在原有三维镜头上应用的局部调整
   */
  camera3dPatch?: Custom3DCameraPatch;
  /**
   * 舞台背景图片的受控引用、构图参数与显示地址
   */
  backgroundImage?: MusicVisualBackgroundImage & {
    /**
     * 当前会话内用于加载背景图的显示地址
     */
    url: string;
  };
  /**
   * 按歌曲段落切换场景的时间轴配置
   */
  storyboard?: MusicVisualStoryboard;
  /**
   * 前景独立开关。封面和歌词各自沿用已有的显示设置。
   */
  foreground?: MusicForegroundVisibility;
  /**
   * 是否绘制前景声轨可视化
   */
  enableSoundRail: boolean;
  /**
   * 音频能量对画面变化的影响程度
   */
  intensity: number;
  /**
   * 舞台动画相对播放时间的速度倍率
   */
  speed: number;
  /**
   * 舞台的曝光补偿量
   */
  exposure: number;
  /**
   * 画面边缘暗化强度
   */
  vignette: number;
  /**
   * 是否为歌词区域启用可读性保护
   */
  enableLyricGuard: boolean;
  /**
   * 用户是否主动清空歌词，避免自动导入覆盖选择
   */
  lyricsCleared?: boolean;
  /**
   * 歌词在舞台上的排版和显示方式
   */
  lyricStyle: MusicVisualLyricStyle;
  /**
   * 导演隐藏歌词前使用的排版，重新显示时恢复。
   */
  lastLyricStyle?: Exclude<MusicVisualLyricStyle, 'hidden'>;
  /**
   * 歌词字号相对于默认排版的倍率
   */
  lyricScale: number;
  /**
   * 歌词与音轨的同步偏移，单位秒
   */
  lyricOffsetSec: number;
  /**
   * 用于预览平台遮挡区域的参考线方案
   */
  safeAreaPreset: MusicVisualSafeAreaPreset;
  /**
   * 绘制舞台时使用的颜色组合
   */
  palette: MusicScenePalette;
  /**
   * 在成片中展示的曲名
   */
  trackTitle: string;
  /**
   * 在成片中展示的表演者
   */
  artist: string;
  /**
   * 是否保留用户改写的曲名，避免被音频元数据覆盖
   */
  manualTrackTitle?: boolean;
  /**
   * 是否保留用户改写的艺人名
   */
  manualArtist?: boolean;
  /**
   * 叠加在成片上的频道标记
   */
  channelWatermark: string;
  /**
   * 试听和成片使用的音频效果方案
   */
  audioFxPreset: MusicAudioFxPreset;
  /**
   * 音频效果的混合强度
   */
  audioFxIntensity: number;
  /**
   * 相对于原曲的播放速度
   */
  playbackRate: number;
  /**
   * 开放式可组合声学 DSP 完整展开配置（存在时为试听、导出与导演读写的唯一真相源；旧工程省略时按历史预设无损推导）
   */
  audioDsp?: AudioDspSpec;
  /**
   * 由渲染宿主统一执行的画面后期配置
   */
  postFx: MusicPostFxConfig;
  /**
   * 封面素材、可见性及布局配置
   */
  cover: MusicStageCover;
}

/**
 * 新建工程时由起手页或灵感卡提供的元数据。
 */
export interface CreateMusicProjectInput {
  /**
   * 调用方指定的工程标识，省略时由主进程生成
   */
  id?: string;
  /**
   * 首次保存时使用的作品名称
   */
  title: string;
  /**
   * 初始化制作台的目标画幅
   */
  aspectRatio: AspectRatio;
  /**
   * 从原创起手页提交的创作指令
   */
  prompt?: string;
  /**
   * 本工程首次使用的模型配置标识
   */
  modelId?: string | null;
  /**
   * 从内置灵感等入口创建时提供的初始舞台
   */
  stage?: MusicStageParams;
  /**
   * 工程随内置灵感创建时展示的本地说明。
   */
  inspirationNote?: string;
}

/**
 * 最近工程列表使用的轻量信息。
 */
export interface MusicProjectSummary {
  /**
   * 用于打开工程与读取其素材的唯一标识
   */
  id: string;
  /**
   * 最近作品列表中展示的名称
   */
  title: string;
  /**
   * 当前工程保存的画幅比例
   */
  aspectRatio: AspectRatio;
  /**
   * 首次提交的创作指令，供重启后恢复上下文
   */
  prompt: string;
  /**
   * 绑定的模型配置标识，无绑定时为空
   */
  modelId: string | null;
  /**
   * 新建工程的毫秒时间戳
   */
  createdAt: number;
  /**
   * 最近一次保存的毫秒时间戳，决定作品排序
   */
  updatedAt: number;
}

/**
 * SQLite 工程记录，音轨以归属内的受控标识引用。
 */
export interface MusicProjectRecord extends MusicProjectSummary {
  /**
   * 最近保存的可编辑舞台，尚未生成画面时可为空
   */
  stage: MusicStageParams | null;
  /**
   * 当前舞台对应的导演版本标识
   */
  activeVersionId: string | null;
  /**
   * 工程已关联的本地音轨标识，未选择时为空
   */
  audioId: string | null;
  /**
   * 工程内已保存的歌词时间轴
   */
  lyrics: LyricLine[];
  /**
   * 音轨截取区间及淡入淡出设置
   */
  trim: AudioTrimRange;
}

/**
 * 手动编辑产生的字段级保存请求。
 */
export type MusicProjectPatch = Partial<
  Pick<MusicProjectRecord, 'stage' | 'activeVersionId' | 'audioId' | 'lyrics' | 'trim' | 'title'>
>;

/**
 * 导演对话与可以恢复的版本快照。
 */
export interface MusicProjectMessage {
  /**
   * 消息唯一标识，可同时作为可恢复版本的索引
   */
  id: string;
  /**
   * 区分用户指令和导演回复
   */
  role: 'user' | 'director';
  /**
   * 展示给用户的对话正文
   */
  content: string;
  /**
   * 用户本轮随指令提交的图片，按原附件顺序保存
   */
  imageInputs?: MusicImageInput[];
  /**
   * 原指令开始时的底图和倍率。重开后重新生成时沿用，不以已经缩放过的结果再次计算。
   */
  backdropBaseline?: { assetId: string; zoom: number; fitMode?: 'contain' | 'cover' };
  /**
   * 模型的设计说明，与宿主验证的执行回执分开存储。
   */
  designNote?: string;
  /**
   * 模型返回的独立推理内容
   */
  reasoning?: string;
  /**
   * 本轮处理耗时，单位毫秒
   */
  durationMs?: number;
  /**
   * 本轮工具动作和校验结果
   */
  actionTrace?: readonly DirectorActionTraceItem[];
  /**
   * 版本列表使用的短标记
   */
  versionLabel?: string;
  /**
   * 用于辨识本次舞台修改的标题
   */
  versionTitle?: string;
  /**
   * 实际生成回复的模型显示名
   */
  modelName?: string;
  /**
   * 恢复此版本时应用的完整舞台参数
   */
  snapshot?: MusicStageParams;
}

/**
 * 单笔事务内写入的导演回合及对应舞台结果。
 */
export interface CommitMusicDirectorTurnInput {
  /**
   * 接收本轮变更的工程标识
   */
  projectId: string;
  /**
   * 本轮通过校验后待提交的舞台
   */
  stage: MusicStageParams;
  /**
   * 提交后应显示为当前版本的消息标识
   */
  activeVersionId: string | null;
  /**
   * 随舞台状态在同一事务中保存的对话记录
   */
  messages: MusicProjectMessage[];
}

/**
 * 本地个人模板列表项。
 */
export interface MusicTemplateSummary {
  /**
   * 用于套用或删除个人模板的唯一标识
   */
  id: string;
  /**
   * 个人模板在创作大厅的显示名称
   */
  title: string;
  /**
   * 保存模板的毫秒时间戳
   */
  createdAt: number;
}

/**
 * 工程、模板和导演事务的最小受控桌面桥接。
 */
export interface MusicProjectsAPI {
  /**
   * 按最近编辑时间读取轻量工程列表
   */
  listProjects(): Promise<MusicProjectSummary[]>;
  /**
   * 按标识加载完整工程，不存在时返回空值
   */
  getProject(id: string): Promise<MusicProjectRecord | null>;
  /**
   * 持久化用户确认创建的工程并返回初始记录
   */
  createProject(input: CreateMusicProjectInput): Promise<MusicProjectRecord>;
  /**
   * 在窗口卸载前同步提交剩余编辑并返回保存结果
   */
  flushBeforeUnload(id: string, patch: MusicProjectPatch): boolean;
  /**
   * 更新允许手工编辑的字段并返回最新快照
   */
  saveProject(id: string, patch: MusicProjectPatch): Promise<MusicProjectRecord>;
  /**
   * 删除所选工程及其关联记录
   */
  deleteProject(id: string): Promise<void>;
  /**
   * 读取指定工程的导演会话历史
   */
  listMessages(projectId: string): Promise<MusicProjectMessage[]>;
  /**
   * 在同一事务内写入舞台、活动版本和本轮消息
   */
  commitMusicDirectorTurn(input: CommitMusicDirectorTurnInput): Promise<void>;
  /**
   * 只追加对话记录，不替换现有舞台
   */
  appendMessages(projectId: string, messages: MusicProjectMessage[]): Promise<void>;
  /**
   * 清空指定工程的导演对话
   */
  clearMessages(projectId: string): Promise<void>;
  /**
   * 仅更新目标消息的动作轨迹，保留原始版本快照
   */
  updateTrace(projectId: string, messageId: string, trace: readonly DirectorActionTraceItem[]): Promise<void>;
  /**
   * 读取用户保存的个人模板列表
   */
  listTemplates(): Promise<MusicTemplateSummary[]>;
  /**
   * 为当前工程创建独立的模板快照
   */
  saveTemplate(projectId: string, title: string): Promise<MusicTemplateSummary>;
  /**
   * 基于模板副本创建新的可编辑工程
   */
  applyTemplate(templateId: string, title?: string): Promise<MusicProjectRecord>;
  /**
   * 移除个人模板及其独立保存的素材
   */
  deleteTemplate(templateId: string): Promise<void>;
  /**
   * 按需懒启动并连接隔离的程序化 3D 沙箱进程（经受控 MessagePort 交付渲染端）
   */
  connect3DSandbox(): Promise<boolean>;
}
