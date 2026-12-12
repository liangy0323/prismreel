import type { Ref } from 'vue';
import type { StageCompositionMetrics, MusicVisualScene } from '@prismreel/shared';
import type {
  EditorDirectorMessage,
  DirectorProgressRow,
  ExportDialogStatus,
  ExportProgressSnapshot,
  ExportRunResult,
  ExportDialogStartPayload,
} from './editor';
import type { StageCompile } from './director';
import type { ForegroundOverlayContext } from './engine-rendering';
import type { Transition } from './studio';
import type { ComposerSubmitPayload } from './ui';

/**
 * 导演对话、流式生成与版本管理
 */
export interface MusicDirectorController {
  /**
   * 对话历史
   */
  messages: Ref<EditorDirectorMessage[]>;
  /**
   * 当前应用的舞台版本
   */
  activeVersionId: Ref<string | null>;
  /**
   * 是否正在生成
   */
  isGenerating: Ref<boolean>;
  /**
   * 导演任务的进度明细
   */
  progressSteps: Ref<DirectorProgressRow[]>;
  /**
   * 尚未完成的回复正文
   */
  streamingContent: Ref<string>;
  /**
   * 模型返回的推理内容
   */
  reasoning: Ref<string>;
  /**
   * 本轮请求开始时间
   */
  startedAt: Ref<number>;
  /**
   * 生成期间的状态标题
   */
  generatingTitle: Ref<string>;
  /**
   * 有待提交的生成结果时等待其写入
   */
  waitForCommit: () => Promise<void> | undefined;
  /**
   * 提交创作指令或重新生成
   */
  submit: (input: ComposerSubmitPayload, regenerate?: boolean) => Promise<void>;
  /**
   * 停止本轮生成
   */
  stop: () => void;
  /**
   * 恢复历史消息对应的舞台版本
   */
  restore: (message: EditorDirectorMessage) => void;
  /**
   * 载入工程会话并定位当前版本
   */
  loadHistory: (history: EditorDirectorMessage[], currentVersion: string | null) => void;
  /**
   * 清空当前会话状态
   */
  clear: () => void;
}

/**
 * 场景图片的预加载、匹配与绑定
 */
export interface SceneImages {
  /**
   * 预加载当前场景和转场所需的图片
   */
  prepare: (scene: MusicVisualScene, transition: Transition) => Promise<void>;
  /**
   * 判断已准备的图片是否匹配当前场景和转场
   */
  matches: (scene: MusicVisualScene, transition: Transition) => boolean;
  /**
   * 将图片绑定到前景绘制上下文
   */
  bind: (overlay: ForegroundOverlayContext, transition: Transition) => void;
}

/**
 * 制作台预览状态及舞台编译入口
 */
export interface MusicEngineController {
  /**
   * 图形上下文是否可用
   */
  gpuReady: Ref<boolean>;
  /**
   * 最近的渲染错误提示
   */
  renderError: Ref<string>;
  /**
   * 预览是否已经绘制过画面
   */
  renderedFrame: Ref<boolean>;
  /**
   * 当前场景画面是否已就绪
   */
  currentFrameReady: Ref<boolean>;
  /**
   * 读取前景绘制上下文
   */
  getOverlay: () => ForegroundOverlayContext;
  /**
   * 编译着色器或场景配置
   */
  compile: Pick<StageCompile, 'shader' | 'scene'>;
  /**
   * 采样当前画面的构图指标
   */
  sampleComposition: () => Promise<StageCompositionMetrics | null>;
}

/**
 * 成片导出对话框状态与操作
 */
export interface MusicExportController {
  /**
   * 当前导出阶段
   */
  exportStatus: Ref<ExportDialogStatus>;
  /**
   * 最近的导出进度
   */
  exportProgress: Ref<ExportProgressSnapshot | null>;
  /**
   * 导出完成后的结果
   */
  exportResult: Ref<ExportRunResult | null>;
  /**
   * 导出失败时的提示
   */
  exportErrorMessage: Ref<string>;
  /**
   * 按照确认的选项开始导出
   */
  handleStartExport: (options: ExportDialogStartPayload) => Promise<void>;
  /**
   * 有活动任务时取消导出
   */
  handleCancelExport: () => Promise<void> | undefined;
  /**
   * 重置导出状态
   */
  handleResetExport: () => void;
}

/**
 * 制作台工程的自动保存控制
 */
export interface MusicPersistenceController {
  /**
   * 立即写入待保存的编辑，必要时强制保存
   */
  flush: (force?: boolean) => Promise<void>;
  /**
   * 开始监听工程变更
   */
  start: () => void;
}
