/**
 * 本地受控更新引擎状态枚举
 *
 * - `idle`：尚未检查更新
 * - `checking`：正在拉取并解析远端更新清单
 * - `up-to-date`：当前已为最新版本
 * - `available`：发现更高版本，等待用户下载或处理
 * - `downloading`：正在流式下载更新安装包
 * - `verifying`：正在计算本地安装包 SHA-256 完整性校验值
 * - `ready`：安装包已落盘且通过 SHA-256 校验，等待用户触发安装
 * - `installing`：正在唤起系统安装器或挂载磁盘映像
 * - `error`：网络、清单、空间或校验阶段出错，可随时重试
 */
export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'verifying'
  | 'ready'
  | 'installing'
  | 'error';

/**
 * 当前桌面客户端运行形态，用于匹配对应更新产物与安装策略
 *
 * - `dev`：开发模式运行（允许联调检查与下载，禁止覆盖安装）
 * - `win-nsis`：Windows NSIS 安装版（存在卸载器，携带 /D 保留安装路径启动向导）
 * - `win-portable`：Windows 免安装便携版（下载并校验 zip 后打开目录引导覆盖）
 * - `mac-arm64`：macOS Apple Silicon 原生或转译环境（匹配 mac-arm64.dmg）
 * - `mac-x64`：macOS Intel 环境（匹配 mac-x64.dmg）
 * - `linux`：Linux 平台预留形态
 */
export type UpdateInstallFlavor = 'dev' | 'win-nsis' | 'win-portable' | 'mac-arm64' | 'mac-x64' | 'linux';

/**
 * 更新清单中支持的安装包产物形态
 *
 * - `nsis`：Windows NSIS 安装程序（.exe）
 * - `portable-zip`：Windows 免安装便携压缩包（.zip）
 * - `dmg`：macOS 磁盘映像（.dmg）
 * - `mac-zip`：macOS 压缩包（.zip，供未来签名热替扩展）
 * - `appimage`：Linux AppImage（预留）
 * - `deb`：Linux Debian 安装包（预留）
 */
export type UpdatePackageKind = 'nsis' | 'portable-zip' | 'dmg' | 'mac-zip' | 'appimage' | 'deb';

/**
 * 更新包对应的目标操作系统标识
 *
 * - `win32`：Windows
 * - `darwin`：macOS
 * - `linux`：Linux
 */
export type UpdateAssetPlatform = 'win32' | 'darwin' | 'linux';

/**
 * 更新包对应的目标 CPU 架构标识
 *
 * - `x64`：64 位 x86 架构
 * - `arm64`：64 位 ARM 架构（Apple Silicon 等）
 */
export type UpdateAssetArch = 'x64' | 'arm64';

/**
 * 更新流程可读错误码
 *
 * - `NETWORK_TIMEOUT`：请求超时
 * - `NETWORK_UNREACHABLE`：网络不可达或 HTTP 响应异常
 * - `MANIFEST_INVALID`：更新清单结构或版本号不合法
 * - `ASSET_NOT_FOUND`：当前平台与架构在清单中未找到匹配产物
 * - `DISK_SPACE_LOW`：目标磁盘剩余空间不足
 * - `CHECKSUM_MISMATCH`：下载文件 SHA-256 校验失败
 * - `EXPORT_IN_PROGRESS`：视频导出任务正在进行，禁止退出安装
 * - `DEV_MODE_UNSUPPORTED`：开发态禁止执行安装替换
 * - `INVALID_MIRROR`：自定义镜像地址不合法
 * - `INSTALL_FAILED`：唤起系统安装器或挂载映像失败
 * - `UNKNOWN`：未分类异常
 */
export type UpdateErrorCode =
  | 'NETWORK_TIMEOUT'
  | 'NETWORK_UNREACHABLE'
  | 'MANIFEST_INVALID'
  | 'ASSET_NOT_FOUND'
  | 'DISK_SPACE_LOW'
  | 'CHECKSUM_MISMATCH'
  | 'EXPORT_IN_PROGRESS'
  | 'DEV_MODE_UNSUPPORTED'
  | 'INVALID_MIRROR'
  | 'INSTALL_FAILED'
  | 'UNKNOWN';

/**
 * 单个平台更新产物元数据（来源于 latest.json）
 */
export interface UpdateAssetInfo {
  /**
   * 目标操作系统
   */
  platform: UpdateAssetPlatform;

  /**
   * 目标 CPU 架构
   */
  arch: UpdateAssetArch;

  /**
   * 安装包形态标识
   */
  packageKind: UpdatePackageKind;

  /**
   * 白名单校验后的纯文件名（不含任何目录分隔符）
   */
  fileName: string;

  /**
   * 产物字节大小
   */
  size: number;

  /**
   * 64 位小写十六进制 SHA-256 摘要
   */
  sha256: string;
}

/**
 * GitHub Release 静态更新清单（latest.json）结构
 */
export interface UpdateManifest {
  /**
   * 清单协议版本号，当前固定为 1
   */
  schemaVersion: number;

  /**
   * 目标语义化版本号（如 0.1.2）
   */
  version: string;

  /**
   * 对应 GitHub Release 标签名（如 v0.1.2）
   */
  tag: string;

  /**
   * 发布日期时间（ISO 8601）
   */
  publishedAt: string;

  /**
   * 是否为预发布测试版本
   */
  prerelease: boolean;

  /**
   * 该版本对应的 GitHub Release 页面地址
   */
  releaseUrl: string;

  /**
   * 纯文本更新亮点列表（渲染端仅按纯文本展示，防 XSS）
   */
  highlights: string[];

  /**
   * 本次发布的跨平台产物元数据列表
   */
  assets: UpdateAssetInfo[];
}

/**
 * 展示给渲染端的新版本摘要与匹配产物信息
 */
export interface UpdateReleaseSummary {
  /**
   * 目标语义化版本号
   */
  version: string;

  /**
   * 对应 Release 标签名
   */
  tag: string;

  /**
   * 发布时间（ISO 8601）
   */
  publishedAt: string;

  /**
   * 是否为预发布版本
   */
  prerelease: boolean;

  /**
   * GitHub Release 页面地址
   */
  releaseUrl: string;

  /**
   * 更新摘要纯文本要点列表
   */
  highlights: string[];

  /**
   * 匹配当前运行平台与安装形态的推荐产物（未命中时为 null）
   */
  matchedAsset: UpdateAssetInfo | null;
}

/**
 * 安装包下载进度快照（主进程按 250ms 节流推送）
 */
export interface UpdateProgress {
  /**
   * 已传输字节数
   */
  transferredBytes: number;

  /**
   * 目标总字节数
   */
  totalBytes: number;

  /**
   * 进度百分比（0~100）
   */
  percent: number;

  /**
   * 瞬时平滑下载速率（字节/秒）
   */
  bytesPerSecond: number;
}

/**
 * 持久化在 config.json 中的更新偏好配置
 */
export interface UpdatePreferences {
  /**
   * 启动后是否自动静默检查更新
   */
  autoCheck: boolean;

  /**
   * 是否接收预发布测试版（Pre-release）
   */
  includePrerelease: boolean;

  /**
   * 用户选择跳过提醒的目标版本号（空字符串表示未跳过）
   */
  skippedVersion: string;

  /**
   * 可选自定义 HTTPS 下载加速镜像前缀（空字符串表示直连 GitHub）
   */
  mirrorBaseUrl: string;

  /**
   * 最近一次检查更新的毫秒时间戳
   */
  lastCheckedAt: number;
}

/**
 * 渲染端提交的增量更新偏好补丁
 */
export interface UpdatePreferencesPatch {
  /**
   * 是否开启启动自动静默检查
   */
  autoCheck?: boolean;

  /**
   * 是否开启预发布版本通道
   */
  includePrerelease?: boolean;

  /**
   * 自定义 HTTPS 镜像前缀（传空字符串清空）
   */
  mirrorBaseUrl?: string;

  /**
   * 需要跳过提醒的版本号（传空字符串恢复提醒）
   */
  skippedVersion?: string;
}

/**
 * 查询或保存更新偏好后的完整响应
 */
export interface UpdatePreferencesResponse {
  /**
   * 当前生效的持久化更新偏好
   */
  preferences: UpdatePreferences;

  /**
   * 本地 updates 缓存目录当前总占用字节数
   */
  cacheBytes: number;
}

/**
 * 主进程向渲染进程同步的完整更新状态快照
 */
export interface UpdateStateSnapshot {
  /**
   * 当前更新状态机所处阶段
   */
  status: UpdateStatus;

  /**
   * 当前运行的客户端版本号
   */
  currentVersion: string;

  /**
   * 当前识别出的桌面运行与安装形态
   */
  installFlavor: UpdateInstallFlavor;

  /**
   * 是否检测到 macOS Apple Silicon 正在通过 Rosetta 转译运行 x64 客户端
   */
  isRosettaTranslated: boolean;

  /**
   * 最近一次成功或手动检查的时间戳（毫秒，未检查时为 0）
   */
  lastCheckedAt: number;

  /**
   * 发现的最新版本摘要（无新版或未检查时为 null）
   */
  release: UpdateReleaseSummary | null;

  /**
   * 当前下载进度（仅 downloading 阶段有值）
   */
  progress: UpdateProgress | null;

  /**
   * 已下载并通过 SHA-256 校验的本地安装包文件名（仅 ready / installing 阶段有值）
   */
  downloadedFileName: string | null;

  /**
   * 已下载并通过校验的本地安装包 SHA-256 摘要
   */
  downloadedSha256: string | null;

  /**
   * 当前已就绪的本地包是否来自手动离线文件校验导入
   */
  isLocalManualPackage: boolean;

  /**
   * 当前发现版本是否已被用户标记为跳过提醒
   */
  isSkipped: boolean;

  /**
   * 发生错误时的标准错误码（无错误时为 null）
   */
  errorCode: UpdateErrorCode | null;

  /**
   * 发生错误或状态变更时的可读中文说明（无提示时为空字符串）
   */
  message: string;
}

/**
 * 触发本地安装动作后的执行结果类型
 *
 * - `launched-installer`：已启动 Windows NSIS 安装向导并将退出主程序
 * - `opened-dmg`：已挂载并打开 macOS DMG 磁盘映像
 * - `revealed-archive`：已在系统文件管理器中定位压缩包或更新文件
 * - `blocked`：因开发模式、活跃导出或状态未就绪被安全拦截
 */
export type UpdateInstallActionMode = 'launched-installer' | 'opened-dmg' | 'revealed-archive' | 'blocked';

/**
 * 执行更新安装后的结果反馈
 */
export interface UpdateInstallResult {
  /**
   * 是否成功触发对应平台的安装引导
   */
  ok: boolean;

  /**
   * 本次实际执行的本地安装引导方式
   */
  mode: UpdateInstallActionMode;

  /**
   * 被拦截或执行失败时的错误码
   */
  code?: UpdateErrorCode;

  /**
   * 展示给用户的可读中文说明
   */
  message: string;

  /**
   * 跨平台安装后的补充操作提示（例如 macOS 拖入应用程序与解除隔离说明）
   */
  postInstallHint?: string;

  /**
   * 可供用户一键复制的终端辅助命令（如 macOS xattr -cr）
   */
  copyCommand?: string;
}

/**
 * 清理本地更新缓存后的统计结果
 */
export interface UpdateClearCacheResult {
  /**
   * 本次释放的磁盘字节数
   */
  freedBytes: number;

  /**
   * 清理后剩余缓存字节数
   */
  cacheBytes: number;
}

/**
 * 离线本地安装包 SHA-256 校验入参
 */
export interface UpdateVerifyLocalFileInput {
  /**
   * 可选的用户手工粘贴期望 SHA-256 摘要（留空时尝试自动匹配当前远端清单或同目录 SHA256SUMS.txt）
   */
  expectedSha256?: string;
}

/**
 * 离线本地安装包校验结果
 */
export interface UpdateVerifyLocalFileResult {
  /**
   * 用户是否取消了文件选择对话框
   */
  canceled: boolean;

  /**
   * 选中的安装包文件名
   */
  fileName?: string;

  /**
   * 安装包字节大小
   */
  size?: number;

  /**
   * 主进程实测计算出的 64 位小写 SHA-256 摘要
   */
  actualSha256?: string;

  /**
   * 参与比对的期望 SHA-256 摘要（来源可能是用户输入、同目录 SHA256SUMS.txt 或远端 latest.json）
   */
  expectedSha256?: string;

  /**
   * 期望摘要的解析来源说明
   */
  expectedSource?: 'user-input' | 'checksum-file' | 'manifest' | 'none';

  /**
   * 是否已完成摘要比对且完全一致
   */
  matched: boolean;

  /**
   * 是否已登记为当前可安全触发安装的本地就绪包
   */
  readyForInstall: boolean;

  /**
   * 可读中文校验反馈
   */
  message: string;
}

/**
 * 本地受控更新 API（经 Preload 暴露给渲染进程）
 */
export interface UpdateAPI {
  /**
   * 读取当前完整的更新状态快照
   */
  getState: () => Promise<UpdateStateSnapshot>;

  /**
   * 订阅主进程推送的更新状态与下载进度变化，返回注销函数
   */
  onStateChanged: (listener: (snapshot: UpdateStateSnapshot) => void) => () => void;

  /**
   * 读取持久化更新偏好及本地更新缓存占用空间
   */
  getPreferences: () => Promise<UpdatePreferencesResponse>;

  /**
   * 校验并保存更新偏好设置
   */
  setPreferences: (patch: UpdatePreferencesPatch) => Promise<UpdatePreferencesResponse>;

  /**
   * 手动触发一次检查更新（不受自动检查冷却时间限制）
   */
  check: () => Promise<UpdateStateSnapshot>;

  /**
   * 启动已发现版本的安装包下载与 SHA-256 完整性校验
   */
  download: () => Promise<UpdateStateSnapshot>;

  /**
   * 取消正在进行的安装包下载
   */
  cancelDownload: () => Promise<UpdateStateSnapshot>;

  /**
   * 按当前运行平台与安装形态执行已校验本地安装包的安装引导
   */
  install: () => Promise<UpdateInstallResult>;

  /**
   * 跳过当前发现版本的提醒通知
   */
  skipVersion: () => Promise<UpdateStateSnapshot>;

  /**
   * 清理 userData/updates 目录中的历史更新缓存与临时分片
   */
  clearCache: () => Promise<UpdateClearCacheResult>;

  /**
   * 使用系统默认浏览器打开白名单受信任的 GitHub Release 页面
   */
  openReleasePage: () => Promise<boolean>;

  /**
   * 在系统文件管理器中定位已通过校验的本地更新安装包
   */
  revealDownloaded: () => Promise<boolean>;

  /**
   * 通过系统原生文件选择对话框挑选本地离线安装包并执行 SHA-256 核验
   */
  verifyLocalFile: (input?: UpdateVerifyLocalFileInput) => Promise<UpdateVerifyLocalFileResult>;
}
