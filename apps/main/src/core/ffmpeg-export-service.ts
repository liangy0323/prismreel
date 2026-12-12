import { resolveSourceAsset } from './export-source';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { isAbsolute, join, normalize } from 'node:path';
import { app, dialog, MessageChannelMain, shell } from 'electron';
import type { BrowserWindow, MessagePortMain } from 'electron';
import ffmpegStatic from 'ffmpeg-static';
import { IPC_CHANNELS } from '@prismreel/shared';
import type {
  ExportCapabilities,
  ExportPickSavePathOptions,
  ExportPickSavePathResult,
  ExportStartResult,
  ExportVideoEncoderInfo,
  ExportVideoEncoderKind,
} from '@prismreel/shared';

import type { ExportSessionPort, ExportSessionWindowAdapter } from '../types/modules/export';
import { resolveUnpackedFfmpegPath } from '../utils/modules/paths';
import { getActiveExportDirectory } from './export-dir-service';
import { createExportSessionManager } from './export-session-runner';
import { buildVideoEncoderArgs, getVideoEncoderInfo, sanitizeExportFileName } from './ffmpeg-args';

let cachedCapabilities: ExportCapabilities | null = null;
let capabilitiesProbePromise: Promise<ExportCapabilities> | null = null;

/**
 * 获取当前操作系统优先探测的 GPU 硬件编码器候选顺序
 */
const getHardwareEncoderCandidatesForPlatform = (): ExportVideoEncoderKind[] => {
  if (process.platform === 'win32') {
    return ['h264_nvenc', 'h264_amf', 'h264_qsv', 'h264_mf'];
  }
  if (process.platform === 'darwin') {
    return ['h264_videotoolbox'];
  }
  return ['h264_nvenc'];
};

/**
 * 解析当前平台可用的本地 FFmpeg 二进制路径（支持环境变量覆盖与 asarUnpack 路径替换）
 */
const resolveFfmpegBinaryPath = (): string | null => {
  const envOverride = process.env.PRISMREEL_FFMPEG_PATH?.trim();
  if (envOverride && existsSync(envOverride)) {
    return envOverride;
  }

  const staticPath = resolveUnpackedFfmpegPath(ffmpegStatic, app.isPackaged);
  if (staticPath && existsSync(staticPath)) {
    return staticPath;
  }

  return null;
};

/**
 * 对单个候选硬件编码器执行轻量化真机编码探测（4 帧 640×360 yuv420p → null，复用正式导出同款参数）
 */
const probeSingleEncoder = (ffmpegPath: string, encoder: ExportVideoEncoderKind): Promise<boolean> => {
  return new Promise<boolean>((resolve) => {
    const args = [
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=c=black:s=640x360:r=30:d=0.15',
      '-frames:v',
      '4',
      ...buildVideoEncoderArgs(encoder, 'high'),
      '-f',
      'null',
      '-',
    ];

    let settled = false;
    const child = spawn(ffmpegPath, args, {
      stdio: ['ignore', 'ignore', 'ignore'],
      windowsHide: true,
    });

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        try {
          child.kill('SIGKILL');
        } catch {
          // 忽略已退出异常。
        }
        resolve(false);
      }
    }, 3_500);

    child.once('error', () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(false);
      }
    });

    child.once('close', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(code === 0);
      }
    });
  });
};

/**
 * 探测并缓存本机可用的 FFmpeg GPU 硬件 H.264 编码器（单次并发去重，失败安全回退 CPU x264）
 */
export const getExportCapabilities = async (): Promise<ExportCapabilities> => {
  if (cachedCapabilities) {
    return cachedCapabilities;
  }
  if (capabilitiesProbePromise) {
    return capabilitiesProbePromise;
  }

  capabilitiesProbePromise = (async (): Promise<ExportCapabilities> => {
    const cpuFallback = getVideoEncoderInfo('libx264');
    const ffmpegPath = resolveFfmpegBinaryPath();
    if (!ffmpegPath) {
      return { preferredEncoder: cpuFallback, availableHardwareEncoders: [] };
    }

    const candidates = getHardwareEncoderCandidatesForPlatform();
    const available: ExportVideoEncoderInfo[] = [];

    for (const candidate of candidates) {
      const ok = await probeSingleEncoder(ffmpegPath, candidate);
      if (ok) {
        available.push(getVideoEncoderInfo(candidate));
        // 命中第一档原生专有硬件编码器（NVENC/AMF/QSV/VideoToolbox）即可短路返回，缩短探测耗时
        if (candidate !== 'h264_mf') {
          break;
        }
      }
    }

    const result: ExportCapabilities = {
      preferredEncoder: available[0] ?? cpuFallback,
      availableHardwareEncoders: available,
    };
    cachedCapabilities = result;
    return result;
  })().finally(() => {
    capabilitiesProbePromise = null;
  });

  return capabilitiesProbePromise;
};

/**
 * 解析当前默认导出根目录（自动化冒烟环境允许通过 `PRISMREEL_EXPORT_DIR` 隔离落盘位置）
 */
const resolveDefaultExportDir = (): string => {
  const envDir = process.env.PRISMREEL_EXPORT_DIR?.trim();
  if (envDir && isAbsolute(envDir)) {
    return normalize(envDir);
  }
  return getActiveExportDirectory();
};

/**
 * 将 Electron `BrowserWindow` 封装为导出会话管理器所需的最小窗口适配器
 */
const createWindowAdapter = (win: BrowserWindow): ExportSessionWindowAdapter => {
  const contents = win.webContents;
  let invalidated: (() => void) | undefined;
  const onNavigation = (details: Electron.Event<Electron.WebContentsDidStartNavigationEventParams>) => {
    if (details.isMainFrame && !details.isSameDocument) invalidated?.();
  };
  return {
    isDestroyed: () => win.isDestroyed() || win.webContents.isDestroyed(),
    postExportPort: (transferPort: unknown) => {
      win.webContents.postMessage(IPC_CHANNELS.EXPORT_PORT, null, [transferPort as MessagePortMain]);
    },
    onDestroyed: (listener: () => void) => {
      invalidated = listener;
      contents.on('destroyed', listener);
      contents.on('render-process-gone', listener);
      contents.on('did-start-navigation', onNavigation);
    },
    offDestroyed: (listener: () => void) => {
      invalidated = undefined;
      contents.off('destroyed', listener);
      contents.off('render-process-gone', listener);
      contents.off('did-start-navigation', onNavigation);
    },
  };
};

const exportSessionManager = createExportSessionManager({
  resolveFfmpegPath: resolveFfmpegBinaryPath,
  getCapabilities: getExportCapabilities,
  getDefaultExportDir: resolveDefaultExportDir,
  resolveSourceAsset: async (ref) => {
    if (!resolveSourceAsset) throw new Error('音频素材服务不可用');
    return resolveSourceAsset(ref);
  },
  getSourceAssetsRoot: () => join(app.getPath('userData'), 'assets'),
  createChannel: () => {
    const { port1, port2 } = new MessageChannelMain();
    return {
      mainPort: port1 as unknown as ExportSessionPort,
      rendererPort: port2,
    };
  },
  spawnFfmpeg: (ffmpegPath, args) => {
    return spawn(ffmpegPath, args, {
      stdio: ['pipe', 'ignore', 'pipe'],
      windowsHide: true,
    });
  },
});

/**
 * 弹出系统保存对话框供用户挑选 MP4 输出位置，并将确认路径登记到本次会话白名单
 */
export const pickExportSavePath = async (
  win: BrowserWindow,
  options?: ExportPickSavePathOptions
): Promise<ExportPickSavePathResult> => {
  const safeName = sanitizeExportFileName(options?.suggestedFileName);
  const defaultDir = getActiveExportDirectory();

  const result = await dialog.showSaveDialog(win, {
    title: '导出高清 MP4 成片',
    defaultPath: join(defaultDir, safeName),
    filters: [{ name: 'MP4 视频 (*.mp4)', extensions: ['mp4'] }],
    properties: ['showOverwriteConfirmation', 'createDirectory'],
  });

  if (result.canceled || !result.filePath) {
    return { canceled: true };
  }

  const filePath = result.filePath.toLowerCase().endsWith('.mp4') ? result.filePath : `${result.filePath}.mp4`;
  exportSessionManager.registerApprovedSavePath(filePath);
  return {
    canceled: false,
    filePath,
  };
};

/**
 * 仅允许在系统文件管理器中定位本应用最近一次成功导出的 MP4 成片路径（防任意路径滥用）
 */
export const revealExportedFile = (targetPath: string): boolean => {
  const lastExportedFilePath = exportSessionManager.getLastExportedFilePath();
  if (!targetPath || !lastExportedFilePath) {
    return false;
  }
  if (normalize(targetPath) !== normalize(lastExportedFilePath)) {
    return false;
  }
  if (!existsSync(lastExportedFilePath)) {
    return false;
  }
  shell.showItemInFolder(lastExportedFilePath);
  return true;
};

/**
 * 查询当前是否存在正在准备或编码中的视频导出任务，供应用更新流程防止中途强退打断导出
 */
export const hasActiveExport = (): boolean => {
  return exportSessionManager.hasActiveExport();
};

/**
 * 取消当前正在准备或编码中的视频导出会话，并仅回收本次任务临时文件
 */
export const cancelActiveExport = async (): Promise<void> => {
  await exportSessionManager.cancelActiveExport();
};

/**
 * 应用退出前等待编码子进程关闭并回收本次任务临时文件
 */
export const disposeActiveExport = (): Promise<void> => {
  return exportSessionManager.disposeActiveExport();
};

/**
 * 启动一次本地 FFmpeg 二进制流背压 MP4 导出会话（经 `MessagePort` 结构化克隆传递帧数据 + 6 帧 Credit Window）
 *
 * 副作用：写入同目录任务临时 MP4 文件（以及可选临时 WAV），编码成功后原子替换最终目标 MP4，
 * 取消或报错时仅清理任务临时文件，绝不删除用户原有目标文件。
 */
export const startExportSession = async (win: BrowserWindow, rawOptions: unknown): Promise<ExportStartResult> => {
  return exportSessionManager.startExportSession(createWindowAdapter(win), rawOptions);
};
