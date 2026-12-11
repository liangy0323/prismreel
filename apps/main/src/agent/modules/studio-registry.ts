import { DIRECTOR_ACTIONS_FENCE } from '@prismreel/shared';

import type { StudioDirectorDefinition } from '@/types';

import { isNonBlankString } from './director-values';

/**
 * 工作进程内的工坊目录。单测可创建独立实例隔离工坊和专职任务。
 */
export class StudioDirectorRegistry {
  private readonly studios = new Map<string, StudioDirectorDefinition>();

  /**
   * 注册唯一工坊，确保产物围栏与动作围栏没有重名。
   */
  public registerStudio(definition: StudioDirectorDefinition): void {
    const { studioId, displayName, artifactFences = [], tools = {} } = definition;
    if (!isNonBlankString(studioId) || studioId !== studioId.trim() || !isNonBlankString(displayName)) {
      throw new Error('工坊编号和显示名称不能为空，工坊编号须去除首尾空白。');
    }
    if (this.studios.has(studioId)) throw new Error('工坊导演编号重复。');

    const names = new Set<string>([DIRECTOR_ACTIONS_FENCE]);
    for (const rule of artifactFences) {
      const name = rule.name.toLowerCase();
      if (!/^[a-z\d][a-z\d_-]*$/.test(name) || names.has(name)) throw new Error('工坊产物围栏命名无效或重复。');
      names.add(name);
    }
    for (const tool of Object.values(tools)) {
      const fence = tool.artifactFence?.toLowerCase();
      if (fence && (fence === DIRECTOR_ACTIONS_FENCE || !names.has(fence))) {
        throw new Error('工坊工具引用了尚未注册的产物围栏。');
      }
    }
    this.studios.set(studioId, definition);
  }

  /**
   * 移除后续可用的工坊定义，返回是否存在注册项。
   */
  public unregisterStudio(studioId: string): boolean {
    return this.studios.delete(studioId);
  }

  /**
   * 查找本次请求使用的工坊。
   */
  public getStudio(studioId: string): StudioDirectorDefinition | undefined {
    return this.studios.get(studioId);
  }

  /**
   * 返回当前注册编号，供心跳响应公布。
   */
  public listStudioIds(): string[] {
    return [...this.studios.keys()];
  }
}

/**
 * 工作进程默认使用的空目录，由工坊在工作进程初始化时登记。
 */
export const studioRegistry = new StudioDirectorRegistry();
