import { existsSync, mkdirSync } from 'node:fs';
import { isAbsolute, normalize } from 'node:path';
import { app, dialog, shell } from 'electron';
import type { BrowserWindow } from 'electron';
import type { ExportDirectoryInfo, ExportDirectoryPickResult } from '@prismreel/shared';

import { ensureDirectoryWritable, resolvePlatformDefaultExportDir } from './export-dir-resolver';
import { persistExportDirectory, readExportDirectory } from './store-service';

/**
 * 安全读取 Electron 系统目录（任一项在精简环境中不可用时返回空字符串）
 */
const safeGetAppPath = (name: 'downloads' | 'videos' | 'desktop'): string => {
  try {
    return app.getPath(name);
  } catch {
    return '';
  }
};

/**
 * 解析当前机器的推荐默认视频导出目录（按需自动创建）
 */
const resolveDefaultExportDirectory = (): string => {
  return resolvePlatformDefaultExportDir({
    platform: process.platform,
    pathExists: existsSync,
    ensureWritable: ensureDirectoryWritable,
    downloadsDir: safeGetAppPath('downloads'),
    videosDir: safeGetAppPath('videos'),
    desktopDir: safeGetAppPath('desktop'),
  });
};

/**
 * 读取经校验的自定义导出目录；若未设置或无效则返回 null
 */
const readValidatedCustomExportDir = (): string | null => {
  const raw = readExportDirectory();
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed || !isAbsolute(trimmed)) {
    return null;
  }
  return normalize(trimmed);
};

/**
 * 应用启动初始化默认导出目录（确保目录落地存在，Windows 有 D 盘时自动创建 D:\prismreel-download）
 */
export const initializeExportDirectory = (): ExportDirectoryInfo => {
  const defaultDirectory = resolveDefaultExportDirectory();
  const customDir = readValidatedCustomExportDir();

  if (customDir && ensureDirectoryWritable(customDir)) {
    return {
      directory: customDir,
      defaultDirectory,
      isCustom: customDir !== defaultDirectory,
    };
  }

  return {
    directory: defaultDirectory,
    defaultDirectory,
    isCustom: false,
  };
};

/**
 * 获取当前生效的视频导出目录及默认路径状态（供设置面板与导出弹窗展示）
 */
export const getExportDirectoryInfo = (): ExportDirectoryInfo => {
  return initializeExportDirectory();
};

/**
 * 获取当前应落盘的视频导出目录绝对路径（自动确保目录已创建）
 */
export const getActiveExportDirectory = (): string => {
  return initializeExportDirectory().directory;
};

/**
 * 弹出系统原生文件夹选择器，校验目录可写性后更新并持久化默认导出目录
 *
 * @param win 发起请求的父级窗口
 */
export const pickExportDirectory = async (win: BrowserWindow): Promise<ExportDirectoryPickResult> => {
  const current = initializeExportDirectory();
  const result = await dialog.showOpenDialog(win, {
    title: '选择默认视频导出目录',
    defaultPath: current.directory,
    properties: ['openDirectory', 'createDirectory'],
  });

  if (result.canceled || result.filePaths.length === 0) {
    return {
      ...current,
      canceled: true,
    };
  }

  const pickedPath = normalize(result.filePaths[0]!.trim());
  if (!isAbsolute(pickedPath) || !ensureDirectoryWritable(pickedPath)) {
    return {
      ...current,
      canceled: false,
      error: '所选目录不可写或无访问权限，请换一个磁盘文件夹重试。',
    };
  }

  persistExportDirectory(pickedPath);
  return {
    directory: pickedPath,
    defaultDirectory: current.defaultDirectory,
    isCustom: pickedPath !== current.defaultDirectory,
    canceled: false,
  };
};

/**
 * 清空自定义目录偏好，一键恢复当前操作系统推荐的默认视频导出目录
 */
export const resetExportDirectory = (): ExportDirectoryInfo => {
  persistExportDirectory('');
  const defaultDirectory = resolveDefaultExportDirectory();
  return {
    directory: defaultDirectory,
    defaultDirectory,
    isCustom: false,
  };
};

/**
 * 在系统资源管理器 / Finder 中打开当前默认视频导出目录
 */
export const openExportDirectory = async (): Promise<boolean> => {
  const dir = getActiveExportDirectory();
  try {
    mkdirSync(dir, { recursive: true });
    const errText = await shell.openPath(dir);
    return errText === '';
  } catch {
    return false;
  }
};
