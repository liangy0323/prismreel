import { app, BrowserWindow, dialog, nativeTheme, screen } from 'electron';
import { IPC_CHANNELS, THEME_BACKGROUND_COLORS } from '@prismreel/shared';
import type { WindowCloseGuardReason, WindowState } from '@prismreel/shared';

import { disposeAgentProcess } from '@/agent';
import type { WindowCloseGuardState } from '@/types';
import { restoreWindowPlacement } from '@/utils/modules/window-placement';
import { closeDatabase } from './database-service';
import { disposeActiveExport, hasActiveExport } from './ffmpeg-export-service';
import { persistWindowPlacement, readWindowPlacement } from './store-service';
import {
  buildNativeCloseGuardCopy,
  DEV_RENDERER_URL,
  getAppIconPath,
  getPreloadPath,
  getProdRendererIndexPath,
  isDev,
  isTrustedRendererUrl,
  resolveWindowCloseGuard,
} from '@/utils';

import { getThemeMode } from './theme-service';

/**
 * 持有当前主窗口的引用，窗口关闭时清空，以便应用重新激活时创建新窗口。
 */
let mainWindow: BrowserWindow | null = null;
const closeGuards = new WeakMap<BrowserWindow, WindowCloseGuardState>();

const ensureCloseGuard = (win: BrowserWindow): WindowCloseGuardState => {
  let state = closeGuards.get(win);
  if (!state) {
    state = { reason: 'none', rendererReady: false, allowBusyClose: false, promptingNative: false };
    closeGuards.set(win, state);
  }
  return state;
};

/**
 * 同步渲染进程上报的高成本任务状态，同时标记该窗口可接收关闭确认通知。
 */
export const setWindowCloseGuard = (win: BrowserWindow, reason: WindowCloseGuardReason): void => {
  const state = ensureCloseGuard(win);
  state.reason = reason;
  state.rendererReady = true;
};

/**
 * 用户确认中断忙碌任务后，放行本次窗口关闭并触发真实退出流程。
 */
export const confirmWindowClose = (win: BrowserWindow): void => {
  if (win.isDestroyed()) return;
  const state = ensureCloseGuard(win);
  state.allowBusyClose = true;
  win.close();
};

/**
 * 返回当前主窗口。应用尚未创建窗口或窗口已关闭时返回 null。
 */
export const getMainWindow = (): BrowserWindow | null => mainWindow;

/**
 * 读取 Electron 的真实窗口状态，使标题栏按钮与系统操作保持一致。
 *
 * @param win 当前渲染进程所属的窗口。
 */
export const getWindowState = (win: BrowserWindow): WindowState => ({
  isMaximized: win.isMaximized(),
  isAlwaysOnTop: win.isAlwaysOnTop(),
});

/**
 * 创建并登记主窗口，页面准备好后再显示以避免启动白屏。
 *
 * @returns 浏览器窗口实例。调用时窗口已创建，页面仍可能在加载。
 */
export const createMainWindow = (): BrowserWindow => {
  const mode = getThemeMode();
  const icon = getAppIconPath();
  nativeTheme.themeSource = mode;

  const { maximized, ...placement } = restoreWindowPlacement(
    readWindowPlacement(),
    screen.getPrimaryDisplay().workArea,
    screen.getAllDisplays().map((display) => display.workArea)
  );
  const win = new BrowserWindow({
    icon,
    ...placement,
    titleBarStyle: 'hidden',

    backgroundColor: THEME_BACKGROUND_COLORS[mode],
    show: false,
    webPreferences: {
      preload: getPreloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Windows 在分数缩放屏幕上创建隐藏标题栏时会额外调整边框。显示前按实测 DIP 偏差校正一次，
  // 避免把取整误差写回普通窗口尺寸，导致每次重启都继续变大。
  if (process.platform === 'win32') {
    const { x, y, width, height } = placement;
    win.setBounds({ x, y, width, height });
    const actual = win.getBounds();
    if (actual.width !== width || actual.height !== height) {
      win.setBounds({ x, y, width: width + (width - actual.width), height: height + (height - actual.height) });
    }
  }

  // 工作台的 Preload 仅服务当前窗口，拦截网页发起的新窗口、离开工作台的导航与非白名单设备权限。
  win.webContents.session.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(permission === 'clipboard-sanitized-write');
  });
  win.webContents.session.setPermissionCheckHandler((_webContents, permission) => {
    return permission === 'clipboard-sanitized-write';
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => {
    if (!isTrustedRendererUrl(event.url)) event.preventDefault();
  });
  win.webContents.on('will-redirect', (event) => {
    if (event.isMainFrame && !isTrustedRendererUrl(event.url)) event.preventDefault();
  });

  const guard = ensureCloseGuard(win);
  const resetCloseGuard = (): void => {
    guard.reason = 'none';
    guard.rendererReady = false;
    guard.allowBusyClose = false;
    guard.promptingNative = false;
  };
  const releaseDocument = () => {
    resetCloseGuard();
    disposeAgentProcess();
    closeDatabase();
  };
  win.webContents.on('did-start-navigation', (navigation) => {
    if (navigation.isMainFrame && !navigation.isSameDocument) releaseDocument();
  });
  win.webContents.on('render-process-gone', releaseDocument);
  win.on('closed', () => {
    releaseDocument();
    if (hasActiveExport()) {
      void disposeActiveExport().catch((error: unknown) => {
        console.error('窗口关闭后清理导出任务失败。', error);
      });
    }
  });
  win.on('close', (event) => {
    const busy = resolveWindowCloseGuard(guard.reason, hasActiveExport());
    if (!guard.allowBusyClose && busy !== 'none') {
      event.preventDefault();
      if (win.isMinimized()) win.restore();
      if (!win.isVisible()) win.show();
      win.focus();
      if (guard.rendererReady && !win.webContents.isDestroyed()) {
        win.webContents.send(IPC_CHANNELS.WINDOW_CLOSE_REQUESTED, busy);
        return;
      }
      if (guard.promptingNative) return;
      guard.promptingNative = true;
      const copy = buildNativeCloseGuardCopy(busy);
      void dialog
        .showMessageBox(win, {
          type: 'warning',
          title: copy.title,
          message: copy.message,
          detail: copy.detail,
          buttons: [copy.cancelLabel, copy.confirmLabel],
          defaultId: 0,
          cancelId: 0,
          noLink: true,
        })
        .then(({ response }) => {
          guard.promptingNative = false;
          if (response === 1) confirmWindowClose(win);
        })
        .catch(() => {
          guard.promptingNative = false;
        });
      return;
    }
    persistWindowPlacement(win.getNormalBounds(), win.isMaximized());
  });
  if (process.platform === 'darwin') {
    win.setWindowButtonVisibility(false);
    // 开发版由 Electron 可执行文件启动，Dock 需要显式应用项目图标。
    if (isDev()) app.dock?.setIcon(icon);
  }

  const sendWindowState = (): void => {
    if (!win.webContents.isDestroyed()) {
      win.webContents.send(IPC_CHANNELS.WINDOW_STATE_CHANGED, getWindowState(win));
    }
  };
  win.on('maximize', sendWindowState);
  win.on('unmaximize', sendWindowState);
  win.on('always-on-top-changed', sendWindowState);

  if (isDev()) {
    void win.loadURL(DEV_RENDERER_URL);
  } else {
    void win.loadFile(getProdRendererIndexPath());
  }

  win.once('ready-to-show', () => {
    if (maximized) win.maximize();
    win.show();
  });

  if (isDev()) {
    win.webContents.openDevTools({ mode: 'detach' });
  }

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  mainWindow = win;
  return win;
};
