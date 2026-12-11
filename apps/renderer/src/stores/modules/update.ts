import { UPDATE_DEFAULT_PREFERENCES } from '@prismreel/shared';
import type {
  AppRuntimeInfo,
  UpdateClearCacheResult,
  UpdateInstallResult,
  UpdatePreferences,
  UpdatePreferencesPatch,
  UpdateStateSnapshot,
  UpdateVerifyLocalFileResult,
} from '@prismreel/shared';

import { getElectronApi } from '@/utils';

/**
 * 本地受控应用更新状态 Store
 *
 * 订阅主进程广播的节流更新状态快照，统一承载版本检查、下载进度、安装引导、
 * 偏好配置持久化与本地离线安装包 SHA-256 核验；纯浏览器预览模式优雅降级为空操作。
 */
export const useUpdateStore = defineStore('update', () => {
  const isDesktop = ref(Boolean(getElectronApi()?.update));
  const runtimeInfo = ref<AppRuntimeInfo | null>(null);
  const snapshot = ref<UpdateStateSnapshot | null>(null);
  const preferences = ref<UpdatePreferences>({ ...UPDATE_DEFAULT_PREFERENCES });
  const cacheBytes = ref(0);
  const isSavingPreferences = ref(false);
  const isClearingCache = ref(false);
  const isVerifyingLocal = ref(false);
  const bannerDismissedKey = ref('');
  const lastInstallResult = ref<UpdateInstallResult | null>(null);
  const lastVerifyResult = ref<UpdateVerifyLocalFileResult | null>(null);
  const actionError = ref('');
  const actionNotice = ref('');

  let unsubscribeStateChanged: (() => void) | null = null;
  let initialized = false;

  const readBannerKey = ref('');

  /**
   * 当前用于标识通知条的唯一键，切换为更高版本或进入就绪态时自动重新提醒
   */
  const activeBannerKey = computed<string>(() => {
    const current = snapshot.value;
    if (!current) {
      return '';
    }
    if (current.status === 'ready') {
      return `ready:${current.release?.version || current.downloadedFileName || 'local'}`;
    }
    if (current.status === 'available' && !current.isSkipped && current.release) {
      return `available:${current.release.version}`;
    }
    return '';
  });

  const hasUnreadUpdate = computed(() =>
    Boolean(activeBannerKey.value && activeBannerKey.value !== readBannerKey.value)
  );
  const markUpdateRead = (): void => {
    readBannerKey.value = activeBannerKey.value;
  };

  /**
   * 是否处于下载、校验或安装等不可并发打断的忙碌阶段
   */
  const isBusy = computed<boolean>(() => {
    const status = snapshot.value?.status;
    return status === 'checking' || status === 'downloading' || status === 'verifying' || status === 'installing';
  });

  /**
   * 读取最新偏好配置与本地更新缓存空间占用
   */
  const refreshPreferences = async (): Promise<void> => {
    const api = getElectronApi()?.update;
    if (!api) {
      return;
    }
    try {
      const result = await api.getPreferences();
      preferences.value = result.preferences;
      cacheBytes.value = result.cacheBytes;
    } catch {
      // 偏好读取失败时保留现有内存值，不打断界面展示。
    }
  };

  /**
   * 初始化桌面端更新通道监听并拉取首帧应用信息与更新状态（幂等执行）
   */
  const initUpdateBridge = async (): Promise<void> => {
    const electronAPI = getElectronApi();
    isDesktop.value = Boolean(electronAPI?.update);
    if (!electronAPI?.update || initialized) {
      return;
    }

    initialized = true;
    unsubscribeStateChanged = electronAPI.update.onStateChanged((nextSnapshot) => {
      snapshot.value = nextSnapshot;
      if (nextSnapshot.status === 'ready' || nextSnapshot.status === 'available' || nextSnapshot.status === 'idle') {
        void refreshPreferences();
      }
    });

    const [infoResult, stateResult, prefsResult] = await Promise.allSettled([
      electronAPI.app.getInfo(),
      electronAPI.update.getState(),
      electronAPI.update.getPreferences(),
    ]);

    if (infoResult.status === 'fulfilled') {
      runtimeInfo.value = infoResult.value;
    }
    if (stateResult.status === 'fulfilled') {
      snapshot.value = stateResult.value;
    }
    if (prefsResult.status === 'fulfilled') {
      preferences.value = prefsResult.value.preferences;
      cacheBytes.value = prefsResult.value.cacheBytes;
    }
  };

  /**
   * 注销更新状态事件监听，防止布局卸载时残留监听闭包
   */
  const disposeUpdateBridge = (): void => {
    unsubscribeStateChanged?.();
    unsubscribeStateChanged = null;
    initialized = false;
  };

  /**
   * 手动触发一次检查更新
   */
  const checkForUpdates = async (): Promise<void> => {
    const api = getElectronApi()?.update;
    if (!api) {
      return;
    }
    actionError.value = '';
    actionNotice.value = '';
    lastInstallResult.value = null;
    try {
      snapshot.value = await api.check();
      await refreshPreferences();
    } catch (error) {
      actionError.value = error instanceof Error ? error.message : '检查更新失败，请稍后重试。';
    }
  };

  /**
   * 下载当前匹配平台的更新安装包并自动完成 SHA-256 核验
   */
  const downloadUpdate = async (): Promise<void> => {
    const api = getElectronApi()?.update;
    if (!api) {
      return;
    }
    actionError.value = '';
    actionNotice.value = '';
    lastInstallResult.value = null;
    try {
      snapshot.value = await api.download();
      await refreshPreferences();
    } catch (error) {
      actionError.value = error instanceof Error ? error.message : '下载安装包失败，请稍后重试。';
    }
  };

  /**
   * 中止当前正在进行的安装包下载
   */
  const cancelDownload = async (): Promise<void> => {
    const api = getElectronApi()?.update;
    if (!api) {
      return;
    }
    actionError.value = '';
    try {
      snapshot.value = await api.cancelDownload();
      await refreshPreferences();
    } catch (error) {
      actionError.value = error instanceof Error ? error.message : '取消下载失败。';
    }
  };

  /**
   * 按当前运行平台触发已通过校验的本地安装引导
   */
  const installUpdate = async (): Promise<UpdateInstallResult | null> => {
    const api = getElectronApi()?.update;
    if (!api) {
      return null;
    }
    actionError.value = '';
    actionNotice.value = '';
    try {
      const result = await api.install();
      lastInstallResult.value = result;
      if (!result.ok) {
        actionError.value = result.message;
      } else {
        actionNotice.value = result.message;
      }
      return result;
    } catch (error) {
      actionError.value = error instanceof Error ? error.message : '触发本地安装引导失败。';
      return null;
    }
  };

  /**
   * 跳过当前发现版本的提醒通知
   */
  const skipVersion = async (): Promise<void> => {
    const api = getElectronApi()?.update;
    if (!api) {
      return;
    }
    actionError.value = '';
    actionNotice.value = '';
    try {
      snapshot.value = await api.skipVersion();
      await refreshPreferences();
      actionNotice.value = snapshot.value.message || '已跳过当前版本提醒。';
    } catch (error) {
      actionError.value = error instanceof Error ? error.message : '跳过版本设置失败。';
    }
  };

  /**
   * 校验并保存增量更新偏好设置
   */
  const savePreferences = async (patch: UpdatePreferencesPatch): Promise<boolean> => {
    const api = getElectronApi()?.update;
    if (!api || isSavingPreferences.value) {
      return false;
    }
    isSavingPreferences.value = true;
    actionError.value = '';
    actionNotice.value = '';
    try {
      const result = await api.setPreferences(patch);
      preferences.value = result.preferences;
      cacheBytes.value = result.cacheBytes;
      actionNotice.value = '已保存更新偏好配置。';
      return true;
    } catch (error) {
      actionError.value = error instanceof Error ? error.message : '保存更新偏好失败。';
      return false;
    } finally {
      isSavingPreferences.value = false;
    }
  };

  /**
   * 清理本地更新缓存目录中的历史安装包与未完成分片
   */
  const clearCache = async (): Promise<UpdateClearCacheResult | null> => {
    const api = getElectronApi()?.update;
    if (!api || isClearingCache.value) {
      return null;
    }
    isClearingCache.value = true;
    actionError.value = '';
    actionNotice.value = '';
    try {
      const result = await api.clearCache();
      cacheBytes.value = result.cacheBytes;
      snapshot.value = await api.getState();
      actionNotice.value = result.freedBytes > 0 ? '已清理本地更新缓存。' : '当前没有可清理的更新缓存。';
      return result;
    } catch (error) {
      actionError.value = error instanceof Error ? error.message : '清理更新缓存失败。';
      return null;
    } finally {
      isClearingCache.value = false;
    }
  };

  /**
   * 打开受信任白名单的 GitHub Releases 页面
   */
  const openReleasePage = async (): Promise<void> => {
    const api = getElectronApi()?.update;
    if (!api) {
      return;
    }
    actionError.value = '';
    const opened = await api.openReleasePage().catch(() => false);
    if (!opened) {
      actionError.value = '无法打开 Releases 页面，请检查系统默认浏览器设置。';
    }
  };

  /**
   * 在系统文件管理器中定位已通过校验的本地安装包
   */
  const revealDownloaded = async (): Promise<void> => {
    const api = getElectronApi()?.update;
    if (!api) {
      return;
    }
    actionError.value = '';
    const opened = await api.revealDownloaded().catch(() => false);
    if (!opened) {
      actionError.value = '本地安装包文件不存在，请重新下载或校验。';
    }
  };

  /**
   * 弹出系统文件选择器对本地离线安装包执行 SHA-256 核验
   */
  const verifyLocalFile = async (expectedSha256?: string): Promise<UpdateVerifyLocalFileResult | null> => {
    const api = getElectronApi()?.update;
    if (!api || isVerifyingLocal.value) {
      return null;
    }
    isVerifyingLocal.value = true;
    actionError.value = '';
    actionNotice.value = '';
    lastInstallResult.value = null;
    try {
      const result = await api.verifyLocalFile(expectedSha256?.trim() ? { expectedSha256: expectedSha256.trim() } : {});
      if (result.canceled) {
        return result;
      }
      lastVerifyResult.value = result;
      if (result.matched) {
        actionNotice.value = result.message;
        snapshot.value = await api.getState();
      } else {
        actionError.value = result.message;
      }
      return result;
    } catch (error) {
      actionError.value = error instanceof Error ? error.message : '校验本地安装包失败。';
      return null;
    } finally {
      isVerifyingLocal.value = false;
    }
  };

  /**
   * 在当前会话内暂时收起底部轻量更新通知条
   */
  const dismissBanner = (): void => {
    if (activeBannerKey.value) {
      bannerDismissedKey.value = activeBannerKey.value;
    }
  };

  return {
    isDesktop,
    runtimeInfo,
    snapshot,
    preferences,
    cacheBytes,
    isSavingPreferences,
    isClearingCache,
    isVerifyingLocal,
    lastInstallResult,
    lastVerifyResult,
    actionError,
    actionNotice,
    hasUnreadUpdate,
    markUpdateRead,
    isBusy,
    initUpdateBridge,
    disposeUpdateBridge,
    refreshPreferences,
    checkForUpdates,
    downloadUpdate,
    cancelDownload,
    installUpdate,
    skipVersion,
    savePreferences,
    clearCache,
    openReleasePage,
    revealDownloaded,
    verifyLocalFile,
    dismissBanner,
  };
});
