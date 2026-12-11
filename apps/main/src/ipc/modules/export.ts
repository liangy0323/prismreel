import { IPC_CHANNELS } from '@prismreel/shared';
import type { ExportPickSavePathOptions } from '@prismreel/shared';

import {
  getExportDirectoryInfo,
  openExportDirectory,
  pickExportDirectory,
  resetExportDirectory,
} from '@/core/export-dir-service';
import {
  cancelActiveExport,
  getExportCapabilities,
  pickExportSavePath,
  revealExportedFile,
  startExportSession,
} from '@/core/ffmpeg-export-service';

import { handleRendererRequest } from '../renderer';

/**
 * 注册本地 FFmpeg 二进制流背压视频导出与导出目录管理的全部 IPC 请求处理器
 */
export const registerExportHandlers = (): void => {
  handleRendererRequest(IPC_CHANNELS.EXPORT_CAPABILITIES, () => {
    return getExportCapabilities();
  });

  handleRendererRequest(IPC_CHANNELS.EXPORT_GET_DIR, () => {
    return getExportDirectoryInfo();
  });

  handleRendererRequest(IPC_CHANNELS.EXPORT_PICK_DIR, (win) => {
    return pickExportDirectory(win);
  });

  handleRendererRequest(IPC_CHANNELS.EXPORT_RESET_DIR, () => {
    return resetExportDirectory();
  });

  handleRendererRequest(IPC_CHANNELS.EXPORT_OPEN_DIR, () => {
    return openExportDirectory();
  });

  handleRendererRequest(IPC_CHANNELS.EXPORT_PICK_SAVE_PATH, (win, options?: ExportPickSavePathOptions) => {
    return pickExportSavePath(win, options);
  });

  handleRendererRequest(IPC_CHANNELS.EXPORT_START, (win, rawOptions: unknown) => {
    return startExportSession(win, rawOptions);
  });

  handleRendererRequest(IPC_CHANNELS.EXPORT_CANCEL, () => {
    return cancelActiveExport();
  });

  handleRendererRequest(IPC_CHANNELS.EXPORT_REVEAL_FILE, (_win, filePath: string) => {
    return revealExportedFile(filePath);
  });
};
