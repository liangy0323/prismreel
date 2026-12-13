import Store from 'electron-store';
import type { ThemeAccent, ThemeMode, UpdatePreferences } from '@prismreel/shared';

import type { PersistentStore, StoredWebSearchConfig } from '@/types';

/**
 * electron-store 单例，非敏感用户偏好保存在应用 userData 下的 config.json。
 * BYOK API Key 使用 safeStorage 加密存储。
 */
const store = new Store() as unknown as PersistentStore;

/**
 * 读取用户上次关闭窗口时的 DIP 坐标。
 */
export const readWindowPlacement = (): unknown => store.get('windowPlacement');

/**
 * 普通窗口边界与最大化状态独立保存。
 */
export const persistWindowPlacement = (bounds: Electron.Rectangle, maximized: boolean): void => {
  store.set('windowPlacement', { ...bounds, maximized });
};

/**
 * 沿用已发行版本的键名，使旧配置可直接读取。
 */
const THEME_STORE_KEY = 'themeMode';

/**
 * 工作台品牌强调色偏好键名。
 */
const THEME_ACCENT_STORE_KEY = 'themeAccent';

/**
 * 用户自定义的默认视频导出目录键名（留空时回退到当前平台自动探测的推荐下载目录）
 */
const EXPORT_DIR_STORE_KEY = 'exportDirectory';

/**
 * 应用本地更新偏好配置键名（仅保存非敏感布尔开关、镜像前缀与冷却时间戳）
 */
const UPDATE_PREFS_STORE_KEY = 'updatePreferences';

/**
 * AI 导演联网搜索配置键名（API Key 仅保存 safeStorage 加密后的密文与脱敏掩码）
 */
const WEB_SEARCH_CONFIG_STORE_KEY = 'webSearchConfig';

/**
 * 读取主题偏好原值，交由主题服务判断缺失或旧数据是否可用。
 */
export const readThemeMode = (): unknown => store.get(THEME_STORE_KEY);

/**
 * 将校验过的桌面主题同步写入本地偏好。写入异常由主题请求的调用方处理。
 *
 * @param mode 当前选定的主题。
 */
export const persistThemeMode = (mode: ThemeMode): void => {
  store.set(THEME_STORE_KEY, mode);
};

/**
 * 读取品牌强调色偏好原值，交由主题服务校验缺失或非法数据。
 */
export const readThemeAccent = (): unknown => store.get(THEME_ACCENT_STORE_KEY);

/**
 * 将校验过的品牌强调色写入本地偏好。
 *
 * @param accent 当前选定的品牌强调色标识。
 */
export const persistThemeAccent = (accent: ThemeAccent): void => {
  store.set(THEME_ACCENT_STORE_KEY, accent);
};

/**
 * 读取已持久化的自定义视频导出目录原值（未设置或已恢复默认时返回空字符串或 undefined）
 */
export const readExportDirectory = (): unknown => store.get(EXPORT_DIR_STORE_KEY);

/**
 * 持久化用户自定义的视频导出目录；传入空字符串表示恢复为跨平台默认规则
 *
 * @param dir 合法的绝对目录路径，或空字符串
 */
export const persistExportDirectory = (dir: string): void => {
  store.set(EXPORT_DIR_STORE_KEY, dir);
};

/**
 * 读取已持久化的本地更新偏好原值，由更新服务负责字段校验与默认值回退
 */
export const readUpdatePreferences = (): unknown => store.get(UPDATE_PREFS_STORE_KEY);

/**
 * 持久化经过校验的本地更新偏好配置
 *
 * @param preferences 规范化后的更新偏好对象。
 */
export const persistUpdatePreferences = (preferences: UpdatePreferences): void => {
  store.set(UPDATE_PREFS_STORE_KEY, preferences);
};

/**
 * 读取已持久化的联网搜索配置原值，由联网搜索服务负责字段校验与密钥安全解密
 */
export const readWebSearchConfig = (): unknown => store.get(WEB_SEARCH_CONFIG_STORE_KEY);

/**
 * 持久化规范化后的联网搜索配置（敏感密钥须先由主进程 safeStorage 加密）
 */
export const persistWebSearchConfig = (config: StoredWebSearchConfig): void => {
  store.set(WEB_SEARCH_CONFIG_STORE_KEY, config);
};
