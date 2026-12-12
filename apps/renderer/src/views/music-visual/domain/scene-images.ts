import type { MusicVisualScene } from '@prismreel/shared';
import type { ShaderTransitionSpec, ForegroundOverlayContext } from '@/types';
export type ResolveImage = (id: string) => Promise<HTMLImageElement>;
type Transition = ShaderTransitionSpec | null | undefined;
const imageId = (scene?: MusicVisualScene) =>
  scene?.shaderId === 'image-backdrop' ? scene.backgroundImage?.assetId : '';

/** 每个合成器仅持有转场两端的引用，位图解码、去重及释放交给工程资产仓库。 */
export function createSceneImages(resolve: ResolveImage) {
  let current = '',
    previous = '';
  let target: HTMLImageElement | null = null,
    source: HTMLImageElement | null = null;
  let revision = 0;
  const matches = (scene: MusicVisualScene, transition: Transition) =>
    current === imageId(scene) && previous === imageId(transition?.fromScene);
  const prepare = async (scene: MusicVisualScene, transition: Transition) => {
    const request = ++revision;
    if (matches(scene, transition)) return;
    const activeId = imageId(scene),
      fromId = imageId(transition?.fromScene);
    if (activeId === undefined || fromId === undefined) throw new Error('分镜图片缺少素材编号。');
    const [active, from] = await Promise.all([activeId ? resolve(activeId) : null, fromId ? resolve(fromId) : null]);
    if (request !== revision) return;
    current = activeId;
    previous = fromId;
    target = active;
    source = from;
  };
  const bind = (overlay: ForegroundOverlayContext, transition: Transition) => {
    overlay.backgroundImage = target;
    if (transition) transition.fromBackgroundImage = source;
  };
  return { prepare, matches, bind };
}
