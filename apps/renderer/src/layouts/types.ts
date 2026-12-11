import type { AspectRatio } from '@prismreel/shared';
import type { Component } from 'vue';

import type {
  AudioTrimRange,
  ComposerAttachment,
  EditorDirectorMessage,
  MusicLyricLine,
  MusicStageParams,
} from '@/types';

/**
 * 场景工坊唯一标识
 */
export type StudioId = 'music-visual' | 'beat-promo' | 'data-motion' | 'screen-polish';

/**
 * 作品画幅比例
 */
export type { AspectRatio };

/**
 * 主壳当前激活视图目标：
 * - create：首次进入的「创作」视觉大厅
 * - studio：进入具体工坊的 AI 导演起手页（当前开放音乐视效）
 * - project：已打开的作品或灵感预设制作台
 */
export type ActiveViewTarget =
  | { kind: 'create' }
  | { kind: 'studio'; studioId: 'music-visual' }
  | { kind: 'project'; sessionId: string };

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
 * 侧边栏只展示当前运行期会话的基本信息。
 */
export type RecentProjectItem = Pick<WorkspaceSession, 'id' | 'title' | 'aspectRatio'>;

/**
 * 仅在本次应用运行期间保留的制作台状态。
 */
export interface MusicSessionDraft {
  stage: MusicStageParams;
  messages: EditorDirectorMessage[];
  activeVersionId: string | null;
  audio?: File;
  companionLrc?: File;
  lyrics: MusicLyricLine[];
  trim: AudioTrimRange;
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
  modelId?: string | null;

  /**
   * 本次会话选中的本机素材。
   */
  attachments?: ComposerAttachment[];
  draft?: MusicSessionDraft;
}
