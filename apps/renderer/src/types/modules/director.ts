import type { Ref } from 'vue';
import type {
  AgentChatHistoryTurn,
  AgentServerMessage,
  DirectorReflectDiagnostic,
  MusicEditPlan,
  MusicImageInput,
  MusicVisualBackgroundImage,
} from '@prismreel/shared';
import type { ComposerSubmitPayload } from './ui';
import type { MusicStageParams } from './editor';
import type { ShaderCompileResult } from './engine-webgl';
import type { ResolveImage } from './studio';
import type { MusicToolSetup } from './music-tools';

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
   * 允许隔离验收在同一模型和素材上对照新旧执行路径。正常创作按场景与协议选择。
   */
  useNativeTools?: boolean;
  /**
   * 仅在本机按素材编号解码原图，用于提取参考色板。
   */
  resolveImage?: ResolveImage;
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
  context: () => Record<string, unknown> & { imageAssets?: { assetId: string; fileName?: string }[] };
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
  shader: (source: string, previous?: string, stage?: MusicStageParams) => ShaderCompileResult;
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
 * 一条用户消息对应一次工具会话调用，历史只用于新建或恢复会话。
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
   * 用户原话，不在本地做分类。
   */
  prompt: string;
  /**
   * 可用于恢复对话的历史正文。
   */
  history: AgentChatHistoryTurn[];
  /**
   * 上个已提交版本实际应用的工具。
   */
  lastEdits: string[];
  /**
   * 仅展示已执行的进度，回复在保存后发布。
   */
  status: (id: string, label: string) => void;
}

/**
 * 经宿主绑定的编辑计划，首次生成和后续定点修复使用同一份授权。
 */
export interface MusicDirection {
  /**
   * 经素材归属和场景约束核对的操作
   */
  plan: MusicEditPlan;
  /**
   * 真实项目素材和生效的绝对构图，重试不重复计算倍率
   */
  background?: Partial<MusicVisualBackgroundImage> & { assetId: string };
  /**
   * 只需执行已解析的结构化参数，不需要第二次生成
   */
  local: boolean;
}
