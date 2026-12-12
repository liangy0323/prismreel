import type { DirectorActionTraceItem, DirectorSessionCall, DirectorToolResult } from '@prismreel/shared';
import type { DirectorSetup, MusicImageBinding, StageCompile } from './director';
import type { EditorDirectorMessage, MusicStageParams } from './editor';
import type { ResolveImage } from './studio';

/**
 * 模型结束后的候选结果。仅在工程写入队列中合并并确定是否生成版本。
 */
export interface MusicToolRound {
  /**
   * 回执由宿主按实际修改填写。
   */
  message: EditorDirectorMessage;
  /**
   * 合并等待期间产生的手调并检查冲突。
   */
  prepare: (before: MusicStageParams, baseline: MusicStageParams, changed: boolean) => MusicStageParams | undefined;
  /**
   * 草稿无法提交时撤销成功标记。
   */
  rejectDraft: (reason: string) => void;
}

/**
 * 单轮音乐工具的本地依赖，图片只允许通过所属工程的素材仓库解码。
 */
export interface MusicToolSetup {
  /**
   * 只有灵感工程可选用内置舞台，原创工程始终关闭。
   */
  allowPresets?: boolean;
  /**
   * 仅用于核对首次构图引用的用户原话。
   */
  prompt?: string;
  /**
   * 本轮开始时的舞台，重试时继续使用同一构图基线。
   */
  base: MusicStageParams;
  /**
   * 用户本次按顺序选择的图片，保留手选用途。
   */
  images: readonly MusicImageBinding[];
  /**
   * 准备完素材后读取的工程上下文。
   */
  context: ReturnType<DirectorSetup['context']>;
  /**
   * 宿主提供的图片绑定与着色器编译接口。
   */
  compile: StageCompile;
  /**
   * 只为取色解析图片，不向模型传输位图。
   */
  resolveImage?: ResolveImage;
  /**
   * 取消时禁止异步完成的结果写入草稿。
   */
  signal: AbortSignal;
}

/**
 * 一轮会话共享的草稿与执行轨迹，提交仍由工程写入队列负责。
 */
export interface MusicToolExecutor {
  /**
   * 发往模型的精简实况，不包含工程路径和运行期图片地址。
   */
  readonly context: Record<string, unknown>;
  /**
   * 上一次成功修改后的候选舞台。
   */
  readonly draft: MusicStageParams;
  /**
   * 按执行顺序记录查询、实际变更与失败。
   */
  readonly trace: DirectorActionTraceItem[];
  /**
   * 草稿有可交付修改，且未违反用户本轮手选的素材用途。
   */
  readonly canCommit: boolean;
  /**
   * 同一组按模型声明顺序执行，逐项返回结果。
   */
  execute: (calls: readonly DirectorSessionCall[]) => Promise<DirectorToolResult[]>;
}
