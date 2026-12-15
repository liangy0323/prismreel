import { registerExportSource } from '@/core/export-source';
import { locateAudio } from './audio-service';
import { IPC_CHANNELS } from '@prismreel/shared';
import { getDatabase } from '@/core/database-service';
import { handleFinalSave, handleRendererRequest } from '@/ipc/renderer';
import { cleanupProjectImageAssets, copyProjectAssets } from './asset-service';
import { registerMusicAssetHandlers } from './asset-ipc';
import { MusicProjectService } from './project-service';
import { connectThreeSandboxToRenderer } from './three-sandbox-bridge';

/**
 * 先恢复上次中断的文件清理，再受理本次运行期间的工作台请求。
 */
export const registerMusicVisualHandlers = (): void => {
  registerExportSource(async (ref) => (await locateAudio(ref)).path);
  const service = new MusicProjectService(getDatabase, {
    copy: copyProjectAssets,
    remove: cleanupProjectImageAssets,
  });
  const ready = service.recover().catch((error) => console.warn('[music] 未完成的资产清理将于下次启动重试', error));
  const register = <K extends keyof typeof IPC_CHANNELS, A extends unknown[], T>(
    channel: K,
    fn: (...args: A) => T
  ): void => {
    handleRendererRequest(IPC_CHANNELS[channel], async (_window, ...args: A) => {
      await ready;
      return fn(...args);
    });
  };
  register('MUSIC_PROJECT_LIST', service.listProjects.bind(service));
  register('MUSIC_PROJECT_GET', service.getProject.bind(service));
  register('MUSIC_PROJECT_CREATE', service.createProject.bind(service));
  handleFinalSave(IPC_CHANNELS.MUSIC_PROJECT_SAVE, service.saveProject.bind(service));
  register('MUSIC_PROJECT_SAVE', service.saveProject.bind(service));
  register('MUSIC_PROJECT_DELETE', service.deleteProject.bind(service));
  register('MUSIC_MESSAGE_LIST', service.listMessages.bind(service));
  register('MUSIC_MESSAGE_APPEND', service.appendMessages.bind(service));
  register('MUSIC_MESSAGE_TRACE', service.updateTrace.bind(service));
  register('MUSIC_MESSAGE_CLEAR', service.clearMessages.bind(service));
  register('MUSIC_DIRECTOR_COMMIT', service.commitMusicDirectorTurn.bind(service));
  register('MUSIC_TEMPLATE_LIST', service.listTemplates.bind(service));
  register('MUSIC_TEMPLATE_SAVE', service.saveTemplate.bind(service));
  register('MUSIC_TEMPLATE_APPLY', service.applyTemplate.bind(service));
  register('MUSIC_TEMPLATE_DELETE', service.deleteTemplate.bind(service));
  handleRendererRequest(IPC_CHANNELS.MUSIC_THREE_SANDBOX_CONNECT, (window) =>
    connectThreeSandboxToRenderer(window.webContents)
  );
  registerMusicAssetHandlers((id) => service.hasProject(id), ready);
};
