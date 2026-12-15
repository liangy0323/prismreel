import { ipcRenderer } from 'electron';
import { IPC_CHANNELS } from '@prismreel/shared';
import type { MusicProjectsAPI } from '@prismreel/shared';

/**
 * 将工程与模板请求限定到明确声明的业务通道。
 */
export const musicProjectBridge: MusicProjectsAPI = {
  listProjects: (...args) => ipcRenderer.invoke(IPC_CHANNELS.MUSIC_PROJECT_LIST, ...args),
  getProject: (...args) => ipcRenderer.invoke(IPC_CHANNELS.MUSIC_PROJECT_GET, ...args),
  createProject: (...args) => ipcRenderer.invoke(IPC_CHANNELS.MUSIC_PROJECT_CREATE, ...args),
  flushBeforeUnload: (id, patch) => ipcRenderer.sendSync(IPC_CHANNELS.MUSIC_PROJECT_SAVE, id, patch),
  saveProject: (...args) => ipcRenderer.invoke(IPC_CHANNELS.MUSIC_PROJECT_SAVE, ...args),
  deleteProject: (...args) => ipcRenderer.invoke(IPC_CHANNELS.MUSIC_PROJECT_DELETE, ...args),
  listMessages: (...args) => ipcRenderer.invoke(IPC_CHANNELS.MUSIC_MESSAGE_LIST, ...args),
  appendMessages: (...args) => ipcRenderer.invoke(IPC_CHANNELS.MUSIC_MESSAGE_APPEND, ...args),
  updateTrace: (...args) => ipcRenderer.invoke(IPC_CHANNELS.MUSIC_MESSAGE_TRACE, ...args),
  clearMessages: (...args) => ipcRenderer.invoke(IPC_CHANNELS.MUSIC_MESSAGE_CLEAR, ...args),
  commitMusicDirectorTurn: (...args) => ipcRenderer.invoke(IPC_CHANNELS.MUSIC_DIRECTOR_COMMIT, ...args),
  listTemplates: (...args) => ipcRenderer.invoke(IPC_CHANNELS.MUSIC_TEMPLATE_LIST, ...args),
  saveTemplate: (...args) => ipcRenderer.invoke(IPC_CHANNELS.MUSIC_TEMPLATE_SAVE, ...args),
  applyTemplate: (...args) => ipcRenderer.invoke(IPC_CHANNELS.MUSIC_TEMPLATE_APPLY, ...args),
  deleteTemplate: (...args) => ipcRenderer.invoke(IPC_CHANNELS.MUSIC_TEMPLATE_DELETE, ...args),
  connect3DSandbox: () => ipcRenderer.invoke(IPC_CHANNELS.MUSIC_THREE_SANDBOX_CONNECT),
};
