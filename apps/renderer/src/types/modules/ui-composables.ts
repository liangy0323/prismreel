import type { Ref } from 'vue';
import type { ComposerAttachment, ComposerSubmitPayload, ToastItem } from './ui';
import type { ConfirmDialogRequest } from './studio';

/**
 * 首页极光背景的主题同步与资源释放入口
 */
export interface StudioAuroraHandle {
  /**
   * 按主题更新光带和底色
   */
  setColors: (color: string, base: string) => void;
  /**
   * 停止动画并释放图形资源
   */
  dispose: () => void;
}

/**
 * 创作输入框的附件状态与拖放操作
 */
export interface ComposerFiles {
  /**
   * 当前提交携带的附件
   */
  attachmentList: Ref<ComposerAttachment[]>;
  /**
   * 文件是否悬停在拖放区域
   */
  isDraggingOver: Ref<boolean>;
  /**
   * 文件校验提示
   */
  fileNotice: Ref<string>;
  /**
   * 校验文件并返回本次接收的附件
   */
  addFiles: (files: FileList | File[]) => ComposerAttachment[];
  /**
   * 添加用户确认的本地文件路径
   */
  addConfirmedLocalPath: (localPath: string, fileName: string) => ComposerAttachment | null;
  /**
   * 按标识移除单个附件
   */
  removeAttachment: (id: string) => void;
  /**
   * 清空附件列表
   */
  clearAttachments: () => void;
  /**
   * 清除校验提示
   */
  clearFileNotice: () => void;
  /**
   * 记录拖入区域的文件
   */
  handleDragEnter: (event: DragEvent) => void;
  /**
   * 允许在区域内放下文件
   */
  handleDragOver: (event: DragEvent) => void;
  /**
   * 移出区域时更新悬停状态
   */
  handleDragLeave: (event: DragEvent) => void;
  /**
   * 接收放下的文件并返回有效附件
   */
  handleDrop: (event: DragEvent) => ComposerAttachment[];
}

/**
 * 用户配置模型后恢复待提交的创作请求
 */
export interface ComposerModelResume {
  /**
   * 暂存因缺少模型而中断的请求
   */
  stageBlockedSubmit: (payload: ComposerSubmitPayload) => void;
  /**
   * 允许从设置页返回时继续提交
   */
  armResumeAfterSettings: () => void;
  /**
   * 取消尚未确认前往设置的请求
   */
  cancelIfNotArmed: () => void;
  /**
   * 清空待恢复的提交状态
   */
  clearPendingResume: () => void;
}

/**
 * 全局确认对话框的只读状态与操作
 */
export interface ConfirmHost {
  /**
   * 当前展示的确认请求
   */
  activeRequest: Readonly<Ref<Readonly<ConfirmDialogRequest> | null>>;
  /**
   * 是否正在等待确认操作完成
   */
  isConfirmPending: Readonly<Ref<boolean>>;
  /**
   * 确认操作失败时展示的提示
   */
  confirmError: Readonly<Ref<string>>;
  /**
   * 取消当前请求
   */
  handleCancel: () => void;
  /**
   * 执行确认回调并交付结果
   */
  handleConfirm: () => Promise<void>;
}

/**
 * 限制鼠标按下和释放位置的点击处理器
 */
export interface SameTargetHandlers {
  /**
   * 仅在按下和释放目标一致时响应点击
   */
  onClick: (event: MouseEvent) => void;
  /**
   * 记录按下目标
   */
  onMousedown: (event: MouseEvent) => void;
  /**
   * 记录释放目标
   */
  onMouseup: (event: MouseEvent) => void;
}

/**
 * 弹层打开期间的页面滚动控制
 */
export interface ScrollLock {
  /**
   * 锁定页面滚动
   */
  lock: () => void;
  /**
   * 释放当前滚动锁
   */
  unlock: () => void;
}

/**
 * 全局轻提示队列
 */
export interface ToastHost {
  /**
   * 正在显示的提示列表
   */
  items: Readonly<Ref<readonly Readonly<ToastItem>[]>>;
  /**
   * 按标识关闭提示
   */
  dismissToast: (id: number) => void;
}

/**
 * 浮层的层叠顺序管理
 */
export interface ZIndexController {
  /**
   * 分配新的顶层序号
   */
  nextZIndex: () => number;
  /**
   * 读取当前顶层序号
   */
  getCurrentZIndex: () => number;
}
