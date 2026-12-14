import type { AspectRatio } from '@prismreel/shared';
import type { Component } from 'vue';
import type { AudioTrimRange, EditorDirectorMessage, MusicLyricLine, MusicStageParams } from './editor';
import type { ComposerAttachment } from './ui';
export type { AspectRatio };

/**
 * 创作大厅内置动态舞台或电影原画的封面、介绍及初始导演引导信息。
 */
export interface InspirationDemoItem {
  /**
   * 区分可实时播放的内置舞台和携带图片+提示词进入 AI 导演的电影原画
   */
  kind: 'stage' | 'artwork';

  /**
   * 灵感唯一标识
   */
  id: string;

  /**
   * 所属工坊标识
   */
  studioId: StudioId;

  /**
   * 所属工坊名称
   */
  studioLabel: string;

  /**
   * 灵感标题
   */
  title: string;

  /**
   * 简洁说明
   */
  description: string;

  /**
   * 灵感风格短标
   */
  mediumTag: string;

  /**
   * 默认输出画幅
   */
  aspectRatio: AspectRatio;

  /**
   * 16:9 电影级封面图
   */
  cover: string;

  /**
   * 灵感风格关键词
   */
  keywords?: string;

  /**
   * 静态电影原画默认带入的可编辑 AI 导演示范提示词
   */
  prompt?: string;

  /**
   * 原图宽高比与归一化构图焦点，卡片与三画幅预览共用同一取景
   */
  artworkFocus?: { sourceRatio: number; focalX: number; focalY: number };

  /**
   * 选择内置动态舞台进入制作台后 AI 导演的首句上下文说明
   */
  directorNote?: string;
}

/**
 * 制作台统一会话快照（可来源于最近作品或场景灵感预设）
 */
export interface WorkspaceSession {
  /**
   * 会话唯一 ID
   */
  id: string;

  /**
   * 标题名称
   */
  title: string;

  /**
   * 来源类型标签（本地作品或灵感预设）
   */
  sourceLabel: string;

  /**
   * 所属工坊名
   */
  studioLabel: string;

  /**
   * 画幅比例
   */
  aspectRatio: AspectRatio;

  /**
   * 演示时长
   */
  durationLabel: string;

  /**
   * 起手页提交的完整创作提示词。
   */
  prompt: string;
  /**
   * 当前选择的模型标识
   */
  modelId?: string | null;

  /**
   * 本次会话选中的本机素材。
   */
  audioId?: string | null;
  /**
   * 随提示词发送的本地附件
   */
  attachments?: ComposerAttachment[];
  /**
   * 待提交的编辑草稿
   */
  draft?: MusicSessionDraft;
}

/**
 * 仅在本次应用运行期间保留的制作台状态。
 */
export interface MusicSessionDraft {
  /**
   * 当前舞台参数
   */
  stage: MusicStageParams;
  /**
   * 制作台对话记录
   */
  messages: EditorDirectorMessage[];
  /**
   * 正在使用的导演版本标识
   */
  activeVersionId: string | null;
  /**
   * 当前音频素材
   */
  audio?: File;
  /**
   * 与音频同名的歌词文件
   */
  companionLrc?: File;
  /**
   * 已解析的时间轴歌词
   */
  lyrics: MusicLyricLine[];
  /**
   * 音频裁剪区间
   */
  trim: AudioTrimRange;
}

/**
 * 侧边栏只展示当前运行期会话的基本信息。
 */
export type RecentProjectItem = Pick<WorkspaceSession, 'id' | 'title' | 'aspectRatio'>;

/**
 * 「创作」大厅顶部左图右文工坊横卡定义
 */
export interface StudioCardItem {
  /**
   * 工坊唯一标识
   */
  id: StudioId;

  /**
   * 卡片主标题
   */
  title: string;

  /**
   * 一句话能力简介
   */
  description: string;

  /**
   * 是否已开放创作
   */
  isReady: boolean;

  /**
   * 状态标签
   */
  statusLabel: string;

  /**
   * 1:1 高质量视觉配图
   */
  cover: string;
}

/**
 * 侧边栏场景工坊入口定义
 */
export interface StudioNavItem {
  /**
   * 工坊唯一标识
   */
  id: StudioId;

  /**
   * 工坊名称
   */
  label: string;

  /**
   * 是否已开放进入
   */
  isReady: boolean;

  /**
   * 图标组件
   */
  icon: Component;

  /**
   * 状态角标（如规划中）
   */
  badge?: string;

  /**
   * 悬停说明
   */
  tooltip?: string;
}

/**
 * 主壳当前激活视图目标：
 * - create：首次进入的「创作」视觉大厅
 * - studio：进入具体工坊的 AI 导演起手页（当前开放音乐视效）
 * - project：已打开的作品或灵感预设制作台
 */
export type ActiveViewTarget =
  | {
      /**
       * 创作大厅导航状态
       */
      kind: 'create';
    }
  | {
      /**
       * 工坊起手页导航状态
       */
      kind: 'studio';
      /**
       * 当前打开的工坊标识
       */
      studioId: 'music-visual';
    }
  | {
      /**
       * 制作台导航状态
       */
      kind: 'project';
      /**
       * 当前编辑的工程标识
       */
      sessionId: string;
    };

/**
 * 场景工坊唯一标识
 */
export type StudioId = 'music-visual' | 'beat-promo' | 'data-motion' | 'screen-polish';

/**
 * 画廊筛选项，all 显示全部工坊，其余按工坊标识过滤。
 */
export type GalleryFilterId = 'all' | StudioId;
