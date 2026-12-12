import { registerStudioSchema } from '@/core/database-service';
import { registerStudioIpc } from '@/ipc';
import { migrateMusicVisualSchema } from './schema';
import { registerMusicVisualHandlers } from './ipc';

/**
 * 在数据库与 IPC 初始化前一次性挂载音乐工坊。
 */
export const registerMusicVisualStudio = (): void => {
  registerStudioSchema('music-visual', migrateMusicVisualSchema);
  registerStudioIpc('music-visual', registerMusicVisualHandlers);
};
