import type { MUSIC_EDIT_TOOLS, MUSIC_VISUAL_OPERATIONS } from '../../constants/modules/music-edit';
import type { AspectRatio } from './scene';
import type { MusicVisualBackgroundImage } from './music-visual';

/**
 * 附件用途由用户锁定或交给导演判断。
 */
export type MusicImageRole = 'auto' | 'background' | 'reference';

/**
 * 一轮对话实际使用的工程图片。重新生成时复用本地标识，不持久化路径、文件和预览地址。
 */
export interface MusicImageInput {
  /**
   * 已入库的工程素材标识
   */
  assetId: string;
  /**
   * 用户发送时选择的用途，自动判断的结果不写回这里
   */
  role: MusicImageRole;
}

/**
 * 背景只允许修改布局与动态数值，不能通过模型传入资产标识和路径。
 */
export type MusicImageEdit = Partial<
  Pick<
    MusicVisualBackgroundImage,
    'fitMode' | 'zoom' | 'focalX' | 'focalY' | 'dim' | 'blur' | 'drift' | 'beatZoom' | 'panParallax' | 'overlayOpacity'
  >
> & {
  /**
   * 相对当前缩放的倍率，和绝对缩放互斥。
   */
  scaleBy?: number;
};

/**
 * 语义解析阶段的受限输出。宿主根据实际附件、活跃版本和画布状态确定可执行操作。
 */
export interface MusicEditPlan {
  /**
   * 本轮主画面操作
   */
  visual: (typeof MUSIC_VISUAL_OPERATIONS)[number];
  /**
   * 与本轮图片顺序一一对应的用途
   */
  photos: Exclude<MusicImageRole, 'auto'>[];
  /**
   * 只有用户明确要求替换画面时才允许离开当前图片
   */
  replace?: boolean;
  /**
   * 目标画幅
   */
  aspectRatio?: AspectRatio;
  /**
   * 对底图构图和动效的增量编辑
   */
  frame?: MusicImageEdit;
  /**
   * 附加的可写参数组
   */
  tools: (typeof MUSIC_EDIT_TOOLS)[number][];
}
