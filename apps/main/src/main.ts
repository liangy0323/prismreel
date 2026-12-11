import { app, BrowserWindow } from 'electron';

import { disposeAgentProcess } from '@/agent';
import { DEV_APP_USER_MODEL_ID, PROD_APP_USER_MODEL_ID } from '@/constants';
import { closeDatabase } from '@/core/database-service';
import { initializeExportDirectory } from '@/core/export-dir-service';
import { disposeActiveExport } from '@/core/ffmpeg-export-service';
import { disposeUpdateService, scheduleUpdateStartupMaintenance } from '@/core/update-service';
import { createMainWindow, getMainWindow } from '@/core/window-manager';
import { registerIpcHandlers } from '@/ipc';
import { isDev } from '@/utils';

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

  app.on('before-quit', () => {
    disposeUpdateService();
    disposeActiveExport();
    disposeAgentProcess();
    closeDatabase();
  });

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
