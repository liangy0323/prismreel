import { app, BrowserWindow } from 'electron';

import { disposeAgentProcess } from '@/agent';
import { DEV_APP_USER_MODEL_ID, PROD_APP_USER_MODEL_ID } from '@/constants';
import { closeDatabase } from '@/core/database-service';
import { initializeExportDirectory } from '@/core/export-dir-service';
import { disposeActiveExport, hasActiveExport } from '@/core/ffmpeg-export-service';
import { disposeUpdateService, scheduleUpdateStartupMaintenance } from '@/core/update-service';
import { createMainWindow, getMainWindow } from '@/core/window-manager';
import { registerIpcHandlers } from '@/ipc';
import { isDev } from '@/utils';
import { registerMusicVisualStudio } from '@/studios/music-visual';
import { disposeThreeSandboxProcess } from '@/studios/music-visual/three-sandbox-bridge';

app.setAppUserModelId(isDev() ? DEV_APP_USER_MODEL_ID : PROD_APP_USER_MODEL_ID);

const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const win = getMainWindow();
    if (win) {
      if (win.isMinimized()) win.restore();
      if (!win.isVisible()) win.show();
      win.focus();
      return;
    }
    createMainWindow();
  });

  let exportExit: Promise<void> | undefined;
  app.on('before-quit', (event) => {
    if (hasActiveExport()) {
      event.preventDefault();
      exportExit ??= disposeActiveExport()
        .catch((error: unknown) => {
          console.error('退出时清理导出任务失败。', error);
        })
        .finally(() => app.quit());
      return;
    }
    disposeUpdateService();
    disposeAgentProcess();
    disposeThreeSandboxProcess();
    closeDatabase();
  });

  registerMusicVisualStudio();
  app.whenReady().then(() => {
    initializeExportDirectory();
    registerIpcHandlers();
    const win = createMainWindow();
    win.once('ready-to-show', () => {
      scheduleUpdateStartupMaintenance();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
}
