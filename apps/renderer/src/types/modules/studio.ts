import type { Ref } from 'vue';
import type { ModelProfile } from '@prismreel/shared';
import type { ComposerSubmitPayload, ConfirmDialogTone } from './ui';
import type { ShaderTransitionSpec } from './engine-webgl';

/**
 * 规范化后的确认弹框队列条目
 */
export interface ConfirmDialogRequest {
  /**
   * 对话框标题
   */
  title: string;
  /**
   * 需要用户确认的操作说明
   */
  message: string;
  /**
   * 确认操作的风险级别
   */
  type: ConfirmDialogTone;
  /**
   * 确认按钮文案
   */
  confirmText: string;
  /**
   * 取消按钮文案
   */
  cancelText: string;
  /**
   * 是否允许点击遮罩取消
   */
  closeOnClickModal: boolean;
  /**
   * 确认前必须完成的异步操作
   */
  beforeConfirm?: () => void | Promise<void>;
  /**
   * 将选择结果交回调用方
   */
  resolve: (confirmed: boolean) => void;
}

/**
 * 成片安全区参考线及平台遮挡提示。
 */
export interface SafeAreaMeta {
  /**
   * 安全区名称
   */
  label: string;
  /**
   * 底部遮挡提示
   */
  bottomHint: string;
  /**
   * 是否预留右侧操作栏
   */
  hasRightRail: boolean;
}

/**
 * 裁剪条拖动目标，分别为起点、终点、选区和播放头，空值表示闲置。
 */
export type DragMode = 'start' | 'end' | 'move' | 'scrub' | null;

/**
 * 分镜的可选过渡配置，允许未指定或显式清空。
 */
export type Transition = ShaderTransitionSpec | null | undefined;

/**
 * 按受控素材标识加载图片。
 */
export type ResolveImage = (id: string) => Promise<HTMLImageElement>;

/**
 * 从模型设置返回后恢复发送所需的状态与回调。
 */
export interface UseComposerModelResumeDeps {
  /**
   * 读取当前页面的恢复标识
   */
  resumeScopeKey: () => string;
  /**
   * 设置对话框是否打开
   */
  isSettingsOpen: Ref<boolean>;
  /**
   * 当前输入框是否被禁用
   */
  isDisabled: () => boolean;
  /**
   * 导演是否正在生成
   */
  isGenerating: () => boolean;
  /**
   * 读取当前可用的模型
   */
  resolveReadyModel: () => Promise<ModelProfile | null>;
  /**
   * 恢复之前挂起的提交
   */
  onResumeSubmit: (payload: ComposerSubmitPayload) => void;
}

/**
 * 配置模型期间挂起的单次发送请求。
 */
export interface PendingComposerResumeEntry {
  /**
   * 恢复发送的页面作用域
   */
  scopeKey: string;
  /**
   * 待重发的提示词与附件
   */
  payload: ComposerSubmitPayload;
  /**
   * 是否仍在等待设置窗口关闭
   */
  awaitingSettingsClose: boolean;
}
