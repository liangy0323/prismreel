import { app, BrowserWindow, nativeTheme, screen } from 'electron';
import { IPC_CHANNELS, THEME_BACKGROUND_COLORS } from '@prismreel/shared';
import type { WindowState } from '@prismreel/shared';

import { disposeAgentProcess } from '@/agent';
import { restoreWindowPlacement } from '@/utils/modules/window-placement';
import { closeDatabase } from './database-service';
import { persistWindowPlacement, readWindowPlacement } from './store-service';
import {
  DEV_RENDERER_URL,
  getAppIconPath,
  getPreloadPath,
  getProdRendererIndexPath,
  isDev,
  isTrustedRendererUrl,
} from '@/utils';

import { getThemeMode } from './theme-service';

/**
 * 持有当前主窗口的引用，窗口关闭时清空，以便应用重新激活时创建新窗口。
 */
let mainWindow: BrowserWindow | null = null;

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

  // 工作台的 Preload 仅服务当前窗口，拦截网页发起的新窗口与离开工作台的导航。
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => {
    if (!isTrustedRendererUrl(event.url)) event.preventDefault();
  });
  win.webContents.on('will-redirect', (event) => {
    if (event.isMainFrame && !isTrustedRendererUrl(event.url)) event.preventDefault();
  });

  const releaseDocument = () => {
    disposeAgentProcess();
    closeDatabase();
  };
  win.webContents.on('did-start-navigation', (navigation) => {
    if (navigation.isMainFrame && !navigation.isSameDocument) releaseDocument();
  });
  win.webContents.on('render-process-gone', releaseDocument);
  win.on('closed', releaseDocument);
  win.on('close', () => {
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
