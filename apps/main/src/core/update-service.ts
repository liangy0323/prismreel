import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { statfs } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { app, dialog, net, shell } from 'electron';
import { IPC_CHANNELS } from '@prismreel/shared';
import type {
  UpdateClearCacheResult,
  UpdateInstallResult,
  UpdatePreferencesPatch,
  UpdatePreferencesResponse,
  UpdateStateSnapshot,
  UpdateVerifyLocalFileInput,
  UpdateVerifyLocalFileResult,
} from '@prismreel/shared';

import type { ReadyLocalPackageRecord, UpdateFetchResponse } from '@/types';

import { hasActiveExport } from './ffmpeg-export-service';
import { persistUpdatePreferences, readUpdatePreferences } from './store-service';
import { detectInstallFlavorFromEnv, isTrustedReleasePageUrl, isTrustedUpdateUrl } from './update-manifest';
import { createUpdateManager, sanitizeUpdatePreferences } from './update-runner';
import { getMainWindow } from './window-manager';

const MAX_REDIRECT_HOPS = 6;
const MACOS_CLEAR_QUARANTINE_COMMAND = 'xattr -cr /Applications/PrismReel.app';

/**
 * 通过 Electron 原生 net.request 发起受控 HTTP 请求：
 * - 自动继承 Chromium / 操作系统代理与证书链；
 * - 在 redirect 钩子中于发出跳转前逐跳校验 HTTPS 与主机白名单，避免 net.fetch manual 重定向抛 Redirect was cancelled；
 * - 使用空闲读取超时（收到数据即续期），避免大体积安装包下载被误杀。
 */
const fetchWithTrustedRedirects = (
  initialUrl: string,
  options: {
    headers?: Record<string, string>;
    signal: AbortSignal;
    mirrorBaseUrl: string;
    allowDevLocalhost: boolean;
    timeoutMs: number;
  }
): Promise<UpdateFetchResponse> => {
  if (
    !isTrustedUpdateUrl(initialUrl, {
      mirrorBaseUrl: options.mirrorBaseUrl,
      allowDevLocalhost: options.allowDevLocalhost,
    })
  ) {
    return Promise.reject(new Error('更新请求地址未通过安全主机白名单校验，已阻止连接。'));
  }

  return new Promise<UpdateFetchResponse>((resolve, reject) => {
    let settled = false;
    let redirectHops = 0;
    let currentUrl = initialUrl;
    let abortActiveStream: ((error: Error) => void) | null = null;

    const req = net.request({
      url: initialUrl,
      method: 'GET',
      redirect: 'manual',
    });

    if (options.headers) {
      for (const [key, value] of Object.entries(options.headers)) {
        req.setHeader(key, value);
      }
    }

    let idleTimer: ReturnType<typeof setTimeout> | null = null;
    const clearIdleTimer = (): void => {
      if (idleTimer) {
        clearTimeout(idleTimer);
        idleTimer = null;
      }
    };

    const failRequest = (error: Error): void => {
      clearIdleTimer();
      options.signal.removeEventListener('abort', handleAbort);
      abortActiveStream?.(error);
      if (!settled) {
        settled = true;
        reject(error);
      }
      try {
        req.abort();
      } catch {
        // 忽略已结束请求的 abort 异常。
      }
    };

    const resetIdleTimer = (): void => {
      clearIdleTimer();
      idleTimer = setTimeout(() => {
        const timeoutErr = new Error('连接更新源超时，请检查网络连接或系统代理设置。');
        timeoutErr.name = 'TimeoutError';
        failRequest(timeoutErr);
      }, options.timeoutMs);
    };

    const handleAbort = (): void => {
      failRequest(new DOMException('请求已取消。', 'AbortError'));
    };

    if (options.signal.aborted) {
      handleAbort();
      return;
    }

    options.signal.addEventListener('abort', handleAbort, { once: true });
    resetIdleTimer();

    req.on('redirect', (_statusCode, _method, redirectUrl) => {
      resetIdleTimer();
      redirectHops += 1;
      if (redirectHops > MAX_REDIRECT_HOPS) {
        failRequest(new Error('更新请求重定向次数过多，已安全中止。'));
        return;
      }

      let resolvedNextUrl: string;
      try {
        resolvedNextUrl = new URL(redirectUrl, currentUrl).toString();
      } catch {
        failRequest(new Error('更新源返回了格式无效的重定向目标。'));
        return;
      }

      if (
        !isTrustedUpdateUrl(resolvedNextUrl, {
          mirrorBaseUrl: options.mirrorBaseUrl,
          allowDevLocalhost: options.allowDevLocalhost,
        })
      ) {
        failRequest(new Error('更新跳转目标未通过安全主机白名单校验，已阻止连接。'));
        return;
      }

      currentUrl = resolvedNextUrl;
      req.followRedirect();
    });

    req.on('error', (error) => {
      failRequest(error instanceof Error ? error : new Error(String(error)));
    });

    req.on('response', (res) => {
      if (settled) {
        return;
      }
      settled = true;

      let activeController: ReadableStreamDefaultController<Uint8Array> | null = null;
      let streamClosed = false;

      const finishStream = (error?: Error): void => {
        clearIdleTimer();
        options.signal.removeEventListener('abort', handleAbort);
        abortActiveStream = null;
        if (streamClosed) {
          return;
        }
        streamClosed = true;
        if (activeController) {
          try {
            if (error) {
              activeController.error(error);
            } else {
              activeController.close();
            }
          } catch {
            // 忽略流已关闭时的二次操作。
          }
        }
      };

      abortActiveStream = (error) => finishStream(error);

      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          activeController = controller;
          res.on('data', (chunk: Buffer) => {
            resetIdleTimer();
            if (!streamClosed) {
              controller.enqueue(new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength));
            }
          });
          res.once('end', () => finishStream());
          res.once('aborted', () => finishStream(new DOMException('下载连接已中断。', 'AbortError')));
          res.once('error', (err) => finishStream(err instanceof Error ? err : new Error(String(err))));
        },
        cancel() {
          finishStream();
          try {
            req.abort();
          } catch {
            // 忽略已关闭请求。
          }
        },
      });

      const status = res.statusCode;
      resolve({
        status,
        ok: status >= 200 && status < 300,
        getHeader: (name: string) => {
          const raw = res.headers[name.toLowerCase()];
          if (Array.isArray(raw)) return raw[0] ?? null;
          return typeof raw === 'string' ? raw : null;
        },
        text: async () => {
          const MAX_TEXT_BYTES = 2 * 1024 * 1024;
          const rawLen = res.headers['content-length'];
          const declaredLen = Number(Array.isArray(rawLen) ? rawLen[0] : rawLen);
          if (Number.isFinite(declaredLen) && declaredLen > MAX_TEXT_BYTES) {
            await body.cancel().catch(() => undefined);
            throw new Error('更新元信息响应体积超出安全上限。');
          }
          const reader = body.getReader();
          const chunks: Uint8Array[] = [];
          let totalLength = 0;
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (value) {
                totalLength += value.byteLength;
                if (totalLength > MAX_TEXT_BYTES) {
                  await reader.cancel().catch(() => undefined);
                  throw new Error('更新元信息响应体积超出安全上限。');
                }
                chunks.push(value);
              }
            }
          } finally {
            reader.releaseLock();
          }
          const merged = new Uint8Array(totalLength);
          let offset = 0;
          for (const chunk of chunks) {
            merged.set(chunk, offset);
            offset += chunk.byteLength;
          }
          return new TextDecoder('utf-8').decode(merged);
        },
        body,
      });
    });

    req.end();
  });
};

/**
 * 查询目标目录所在卷的剩余可用字节数（不支持 statfs 时安全回退为 null）
 */
const getAvailableDiskBytes = async (targetDir: string): Promise<number | null> => {
  try {
    const info = await statfs(targetDir);
    const bytes = Number(info.bavail) * Number(info.bsize);
    return Number.isFinite(bytes) && bytes >= 0 ? bytes : null;
  } catch {
    return null;
  }
};

/**
 * 向主窗口安全广播更新状态快照
 */
const emitUpdateStateChanged = (snapshot: UpdateStateSnapshot): void => {
  const win = getMainWindow();
  if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) {
    win.webContents.send(IPC_CHANNELS.UPDATE_STATE_CHANGED, snapshot);
  }
};

/**
 * 按当前安装形态执行已通过 SHA-256 校验的本地安装包安装引导
 */
const launchVerifiedLocalPackage = async (record: ReadyLocalPackageRecord): Promise<UpdateInstallResult> => {
  const flavor = detectCurrentInstallFlavor();

  if (flavor === 'win-nsis' && record.packageKind === 'nsis') {
    const installDir = dirname(process.execPath);
    // NSIS 约定 /D= 必须位于命令行最后一个参数且不包裹引号，便于保留用户自定义安装目录。
    const child = spawn(record.filePath, [`/D=${installDir}`], {
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    });
    child.unref();

    setTimeout(() => {
      app.quit();
    }, 350);

    return {
      ok: true,
      mode: 'launched-installer',
      message: '已启动 PrismReel 安装向导，应用将自动退出以完成更新，所有本地项目与模型配置均会完整保留。',
      postInstallHint: '若 Windows SmartScreen 弹出提示，请点击「更多信息」→「仍要运行」继续完成安装。',
    };
  }

  if (process.platform === 'darwin' && record.packageKind === 'dmg') {
    const errorMessage = await shell.openPath(record.filePath);
    if (errorMessage) {
      return {
        ok: false,
        mode: 'blocked',
        code: 'INSTALL_FAILED',
        message: `无法打开 DMG 磁盘映像：${errorMessage}`,
      };
    }

    return {
      ok: true,
      mode: 'opened-dmg',
      message: '已挂载新版 DMG 映像，请将 PrismReel.app 拖入「应用程序」替换旧版后重新打开。',
      postInstallHint: '开源未签名客户端替换后若首次打开提示「已损坏」或「无法验证开发者」，在终端执行下方命令即可：',
      copyCommand: MACOS_CLEAR_QUARANTINE_COMMAND,
    };
  }

  shell.showItemInFolder(record.filePath);
  return {
    ok: true,
    mode: 'revealed-archive',
    message: '已在文件管理器中定位已校验的安装包，请关闭应用后解压或运行覆盖更新（本地项目与密钥不会丢失）。',
    postInstallHint:
      process.platform === 'darwin'
        ? '若替换后 macOS 提示无法验证开发者，可在终端执行下方命令解除隔离属性：'
        : '所有本地项目、模板与加密模型密钥均保存在系统用户数据目录，覆盖程序目录不会影响任何数据。',
    copyCommand: process.platform === 'darwin' ? MACOS_CLEAR_QUARANTINE_COMMAND : undefined,
  };
};

/**
 * 检测当前主进程实际运行的桌面安装形态
 */
const detectCurrentInstallFlavor = () =>
  detectInstallFlavorFromEnv({
    isPackaged: app.isPackaged,
    platform: process.platform,
    arch: process.arch,
    execPath: process.execPath,
    isRosettaTranslated: Boolean(app.runningUnderARM64Translation),
    fileExists: (targetPath) => existsSync(targetPath),
  });

let managerSingleton: ReturnType<typeof createUpdateManager> | null = null;

/**
 * 懒初始化并返回主进程全局更新管理器单例
 */
const getUpdateManager = () => {
  if (managerSingleton) {
    return managerSingleton;
  }

  const devOverride = !app.isPackaged ? process.env.PRISMREEL_UPDATE_MANIFEST_URL?.trim() : undefined;

  managerSingleton = createUpdateManager({
    currentVersion: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    installFlavor: detectCurrentInstallFlavor(),
    isRosettaTranslated: Boolean(app.runningUnderARM64Translation),
    updatesRootDir: join(app.getPath('userData'), 'updates'),
    devManifestOverrideUrl: devOverride,
    readPreferences: () => sanitizeUpdatePreferences(readUpdatePreferences()),
    persistPreferences: (prefs) => persistUpdatePreferences(prefs),
    emitStateChanged: emitUpdateStateChanged,
    hasActiveExport,
    fetchUrl: fetchWithTrustedRedirects,
    getAvailableDiskBytes,
    launchLocalPackage: launchVerifiedLocalPackage,
    openExternalReleaseUrl: async (url) => {
      if (!isTrustedReleasePageUrl(url)) {
        return false;
      }
      await shell.openExternal(url);
      return true;
    },
    revealLocalFile: async (filePath) => {
      if (!existsSync(filePath)) {
        return false;
      }
      shell.showItemInFolder(filePath);
      return true;
    },
    pickLocalPackageFile: async () => {
      const win = getMainWindow();
      const options: Electron.OpenDialogOptions = {
        title: '选择本地 PrismReel 安装包进行 SHA-256 校验',
        properties: ['openFile'],
        filters: [{ name: 'PrismReel 安装包 (*.exe, *.dmg, *.zip)', extensions: ['exe', 'dmg', 'zip'] }],
      };
      const result = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
      if (result.canceled || !result.filePaths[0]) {
        return null;
      }
      return result.filePaths[0];
    },
  });

  return managerSingleton;
};

/**
 * 读取当前更新状态快照
 */
export const getUpdateState = (): UpdateStateSnapshot => getUpdateManager().getState();

/**
 * 读取持久化更新偏好及本地更新缓存占用空间
 */
export const getUpdatePreferences = (): Promise<UpdatePreferencesResponse> => getUpdateManager().getPreferences();

/**
 * 校验并保存更新偏好配置
 */
export const setUpdatePreferences = (patch: UpdatePreferencesPatch): Promise<UpdatePreferencesResponse> =>
  getUpdateManager().setPreferences(patch);

/**
 * 手动触发一次检查更新
 */
export const checkForAppUpdates = (): Promise<UpdateStateSnapshot> =>
  getUpdateManager().checkForUpdates({ manual: true });

/**
 * 下载当前发现版本的匹配安装包并执行 SHA-256 校验
 */
export const downloadAppUpdate = (): Promise<UpdateStateSnapshot> => getUpdateManager().downloadUpdate();

/**
 * 取消进行中的更新包下载
 */
export const cancelAppUpdateDownload = (): UpdateStateSnapshot => getUpdateManager().cancelDownload();

/**
 * 执行当前平台的本地更新安装引导
 */
export const installAppUpdate = (): Promise<UpdateInstallResult> => getUpdateManager().installUpdate();

/**
 * 跳过当前发现版本的提醒提示
 */
export const skipCurrentAppUpdate = (): UpdateStateSnapshot => getUpdateManager().skipCurrentVersion();

/**
 * 清理本地更新缓存目录
 */
export const clearAppUpdateCache = (): Promise<UpdateClearCacheResult> => getUpdateManager().clearCache();

/**
 * 在系统默认浏览器中打开受信任的 GitHub Releases 页面
 */
export const openAppReleasePage = (): Promise<boolean> => getUpdateManager().openReleasePage();

/**
 * 在文件管理器中定位已通过校验的本地更新安装包
 */
export const revealDownloadedAppUpdate = (): Promise<boolean> => getUpdateManager().revealDownloaded();

/**
 * 弹出原生选择框对本地离线安装包执行 SHA-256 校验
 */
export const verifyLocalAppUpdateFile = (input?: UpdateVerifyLocalFileInput): Promise<UpdateVerifyLocalFileResult> =>
  getUpdateManager().verifyLocalFile(input);

/**
 * 主窗口首帧显示后调度延迟静默更新检查与过期缓存回收（零冷启动阻塞）
 */
export const scheduleUpdateStartupMaintenance = (): void => {
  getUpdateManager().scheduleStartupMaintenance();
};

/**
 * 应用退出前回收更新定时器并中断进行中的网络下载
 */
export const disposeUpdateService = (): void => {
  managerSingleton?.dispose();
};
