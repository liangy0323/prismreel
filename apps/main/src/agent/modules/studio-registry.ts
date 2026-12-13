import type { ToolStudio } from '@/types';

import { isNonBlankString } from './director-values';

/**
 * 工作进程内的原生工具工坊目录。各工坊按 studioId 注册自己的工具与场景说明。
 */
export class StudioDirectorRegistry {
  private readonly studios = new Map<string, ToolStudio>();

  /**
   * 注册唯一工坊，确保工坊编号与工具名无重复。
   */
  public registerStudio(studio: ToolStudio): void {
    const { studioId, displayName, tools } = studio;
    if (!isNonBlankString(studioId) || studioId !== studioId.trim() || !isNonBlankString(displayName)) {
      throw new Error('工坊编号和显示名称不能为空，工坊编号须去除首尾空白。');
    }
    if (this.studios.has(studioId)) throw new Error('工坊导演编号重复。');

    const names = new Set<string>();
    for (const tool of tools) {
      if (!isNonBlankString(tool.name) || names.has(tool.name)) {
        throw new Error('工坊工具名称无效或重复。');
      }
      names.add(tool.name);
    }
    this.studios.set(studioId, studio);
  }

  /**
   * 移除后续可用的工坊定义，返回是否存在注册项。
   */
  public unregisterStudio(studioId: string): boolean {
    return this.studios.delete(studioId);
  }

  /**
   * 查找本次请求使用的工坊工具目录。
   */
  public getStudio(studioId: string): ToolStudio | undefined {
    return this.studios.get(studioId);
  }

  /**
   * 返回当前注册工坊编号，供心跳响应公布。
   */
  public listStudioIds(): string[] {
    return [...this.studios.keys()];
  }
}

/**
 * 工作进程默认使用的工坊目录。
 */
export const studioRegistry = new StudioDirectorRegistry();
