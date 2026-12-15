import { contextBridge, ipcRenderer, webUtils } from 'electron';
import { musicProjectBridge } from './music-project';
import { musicAssetsBridge } from './music-assets';
import { IPC_CHANNELS, PORT_BRIDGE_TAG } from '@prismreel/shared';
import type {
  ActiveWindowCloseGuardReason,
  IpcBridge,
  PortBridgeWindowMessage,
  UpdateStateSnapshot,
  WindowState,
} from '@prismreel/shared';

/**
 * 将主进程传来的原生 MessagePort 移交至渲染主世界
 *
 * contextIsolation 开启时不能直接经 contextBridge 回调透传 Transferable MessagePort，
 * 必须通过 window.postMessage 显式转移端口所有权以保持二进制零拷贝能力。
 */
const forwardPortChannel = (channel: string): void => {
  ipcRenderer.on(channel, (event) => {
    const [port] = event.ports;
    if (!port) return;
    const payload: PortBridgeWindowMessage = {
      tag: PORT_BRIDGE_TAG,
      channel,
    };
    // 打包态 file:// 下 window.location.origin 为 'null'，因此必须以 '*' 同窗转发（主进程已拦截跨源导航）。
    window.postMessage(payload, '*', [port]);
  });
};

forwardPortChannel(IPC_CHANNELS.EXPORT_PORT);
forwardPortChannel(IPC_CHANNELS.AGENT_PORT);
forwardPortChannel(IPC_CHANNELS.MUSIC_THREE_SANDBOX_PORT);

/**
 * 暴露给渲染进程的安全 IPC 桥接对象
 */
const bridge: IpcBridge = {
  musicVisual: { ...musicProjectBridge, ...musicAssetsBridge },
  /**
   * 应用运行时信息
   */
  app: {
    getInfo: () => ipcRenderer.invoke(IPC_CHANNELS.APP_GET_INFO),
  },

  /**
   * 由主进程应用并持久化的界面主题与品牌强调色。
   */
  theme: {
    setMode: (mode) => ipcRenderer.invoke(IPC_CHANNELS.THEME_SET_MODE, mode),
    getAccent: () => ipcRenderer.invoke(IPC_CHANNELS.THEME_GET_ACCENT),
    setAccent: (accent) => ipcRenderer.invoke(IPC_CHANNELS.THEME_SET_ACCENT, accent),
  },

  /**
   * 窗口操作
   */
  window: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_GET_STATE),
    /**
     * 只向渲染端传递窗口状态。注销函数通过闭包移除本次订阅注册的包装回调。
     */
    onStateChanged: (listener) => {
      const channel = IPC_CHANNELS.WINDOW_STATE_CHANGED;
      const handler = (_event: Electron.IpcRendererEvent, state: WindowState): void => listener(state);
      ipcRenderer.on(channel, handler);

      return () => {
        ipcRenderer.off(channel, handler);
      };
    },
    minimize: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MINIMIZE),
    maximize: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_MAXIMIZE),
    toggleAlwaysOnTop: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_TOGGLE_ALWAYS_ON_TOP),
    close: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_CLOSE),
    setCloseGuard: (reason) => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_SET_CLOSE_GUARD, reason),
    /**
     * 订阅忙碌状态下的关闭拦截通知，返回当前订阅的注销函数。
     */
    onCloseRequested: (listener) => {
      const channel = IPC_CHANNELS.WINDOW_CLOSE_REQUESTED;
      const handler = (_event: Electron.IpcRendererEvent, reason: ActiveWindowCloseGuardReason): void =>
        listener(reason);
      ipcRenderer.on(channel, handler);

      return () => {
        ipcRenderer.off(channel, handler);
      };
    },
    confirmClose: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_CONFIRM_CLOSE),
  },

  /**
   * 文件辅助操作
   */
  file: {
    getPathForFile: (file) => webUtils.getPathForFile(file),
  },

  /**
   * 视频导出控制
   */
  export: {
    getCapabilities: () => ipcRenderer.invoke(IPC_CHANNELS.EXPORT_CAPABILITIES),
    getDirectory: () => ipcRenderer.invoke(IPC_CHANNELS.EXPORT_GET_DIR),
    pickDirectory: () => ipcRenderer.invoke(IPC_CHANNELS.EXPORT_PICK_DIR),
    resetDirectory: () => ipcRenderer.invoke(IPC_CHANNELS.EXPORT_RESET_DIR),
    openDirectory: () => ipcRenderer.invoke(IPC_CHANNELS.EXPORT_OPEN_DIR),
    pickSavePath: (options) => ipcRenderer.invoke(IPC_CHANNELS.EXPORT_PICK_SAVE_PATH, options),
    start: (options) => ipcRenderer.invoke(IPC_CHANNELS.EXPORT_START, options),
    cancel: () => ipcRenderer.invoke(IPC_CHANNELS.EXPORT_CANCEL),
    revealFile: (filePath) => ipcRenderer.invoke(IPC_CHANNELS.EXPORT_REVEAL_FILE, filePath),
  },

  /**
   * AI 导演连接控制
   */
  agent: {
    connect: () => ipcRenderer.invoke(IPC_CHANNELS.AGENT_CONNECT),
  },

  /**
   * 本地 AI 模型配置管理
   */
  models: {
    list: () => ipcRenderer.invoke(IPC_CHANNELS.MODELS_LIST),
    save: (input) => ipcRenderer.invoke(IPC_CHANNELS.MODELS_SAVE, input),
    delete: (id) => ipcRenderer.invoke(IPC_CHANNELS.MODELS_DELETE, id),
    setDefault: (id) => ipcRenderer.invoke(IPC_CHANNELS.MODELS_SET_DEFAULT, id),
  },

  /**
   * 本地受控应用更新管理与状态订阅
   */
  update: {
    getState: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_GET_STATE),
    /**
     * 订阅主进程广播的更新状态与下载进度变化，返回当前订阅的注销函数。
     */
    onStateChanged: (listener) => {
      const channel = IPC_CHANNELS.UPDATE_STATE_CHANGED;
      const handler = (_event: Electron.IpcRendererEvent, snapshot: UpdateStateSnapshot): void => listener(snapshot);
      ipcRenderer.on(channel, handler);

      return () => {
        ipcRenderer.off(channel, handler);
      };
    },
    getPreferences: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_GET_PREFERENCES),
    setPreferences: (patch) => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_SET_PREFERENCES, patch),
    check: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_CHECK),
    download: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_DOWNLOAD),
    cancelDownload: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_CANCEL_DOWNLOAD),
    install: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_INSTALL),
    skipVersion: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_SKIP_VERSION),
    clearCache: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_CLEAR_CACHE),
    openReleasePage: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_OPEN_RELEASE_PAGE),
    revealDownloaded: () => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_REVEAL_DOWNLOADED),
    verifyLocalFile: (input) => ipcRenderer.invoke(IPC_CHANNELS.UPDATE_VERIFY_LOCAL_FILE, input),
  },

  /**
   * AI 导演联网搜索配置与连通测试
   */
  webSearch: {
    getSettings: () => ipcRenderer.invoke(IPC_CHANNELS.WEB_SEARCH_GET_SETTINGS),
    saveSettings: (input) => ipcRenderer.invoke(IPC_CHANNELS.WEB_SEARCH_SAVE_SETTINGS, input),
    test: (input) => ipcRenderer.invoke(IPC_CHANNELS.WEB_SEARCH_TEST, input),
  },
};

contextBridge.exposeInMainWorld('electronAPI', bridge);
