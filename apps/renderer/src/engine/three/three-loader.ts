import type { MusicVisualScene } from '@prismreel/shared';

let module: typeof import('three') | null = null;
let stageRenderer: typeof import('./three-scene-renderer').ThreeSceneRenderer | null = null;
let programRenderer: typeof import('./three-program-renderer').ThreeProgramRenderer | null = null;
let pending: Promise<typeof import('three')> | null = null;

/**
 * 首次确认 3D 创作、重开或导出 3D 项目时再加载，普通舞台不会请求此分块。
 */
export const loadThreeModule = (): Promise<typeof import('three')> => {
  if (module) return Promise.resolve(module);
  return (pending ??= Promise.all([
    import(/* webpackChunkName: 'prismreel-three' */ 'three'),
    import(/* webpackChunkName: 'prismreel-three-stage' */ './three-scene-renderer'),
    import(/* webpackChunkName: 'prismreel-three-program' */ './three-program-renderer'),
  ])
    .then(([loaded, stage, program]) => {
      module = loaded;
      stageRenderer = stage.ThreeSceneRenderer;
      programRenderer = program.ThreeProgramRenderer;
      return loaded;
    })
    .finally(() => {
      pending = null;
    }));
};

/**
 * 给同步绘制入口提供已预热的模块，渲染循环内不等待模块或资源。
 */
export const getLoadedThreeModule = (): typeof import('three') | null => module;

/**
 * 返回与 Three.js 一并预热的旧版声明式舞台后端，普通舞台无需加载其实现。
 */
export const getLoadedThreeRenderer = (): typeof import('./three-scene-renderer').ThreeSceneRenderer | null =>
  stageRenderer;

/**
 * 返回与 Three.js 一并预热的开放程序化 3D 宿主后端，普通舞台无需加载其实现。
 */
export const getLoadedThreeProgramRenderer = ():
  | typeof import('./three-program-renderer').ThreeProgramRenderer
  | null => programRenderer;

/**
 * 判断基准画面或当前启用的分镜是否需要预热 3D 模块。
 */
export const sceneUsesThree = (scene: MusicVisualScene): boolean =>
  scene.shaderId === 'custom-3d' || Boolean(scene.storyboard?.enabled && scene.storyboard.mode === 'song-custom-3d');
