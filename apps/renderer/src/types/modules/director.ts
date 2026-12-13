import type { Ref } from 'vue';
import type { AgentChatHistoryTurn, AgentServerMessage, MusicImageInput } from '@prismreel/shared';

import type { MusicStageParams } from './editor';
import type { ShaderCompileResult } from './engine-webgl';
import type { MusicToolSetup } from './music-tools';
import type { ResolveImage } from './studio';
import type { ComposerSubmitPayload } from './ui';

/**
 * 重新生成使用原指令的执行前快照，避免相对编辑在已经完成的版本上重复计算。
 */
export interface MusicToolRetry {
  /**
   * 该起始快照所对应的用户消息。
   */
  userId: string;
  /**
   * 第一次执行指令时的起始状态。
   */
  input: MusicStageParams;
  /**
   * 最近一次保存结果，用来区分后续手动修改。
   */
  output: MusicStageParams;
  /**
   * 只在同一舞台实例上应用重试。
   */
  instance: string;
}

/**
 * 导演流中需要立即展示的状态、推理和正文增量。
 */
export type AgentStreamEvent = Extract<
  AgentServerMessage,
  {
    /**
     * 向制作台转发的进度、任务轨迹、推理或正文增量事件类别
     */
    type: 'status' | 'tool-trace' | 'reasoning-delta' | 'text-delta';
  }
>;

/**
 * 导演回合需要的工程上下文和场景校验能力。
 */
export interface DirectorSetup {
  /**
   * 仅在本机按素材编号解码原图，用于提取参考色板。
   */
  resolveImage?: ResolveImage;
  /**
   * 当前工程标识
   */
  projectId: string;
  /**
   * 提交未保存的手工编辑
   */
  flushEdits: () => Promise<void>;
  /**
   * 解析随本轮发送的附件
   */
  prepareContext?: (attachments: ComposerSubmitPayload['attachments']) => Promise<void | string[]>;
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
  context: () => Record<string, unknown> & {
    imageAssets?: { assetId: string; fileName?: string; width?: number; height?: number }[];
  };
}

/**
 * 导演动作落地前的素材解析与试编译接口。
 */
export interface StageCompile {
  /**
   * 按素材标识取得可用背景图元数据
   */
  imageAsset?: (id: string) => Promise<NonNullable<MusicStageParams['backgroundImage']>>;
  /**
   * 验证片段着色器能否编译
   */
  shader: (source: string, previous?: string, stage?: MusicStageParams) => ShaderCompileResult;
  /**
   * 预热并校验完整三维舞台
   */
  scene: (state: MusicStageParams) => Promise<ShaderCompileResult>;
}

/**
 * 用户选择的图片与入库后实际资产一一对应，标识不从模型返回值中读取。
 */
export interface MusicImageBinding extends MusicImageInput {
  /**
   * 用来区分本轮多张图片的文件名
   */
  name: string;
}

/**
 * 一条用户消息对应一次单轨原生工具会话调用，历史用于新建或恢复会话。
 */
export interface MusicToolTurn extends MusicToolSetup {
  /**
   * 工程打开期间复用的会话编号。
   */
  toolSessionId: string;
  /**
   * 用户选择的模型配置。
   */
  modelId: string | null;
  /**
   * 用户原话，不在本地做意图分类。
   */
  prompt: string;
  /**
   * 可用于恢复对话与跨轮素材指代的历史消息。
   */
  history: AgentChatHistoryTurn[];
  /**
   * 仅展示已执行的阶段进度。
   */
  status: (id: string, label: string) => void;
  /**
   * 流式推理增量回调（仅界面实时展示，不落盘）。
   */
  onReasoning?: (chunk: string) => void;
}
