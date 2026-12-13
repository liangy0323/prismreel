import { MUSIC_PROJECT_CHANNELS } from './music-project';
import { MUSIC_ASSET_CHANNELS } from './music-assets';

/**
 * IPC 通信通道常量表
 *
 * 主进程、Preload 与渲染进程统一引用该常量，避免硬编码字符串漂移。
 */
export const IPC_CHANNELS = {
  ...MUSIC_PROJECT_CHANNELS,
  ...MUSIC_ASSET_CHANNELS,
  /**
   * 获取应用运行时信息（名称、版本、Electron 版本与平台）
   */
  APP_GET_INFO: 'app:get-info',

  /**
   * 切换并保存桌面界面主题。
   */
  THEME_SET_MODE: 'theme:set-mode',

  /**
   * 读取已保存的桌面品牌强调色。
   */
  THEME_GET_ACCENT: 'theme:get-accent',

  /**
   * 切换并保存桌面品牌强调色。
   */
  THEME_SET_ACCENT: 'theme:set-accent',

  /**
   * 获取当前窗口的最大化和置顶状态。
   */
  WINDOW_GET_STATE: 'window:get-state',

  /**
   * 最小化当前窗口
   */
  WINDOW_MINIMIZE: 'window:minimize',

  /**
   * 切换最大化或还原当前窗口
   */
  WINDOW_MAXIMIZE: 'window:maximize',

  /**
   * 切换当前窗口的置顶状态。
   */
  WINDOW_TOGGLE_ALWAYS_ON_TOP: 'window:toggle-always-on-top',

  /**
   * 向所属渲染进程同步最大化和置顶状态。
   */
  WINDOW_STATE_CHANGED: 'window:state-changed',

  /**
   * 关闭当前窗口
   */
  WINDOW_CLOSE: 'window:close',

  /**
   * 上报当前渲染进程是否存在导出或生成中的高成本任务，用于关闭窗口前保护
   */
  WINDOW_SET_CLOSE_GUARD: 'window:set-close-guard',

  /**
   * 主进程在忙碌状态拦截关闭后，通知渲染进程弹出退出确认框
   */
  WINDOW_CLOSE_REQUESTED: 'window:close-requested',

  /**
   * 用户确认中断当前忙碌任务并关闭窗口
   */
  WINDOW_CONFIRM_CLOSE: 'window:confirm-close',

  /**
   * 探测并返回当前主进程可用的 GPU 硬件编码器与导出能力
   */
  EXPORT_CAPABILITIES: 'export:capabilities',

  /**
   * 读取当前生效的视频默认导出目录配置
   */
  EXPORT_GET_DIR: 'export:get-dir',

  /**
   * 打开系统文件夹选择器更改默认视频导出目录
   */
  EXPORT_PICK_DIR: 'export:pick-dir',

  /**
   * 恢复当前操作系统推荐的默认视频导出目录
   */
  EXPORT_RESET_DIR: 'export:reset-dir',

  /**
   * 在系统文件管理器中打开当前默认视频导出目录
   */
  EXPORT_OPEN_DIR: 'export:open-dir',

  /**
   * 弹出系统保存对话框选择 MP4 成片输出路径
   */
  EXPORT_PICK_SAVE_PATH: 'export:pick-save-path',

  /**
   * 启动视频导出任务
   */
  EXPORT_START: 'export:start',

  /**
   * 取消进行中的视频导出任务
   */
  EXPORT_CANCEL: 'export:cancel',

  /**
   * 在系统文件管理器中定位已导出的成片文件
   */
  EXPORT_REVEAL_FILE: 'export:reveal-file',

  /**
   * 主进程向渲染进程传递导出专用 MessagePort 的通道
   */
  EXPORT_PORT: 'export:port',

  /**
   * 懒启动并连接 AI 导演 UtilityProcess
   */
  AGENT_CONNECT: 'agent:connect',

  /**
   * 主进程向渲染进程传递 AI 导演专用 MessagePort 的通道
   */
  AGENT_PORT: 'agent:port',

  /**
   * 读取本地 SQLite 保存的全部脱敏模型配置
   */
  MODELS_LIST: 'models:list',

  /**
   * 新增或更新本地 SQLite 模型配置（API Key 在主进程加密）
   */
  MODELS_SAVE: 'models:save',

  /**
   * 删除指定 ID 的本地模型配置
   */
  MODELS_DELETE: 'models:delete',

  /**
   * 将指定 ID 设为工作台默认模型并返回刷新后的模型列表
   */
  MODELS_SET_DEFAULT: 'models:set-default',

  /**
   * 读取当前应用更新状态快照
   */
  UPDATE_GET_STATE: 'update:get-state',

  /**
   * 主进程向渲染进程推送应用更新状态与节流下载进度
   */
  UPDATE_STATE_CHANGED: 'update:state-changed',

  /**
   * 读取本地更新偏好设置与缓存占用大小
   */
  UPDATE_GET_PREFERENCES: 'update:get-preferences',

  /**
   * 校验并保存本地更新偏好设置
   */
  UPDATE_SET_PREFERENCES: 'update:set-preferences',

  /**
   * 手动触发检查远端最新版本
   */
  UPDATE_CHECK: 'update:check',

  /**
   * 下载当前匹配平台的更新安装包并校验 SHA-256
   */
  UPDATE_DOWNLOAD: 'update:download',

  /**
   * 取消进行中的更新包下载
   */
  UPDATE_CANCEL_DOWNLOAD: 'update:cancel-download',

  /**
   * 触发当前平台已校验更新包的本地安装引导
   */
  UPDATE_INSTALL: 'update:install',

  /**
   * 跳过当前发现版本的提醒通知
   */
  UPDATE_SKIP_VERSION: 'update:skip-version',

  /**
   * 清理本地更新缓存目录中的安装包与分片
   */
  UPDATE_CLEAR_CACHE: 'update:clear-cache',

  /**
   * 打开受信任白名单的 GitHub Releases 页面
   */
  UPDATE_OPEN_RELEASE_PAGE: 'update:open-release-page',

  /**
   * 在系统文件管理器中定位已通过校验的本地安装包
   */
  UPDATE_REVEAL_DOWNLOADED: 'update:reveal-downloaded',

  /**
   * 弹出系统文件选择框校验本地离线安装包 SHA-256
   */
  UPDATE_VERIFY_LOCAL_FILE: 'update:verify-local-file',

  /**
   * 读取脱敏后的 AI 导演联网搜索配置
   */
  WEB_SEARCH_GET_SETTINGS: 'web-search:get-settings',

  /**
   * 保存 AI 导演联网搜索配置并在主进程加密 API Key
   */
  WEB_SEARCH_SAVE_SETTINGS: 'web-search:save-settings',

  /**
   * 执行轻量连通性查询，测试联网搜索网络与密钥配置
   */
  WEB_SEARCH_TEST: 'web-search:test',
} as const;

/**
 * Preload 通过 window.postMessage 向渲染主世界移交 MessagePort 时的协议标记
 */
export const PORT_BRIDGE_TAG = '__prismreel_port__' as const;
