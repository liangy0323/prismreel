import type {
  UpdateAPI,
  UpdateInstallFlavor,
  UpdateInstallResult,
  UpdatePackageKind,
  UpdatePreferences,
  UpdateStateSnapshot,
} from '@prismreel/shared';

/**
 * 更新管理器向底层网络层发起请求时的最小响应契约（支持流式读取与 302 受控重定向）
 */
export interface UpdateFetchResponse {
  /**
   * HTTP 状态码
   */
  status: number;

  /**
   * 响应是否处于 2xx 成功范围
   */
  ok: boolean;

  /**
   * 按大小写不敏感方式读取指定响应头
   */
  getHeader: (name: string) => string | null;

  /**
   * 将响应体按 UTF-8 文本完整读出
   */
  text: () => Promise<string>;

  /**
   * 响应体 Web ReadableStream（流式下载安装包时使用）
   */
  body: ReadableStream<Uint8Array> | null;
}

/**
 * 已通过 SHA-256 校验、可供本地安装引导执行的更新包记录
 */
export interface ReadyLocalPackageRecord {
  /**
   * 本地安装包绝对路径
   */
  filePath: string;

  /**
   * 安装包纯文件名
   */
  fileName: string;

  /**
   * 通过校验的 64 位小写 SHA-256 摘要
   */
  sha256: string;

  /**
   * 对应目标版本号（本地手动导入包未知版本号时为空字符串）
   */
  version: string;

  /**
   * 安装包形态标识
   */
  packageKind: UpdatePackageKind | null;

  /**
   * 是否为用户通过本地离线校验导入的安装包
   */
  isManual: boolean;
}

/**
 * 主进程更新状态机（update-runner）的外部宿主依赖注入接口
 *
 * 将 Electron API、文件系统路径与网络实现抽离为可替换接口，确保状态机与安全逻辑可脱离 Electron 完整单元测试。
 */
export interface UpdateManagerDeps {
  /**
   * 当前应用语义化版本号
   */
  currentVersion: string;

  /**
   * 当前运行操作系统平台标识
   */
  platform: NodeJS.Platform;

  /**
   * 当前 CPU 架构标识
   */
  arch: string;

  /**
   * 当前识别出的桌面安装形态
   */
  installFlavor: UpdateInstallFlavor;

  /**
   * macOS 是否运行在 Rosetta ARM64 转译模式下
   */
  isRosettaTranslated: boolean;

  /**
   * 本地更新缓存根目录（通常为 userData/updates）
   */
  updatesRootDir: string;

  /**
   * 开发态可选的覆盖清单 URL（用于本地 Mock 联调与端到端测试）
   */
  devManifestOverrideUrl?: string;

  /**
   * 获取当前毫秒时间戳（便于测试注入可控时钟）
   */
  now?: () => number;

  /**
   * 读取持久化更新偏好
   */
  readPreferences: () => UpdatePreferences;

  /**
   * 保存更新偏好至本地存储
   */
  persistPreferences: (prefs: UpdatePreferences) => void;

  /**
   * 广播最新更新状态快照给渲染进程
   */
  emitStateChanged: (snapshot: UpdateStateSnapshot) => void;

  /**
   * 判断当前是否存在正在准备或编码中的视频导出任务
   */
  hasActiveExport: () => boolean;

  /**
   * 发起受控 HTTP 请求（需由宿主层负责超时、系统代理与重定向主机白名单校验）
   */
  fetchUrl: (
    url: string,
    options: {
      /**
       * 下载时附带的请求头
       */
      headers?: Record<string, string>;
      /**
       * 用于中止网络请求的取消信号
       */
      signal: AbortSignal;
      /**
       * 本次检查使用的更新镜像根地址
       */
      mirrorBaseUrl: string;
      /**
       * 开发调试是否允许使用本机地址
       */
      allowDevLocalhost: boolean;
      /**
       * 请求超时时间，单位毫秒
       */
      timeoutMs: number;
    }
  ) => Promise<UpdateFetchResponse>;

  /**
   * 探测目标磁盘当前可用剩余字节数（返回 null 表示系统不支持，跳过预检）
   */
  getAvailableDiskBytes: (targetDir: string) => Promise<number | null>;

  /**
   * 按当前平台策略执行已通过校验的本地安装包安装引导
   */
  launchLocalPackage: (record: ReadyLocalPackageRecord) => Promise<UpdateInstallResult>;

  /**
   * 打开受信任白名单的 GitHub Releases 页面
   */
  openExternalReleaseUrl: (url: string) => Promise<boolean>;

  /**
   * 在系统文件管理器中定位本地文件
   */
  revealLocalFile: (filePath: string) => Promise<boolean>;

  /**
   * 弹出原生文件选择框供用户挑选本地离线安装包（取消返回 null）
   */
  pickLocalPackageFile: () => Promise<string | null>;
}

/**
 * 语义化版本号解析结果（遵循 SemVer 2.0.0 核心规则）
 */
export interface ParsedSemVer {
  /**
   * 主版本号
   */
  major: number;

  /**
   * 次版本号
   */
  minor: number;

  /**
   * 修订版本号
   */
  patch: number;

  /**
   * 预发布标识符列表（正式版本为空数组）
   */
  prerelease: readonly (number | string)[];
}

/**
 * 检查更新时的触发方式
 */
export interface UpdateCheckOptions {
  /**
   * 是否由用户手动发起
   */
  manual?: boolean;
}

/**
 * 主进程的更新状态与安装包生命周期
 */
export interface UpdateManager extends Pick<
  UpdateAPI,
  'getPreferences' | 'setPreferences' | 'clearCache' | 'openReleasePage' | 'revealDownloaded' | 'verifyLocalFile'
> {
  /**
   * 同步读取更新状态
   */
  getState: () => UpdateStateSnapshot;
  /**
   * 按触发方式检查可用版本
   */
  checkForUpdates: (options?: UpdateCheckOptions) => Promise<UpdateStateSnapshot>;
  /**
   * 下载并校验当前版本的安装包
   */
  downloadUpdate: UpdateAPI['download'];
  /**
   * 中止下载并返回最新状态
   */
  cancelDownload: () => UpdateStateSnapshot;
  /**
   * 启动已经核验的安装包
   */
  installUpdate: UpdateAPI['install'];
  /**
   * 记录用户跳过的版本
   */
  skipCurrentVersion: () => UpdateStateSnapshot;
  /**
   * 延迟执行启动维护，等待时间以毫秒计
   */
  scheduleStartupMaintenance: (delayMs?: number) => void;
  /**
   * 释放计时器并中止进行中的更新任务
   */
  dispose: () => void;
}
