import type { UpdatePreferences } from '../../types/modules/update';

/**
 * 更新清单协议版本号，用于主进程解析时进行前后兼容判断
 */
export const UPDATE_MANIFEST_SCHEMA_VERSION = 1 as const;

/**
 * 官方开源仓库路径（owner/repo）
 */
export const UPDATE_GITHUB_REPO = 'liangy0323/prismreel' as const;

/**
 * 官方 GitHub Releases 根地址，外链跳转仅允许落在此白名单前缀下
 */
export const UPDATE_GITHUB_RELEASES_BASE_URL = `https://github.com/${UPDATE_GITHUB_REPO}/releases` as const;

/**
 * 正式版静态更新清单默认下载地址（经 Release 资产重定向，不受 GitHub REST API 60 次/小时限流影响）
 */
export const UPDATE_GITHUB_LATEST_MANIFEST_URL =
  `${UPDATE_GITHUB_RELEASES_BASE_URL}/latest/download/latest.json` as const;

/**
 * 正式版元数据兜底 API 地址（仅当线上最新 Release 发布早于 latest.json 机制返回 404 时降级查询）
 */
export const UPDATE_GITHUB_LATEST_RELEASE_API_URL =
  `https://api.github.com/repos/${UPDATE_GITHUB_REPO}/releases/latest` as const;

/**
 * 预发布测试版清单检索地址（仅在用户主动开启接收预发布测试版时按 ETag 条件请求访问）
 */
export const UPDATE_GITHUB_RELEASES_API_URL =
  `https://api.github.com/repos/${UPDATE_GITHUB_REPO}/releases?per_page=10` as const;

/**
 * 默认允许访问的受信任更新域名白名单（HTTPS 强制）
 */
export const UPDATE_TRUSTED_HOSTS = [
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'api.github.com',
] as const;

/**
 * 允许下载、校验与引导安装的更新包文件扩展名白名单
 */
export const UPDATE_ALLOWED_ASSET_EXTENSIONS = ['.exe', '.dmg', '.zip'] as const;

/**
 * 窗口首帧显示后延迟执行静默检查与旧缓存回收的等待时长（毫秒），确保冷启动零阻塞
 */
export const UPDATE_STARTUP_DELAY_MS = 8_000;

/**
 * 自动静默检查的最小冷却间隔（毫秒，6 小时），避免频繁开关应用重复发请求
 */
export const UPDATE_AUTO_CHECK_COOLDOWN_MS = 6 * 60 * 60 * 1000;

/**
 * 下载进度向渲染进程推送的最小节流间隔（毫秒，约 4Hz），防止高频 IPC 干扰 60fps 渲染
 */
export const UPDATE_PROGRESS_THROTTLE_MS = 250;

/**
 * 拉取更新清单时的单次网络超时上限（毫秒）
 */
export const UPDATE_MANIFEST_TIMEOUT_MS = 15_000;

/**
 * 下载安装包时的空闲读取超时上限（毫秒）
 */
export const UPDATE_DOWNLOAD_TIMEOUT_MS = 30_000;

/**
 * 默认本地更新偏好配置
 */
export const UPDATE_DEFAULT_PREFERENCES: Readonly<UpdatePreferences> = {
  autoCheck: true,
  includePrerelease: false,
  skippedVersion: '',
  mirrorBaseUrl: '',
  lastCheckedAt: 0,
};
