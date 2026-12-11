import type { Component, MaybeRefOrGetter, Ref } from 'vue';

import type { LucideIconName } from '@/components/base/base-icon/icons';
import type { BAR_MAP } from '@/components/base/base-scrollbar/scrollbar-context';

export type { LucideIconName };

/**
 * 全局提示级别
 */
export type ToastTone = 'success' | 'info' | 'warning' | 'error';

/**
 * 正在显示的全局提示条目
 */
export interface ToastItem {
  id: number;
  tone: ToastTone;
  message: string;
}

/**
 * Escape 键盘关闭栈节点
 */
export interface EscapeStackEntry {
  id: symbol;
  handler: () => void;
}

/**
 * 外部点击监听的可排除目标元素类型
 */
export type ClickOutsideTarget = HTMLElement | null | undefined;

/**
 * 基础滚动条触达边缘的方向标识
 */
export type ScrollbarDirection = 'top' | 'bottom' | 'left' | 'right';

/**
 * 基础滚动条滚动事件载荷
 */
export interface ScrollbarScrollPayload {
  scrollTop: number;
  scrollLeft: number;
}

/**
 * 单轴滚动条映射定义类型
 */
export type ScrollbarBarConfig = (typeof BAR_MAP)[keyof typeof BAR_MAP];

/**
 * 滚动容器注入给滑块子组件的上下文契约
 */
export interface ScrollbarContext {
  scrollbarElement: Ref<HTMLDivElement | null>;
  wrapElement: Ref<HTMLDivElement | null>;
}

/**
 * 分段切换器中的单个可选项
 */
export interface SegmentedOption<Value extends string | number> {
  value: Value;
  label: string;
  description?: string;
  icon?: string | Component;
  disabled?: boolean;
}

/**
 * 下拉选择器支持的原始值类型
 */
export type SelectValue = string | number | null;

/**
 * 下拉选择器单条选项定义
 */
export interface SelectOption {
  value: string | number;
  label: string;
  description?: string;
  group?: string;
  disabled?: boolean;
}

/**
 * 抽屉滑出方向
 */
export type BaseDrawerDirection = 'rtl' | 'ltr' | 'ttb' | 'btt';

/**
 * 通用空态插画语义变体
 */
export type BaseEmptyVariant = 'default' | 'music' | 'template';

/**
 * 通用空态尺寸档位
 */
export type BaseEmptySize = 'sm' | 'md' | 'lg';

/**
 * 确认弹框语义级别
 */
export type ConfirmDialogTone = 'info' | 'warning' | 'danger';

/**
 * 命令式全局二次确认弹框配置项
 */
export interface ConfirmDialogOptions {
  title: string;
  message: string;
  type?: ConfirmDialogTone;
  confirmText?: string;
  cancelText?: string;
  closeOnClickModal?: boolean;
  beforeConfirm?: () => void | Promise<void>;
}

/**
 * 设置弹窗左侧导航分区标识
 */
export type SettingsSectionId = 'appearance' | 'models' | 'export' | 'about';

/**
 * 设置弹窗左侧单条导航定义
 */
export interface SettingsNavItem {
  id: SettingsSectionId;
  label: string;
  icon: LucideIconName;
}

/**
 * 通用创作输入框附件语义分类
 */
export type ComposerAttachmentKind = 'audio' | 'image' | 'video' | 'other';

/**
 * 粘贴文本中探测到的本机图片路径候选
 */
export interface DetectedLocalImagePath {
  rawMatch: string;
  normalizedPath: string;
  fileName: string;
}

/**
 * 通用创作输入框附带的本地文件项
 */
export interface ComposerAttachment {
  id: string;
  name: string;
  kind: ComposerAttachmentKind;
  size: number;
  mimeType: string;
  localPath: string | null;
  file: File | null;
}

/**
 * 通用创作输入框提交事件载荷
 */
export interface ComposerSubmitPayload {
  prompt: string;
  modelId: string | null;
  attachments: ComposerAttachment[];
}

/**
 * 附件管理配置项
 */
export interface UseComposerFilesOptions {
  allowDrop: MaybeRefOrGetter<boolean>;
  accept: MaybeRefOrGetter<string[]>;
  maxFiles: MaybeRefOrGetter<number>;
  maxFileSizeMb: MaybeRefOrGetter<number>;
}
