import { IPC_CHANNELS } from '@prismreel/shared';
import type { UpdatePreferencesPatch, UpdateVerifyLocalFileInput } from '@prismreel/shared';

import {
  cancelAppUpdateDownload,
  checkForAppUpdates,
  clearAppUpdateCache,
  downloadAppUpdate,
  getUpdatePreferences,
  getUpdateState,
  installAppUpdate,
  openAppReleasePage,
  revealDownloadedAppUpdate,
  setUpdatePreferences,
  skipCurrentAppUpdate,
  verifyLocalAppUpdateFile,
} from '@/core/update-service';

import { handleRendererRequest } from '../renderer';

/**
 * 校验渲染进程传入的增量更新偏好补丁类型
 */
const parsePreferencesPatch = (raw: unknown): UpdatePreferencesPatch => {
  if (!raw || typeof raw !== 'object') {
    throw new Error('更新偏好参数格式无效。');
  }
  const source = raw as Record<string, unknown>;
  const patch: UpdatePreferencesPatch = {};

  if ('autoCheck' in source && source.autoCheck !== undefined) {
    if (typeof source.autoCheck !== 'boolean') {
      throw new Error('autoCheck 必须为布尔值。');
    }
    patch.autoCheck = source.autoCheck;
  }

  if ('includePrerelease' in source && source.includePrerelease !== undefined) {
    if (typeof source.includePrerelease !== 'boolean') {
      throw new Error('includePrerelease 必须为布尔值。');
    }
    patch.includePrerelease = source.includePrerelease;
  }

  if ('mirrorBaseUrl' in source && source.mirrorBaseUrl !== undefined) {
    if (typeof source.mirrorBaseUrl !== 'string') {
      throw new Error('镜像加速地址必须为文本。');
    }
    patch.mirrorBaseUrl = source.mirrorBaseUrl;
  }

  if ('skippedVersion' in source && source.skippedVersion !== undefined) {
    if (typeof source.skippedVersion !== 'string') {
      throw new Error('跳过版本号必须为文本。');
    }
    patch.skippedVersion = source.skippedVersion;
  }

  return patch;
};

/**
 * 校验渲染进程传入的离线安装包校验入参
 */
const parseVerifyLocalInput = (raw: unknown): UpdateVerifyLocalFileInput | undefined => {
  if (raw === undefined || raw === null) {
    return undefined;
  }
  if (typeof raw !== 'object') {
    throw new Error('本地校验参数格式无效。');
  }
  const expectedSha256 = (raw as Record<string, unknown>).expectedSha256;
  if (expectedSha256 !== undefined && typeof expectedSha256 !== 'string') {
    throw new Error('期望 SHA-256 必须为文本。');
  }
  return { expectedSha256 };
};

/**
 * 注册本地受控更新相关的全部受控 IPC 处理器（统一校验主窗口顶层页面来源）
 */
export const registerUpdateHandlers = (): void => {
  handleRendererRequest(IPC_CHANNELS.UPDATE_GET_STATE, () => getUpdateState());
  handleRendererRequest(IPC_CHANNELS.UPDATE_GET_PREFERENCES, () => getUpdatePreferences());
  handleRendererRequest(IPC_CHANNELS.UPDATE_SET_PREFERENCES, (_win, rawPatch: unknown) =>
    setUpdatePreferences(parsePreferencesPatch(rawPatch))
  );
  handleRendererRequest(IPC_CHANNELS.UPDATE_CHECK, () => checkForAppUpdates());
  handleRendererRequest(IPC_CHANNELS.UPDATE_DOWNLOAD, () => downloadAppUpdate());
  handleRendererRequest(IPC_CHANNELS.UPDATE_CANCEL_DOWNLOAD, () => cancelAppUpdateDownload());
  handleRendererRequest(IPC_CHANNELS.UPDATE_INSTALL, () => installAppUpdate());
  handleRendererRequest(IPC_CHANNELS.UPDATE_SKIP_VERSION, () => skipCurrentAppUpdate());
  handleRendererRequest(IPC_CHANNELS.UPDATE_CLEAR_CACHE, () => clearAppUpdateCache());
  handleRendererRequest(IPC_CHANNELS.UPDATE_OPEN_RELEASE_PAGE, () => openAppReleasePage());
  handleRendererRequest(IPC_CHANNELS.UPDATE_REVEAL_DOWNLOADED, () => revealDownloadedAppUpdate());
  handleRendererRequest(IPC_CHANNELS.UPDATE_VERIFY_LOCAL_FILE, (_win, rawInput?: unknown) =>
    verifyLocalAppUpdateFile(parseVerifyLocalInput(rawInput))
  );
};
