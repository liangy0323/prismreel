import type { Ref } from 'vue';
import type { AgentServerMessage, DirectorReflectDiagnostic } from '@prismreel/shared';
import type { ComposerSubmitPayload } from './ui';
import type { MusicStageParams } from './editor';
import type { ShaderCompileResult } from './engine-webgl';

/**
 * 导演流中需要立即展示的状态、推理和正文增量。
 */
export type AgentStreamEvent = Extract<
  AgentServerMessage,
  {
    /**
     * 向制作台转发的进度、推理或正文增量事件类别
     */
    type: 'status' | 'reasoning-delta' | 'text-delta';
  }
>;

/**
 * 导演动作试运行得到的草稿与反思诊断。
 */
export interface Review<State> {
  /**
   * 待提交的编辑草稿
   */
  draft: State;
  /**
   * 本轮未通过校验的原因
   */
  diagnostics: DirectorReflectDiagnostic[];
}

/**
 * 导演回合需要的工程上下文和场景校验能力。
 */
export interface DirectorSetup {
  /**
   * 当前工程标识
   */
  projectId: string;
  /**
   * 是否从原创提示词开始
   */
  original?: boolean;
  /**
   * 提交未保存的手工编辑
   */
  flushEdits: () => Promise<void>;
  /**
   * 解析随本轮发送的附件
   */
  prepareContext?: (attachments: ComposerSubmitPayload['attachments']) => Promise<void>;
  /**
   * 当前舞台参数
   */
  stage: Ref<MusicStageParams>;
  /**
   * 试编译生成的舞台
   */
  compile: StageCompile;
  /**
   * 读取本轮导演上下文
   */
  context: () => Record<string, unknown>;
}

/**
 * 导演动作落地前的素材解析与试编译接口。
 */
export interface StageCompile {
  /**
   * 按素材标识取得可用背景图
   */
  imageAsset?: (id: string) => Promise<NonNullable<MusicStageParams['backgroundImage']>>;
  /**
   * 验证片段着色器能否编译
   */
  shader: (source: string) => ShaderCompileResult;
  /**
   * 预热并校验完整舞台
   */
  scene: (state: MusicStageParams) => Promise<ShaderCompileResult>;
}

/**
 * 带可选失败提示的导演参数校验函数。
 */
export type Reader = ((value: unknown) => boolean) & {
  /**
   * 参数校验失败时提供给导演的修正提示
   */
  hint?: string;
};
