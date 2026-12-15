import path from 'node:path';
import { app } from 'electron';

import { isDev } from './env';
export { resolveUnpackedFfmpegPath } from './ffmpeg-path';

/**
 * 编译后的主进程根目录，由 utils/modules 返回 dist。打包后此目录位于 app.asar 内。
 */
const mainDistDirectory = path.resolve(__dirname, '../..');

/**
 * 为原生窗口与开发版 Dock 提供品牌位图。开发时共享仓库资源，打包版读取 extraResources 中的副本。
 */
export const getAppIconPath = (): string => {
  if (isDev()) {
    return path.resolve(mainDistDirectory, '../../../assets/prismreel.png');
  }
  return path.join(process.resourcesPath, 'prismreel.png');
};

/**
 * 返回 Preload 桥接入口的绝对路径。开发时使用工作区产物，打包后使用 extraResources 中的副本。
 */
export const getPreloadPath = (): string => {
  if (isDev()) {
    return path.resolve(mainDistDirectory, '../../../packages/preload/dist/index.js');
  }
  return path.join(process.resourcesPath, 'preload/index.js');
};

/**
 * 返回打包版渲染页面的绝对路径，供 BrowserWindow 通过 file 协议加载。
 */
export const getProdRendererIndexPath = (): string => {
  return path.join(process.resourcesPath, 'renderer/index.html');
};

/**
 * 返回 AI 导演 UtilityProcess 的入口路径。开发和打包均使用随主进程编译的 dist/agent/worker.js。
 */
export const getAgentWorkerPath = (): string => {
  return path.join(mainDistDirectory, 'agent/worker.js');
};

/**
 * 返回程序化 3D QuickJS-NG 沙箱 UtilityProcess 的入口路径。
 */
export const getThreeSandboxWorkerPath = (): string => {
  return path.join(mainDistDirectory, 'studios/music-visual/three-sandbox-worker.js');
};

/**
 * 拼接当前应用的用户数据路径，供主进程定位本地文件。
 *
 * @param segments 追加到 userData 目录下的相对路径片段。
 * @returns 归一化后的绝对路径。
 */
export const getAppUserDataPath = (...segments: string[]): string => {
  return path.join(app.getPath('userData'), ...segments);
};
