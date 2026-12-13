import type { MusicImageRole } from '@prismreel/shared';
import type { Component, MaybeRefOrGetter, Ref } from 'vue';

import type { lucideIcons } from '@/components/base/base-icon/icons';
import type { BAR_MAP } from '@/components/base/base-scrollbar/scrollbar-context';

/**
 * 已注册的字符串图标名联合类型
 */
export type LucideIconName = keyof typeof lucideIcons;

/**
 * 全局提示级别
 */
export type ToastTone = 'success' | 'info' | 'warning' | 'error';

/**
 * 正在显示的全局提示条目
 */
export interface ToastItem {
  /**
   * 当前条目的唯一标识
   */
  id: number;
  /**
   * 消息提示级别
   */
  tone: ToastTone;
  /**
   * 提示正文
   */
  message: string;
}

/**
 * Escape 键盘关闭栈节点
 */
export interface EscapeStackEntry {
  /**
   * 当前条目的唯一标识
   */
  id: symbol;
  /**
   * 栈顶弹层的退出回调
   */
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
  /**
   * 纵向滚动距离，单位像素
   */
  scrollTop: number;
  /**
   * 横向滚动距离，单位像素
   */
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
  /**
   * 滚动条根节点
   */
  scrollbarElement: Ref<HTMLDivElement | null>;
  /**
   * 实际滚动的容器节点
   */
  wrapElement: Ref<HTMLDivElement | null>;
}

/**
 * 分段切换器中的单个可选项
 */
export interface SegmentedOption<Value extends string | number> {
  /**
   * 选中后写入模型的值
   */
  value: Value;
  /**
   * 界面显示名称
   */
  label: string;
  /**
   * 选项补充说明
   */
  description?: string;
  /**
   * 展示在条目旁的图标
   */
  icon?: string | Component;
  /**
   * 当前选项是否不可选
   */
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
  /**
   * 选中后写入模型的值
   */
  value: string | number;
  /**
   * 界面显示名称
   */
  label: string;
  /**
   * 选项补充说明
   */
  description?: string;
  /**
   * 选项所属分组
   */
  group?: string;
  /**
   * 当前选项是否不可选
   */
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
  /**
   * 显示标题
   */
  title: string;
  /**
   * 确认操作的具体说明
   */
  message: string;
  /**
   * 确认操作的风险级别
   */
  type?: ConfirmDialogTone;
  /**
   * 确认按钮文案
   */
  confirmText?: string;
  /**
   * 取消按钮文案
   */
  cancelText?: string;
  /**
   * 是否允许点击遮罩取消
   */
  closeOnClickModal?: boolean;
  /**
   * 确认前必须完成的异步操作
   */
  beforeConfirm?: () => void | Promise<void>;
}

/**
 * 设置弹窗左侧导航分区标识
 */
export type SettingsSectionId = 'appearance' | 'models' | 'web-search' | 'export' | 'about';

/**
 * 设置弹窗左侧单条导航定义
 */
export interface SettingsNavItem {
  /**
   * 当前条目的唯一标识
   */
  id: SettingsSectionId;
  /**
   * 界面显示名称
   */
  label: string;
  /**
   * 展示在条目旁的图标
   */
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
  /**
   * 原始输入中匹配的路径片段
   */
  rawMatch: string;
  /**
   * 整理后的本地路径
   */
  normalizedPath: string;
  /**
   * 供界面展示的文件名
   */
  fileName: string;
}

/**
 * 通用创作输入框附带的本地文件项
 */
export interface ComposerAttachment {
  /**
   * 当前条目的唯一标识
   */
  id: string;
  /**
   * 附件名称
   */
  name: string;
  /**
   * 按媒体类型划分的附件类别
   */
  kind: ComposerAttachmentKind;
  /**
   * 音乐工坊中用户指定的图片用途，未选择时由导演解析。
   */
  imageRole?: MusicImageRole;
  /**
   * 文件大小，单位字节
   */
  size: number;
  /**
   * 文件媒体类型
   */
  mimeType: string;
  /**
   * 宿主可用的本地路径，浏览器预览时可能为空
   */
  localPath: string | null;
  /**
   * 当前持有的浏览器文件引用
   */
  file: File | null;
}

/**
 * 通用创作输入框提交事件载荷
 */
export interface ComposerSubmitPayload {
  /**
   * 本次发送的创作指令
   */
  prompt: string;
  /**
   * 当前选择的模型标识
   */
  modelId: string | null;
  /**
   * 随提示词发送的本地附件
   */
  attachments: ComposerAttachment[];
}

/**
 * 附件管理配置项
 */
export interface UseComposerFilesOptions {
  /**
   * 是否接受拖入附件
   */
  allowDrop: MaybeRefOrGetter<boolean>;
  /**
   * 允许选择的文件类型
   */
  accept: MaybeRefOrGetter<string[]>;
  /**
   * 可添加的附件数量上限
   */
  maxFiles: MaybeRefOrGetter<number>;
  /**
   * 单个附件的大小上限，单位兆字节
   */
  maxFileSizeMb: MaybeRefOrGetter<number>;
}
