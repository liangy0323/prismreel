import type { Ref } from 'vue';
import type { MusicAssetAttribution, MusicProjectImageAssetSummary } from '@prismreel/shared';
import type { MusicStageParams, MusicAssetsController } from '@/types';
import { getElectronApi } from '@/utils';
import { toast } from '@/composables';

/**
 * 缓存工程范围内的已解码位图。只保留最近使用的 12 项，移除时释放 Blob URL。
 */
export const useMusicAssets = (projectId: string, stage: Ref<MusicStageParams>): MusicAssetsController => {
  const cache = new Map<string, HTMLImageElement>();
  const pending = new Map<string, Promise<HTMLImageElement>>();
  let disposed = false;
  const summaries = shallowRef<MusicProjectImageAssetSummary[]>([]);
  onMounted(async () => {
    try {
      const stored = await getElectronApi()?.musicVisual.listImageAssets(projectId);
      if (stored && !disposed)
        summaries.value = [...new Map([...stored, ...summaries.value].map((item) => [item.assetId, item])).values()];
    } catch {
      if (!disposed) toast.warning('无法读取工程素材清单。');
    }
  });

  const decode = async (id: string, blob: Blob): Promise<HTMLImageElement> => {
    const image = new Image();
    image.src = URL.createObjectURL(blob);
    try {
      await image.decode();
      if (disposed) throw new Error('工程已关闭。');
      if (cache.size >= 12) {
        const key = Array.from(cache.keys()).find(
          (key) => key !== stage.value.cover.assetId && key !== stage.value.backgroundImage?.assetId
        );
        if (key) {
          URL.revokeObjectURL(cache.get(key)!.src);
          cache.delete(key);
        }
      }
      cache.set(id, image);
      return image;
    } catch (err) {
      URL.revokeObjectURL(image.src);
      throw err;
    }
  };

  const resolve = async (id: string): Promise<HTMLImageElement> => {
    const hit = cache.get(id);
    if (hit) {
      cache.delete(id);
      cache.set(id, hit);
      return hit;
    }
    const loading = pending.get(id);
    if (loading) return loading;
    const api = getElectronApi()?.musicVisual;
    if (!api) throw new Error('当前工程素材不可用。');
    const promise = api
      .readImageAsset({ projectId, assetId: id })
      .then(({ data, mimeType }) => decode(id, new Blob([Uint8Array.from(data)], { type: mimeType })));
    pending.set(id, promise);
    try {
      return await promise;
    } finally {
      pending.delete(id);
    }
  };

  const importFile = async (file: File, attribution?: MusicAssetAttribution) => {
    if (file.size > 50 * 1024 * 1024) throw new Error('图片超过 50 MiB。');
    const api = getElectronApi()?.musicVisual;
    let summary: MusicProjectImageAssetSummary;
    let image: HTMLImageElement;
    if (api) {
      summary = await api.importImageAsset({
        projectId,
        fileName: file.name,
        bytes: new Uint8Array(await file.arrayBuffer()),
        attribution,
      });
      image = await resolve(summary.assetId);
    } else {
      const assetId = crypto.randomUUID();
      image = await decode(assetId, file);
      summary = {
        assetId,
        fileName: file.name,
        width: image.naturalWidth,
        height: image.naturalHeight,
        byteLength: file.size,
        mimeType: 'image/png',
        attribution,
      };
    }
    summaries.value = [...summaries.value.filter((item) => item.assetId !== summary.assetId), summary];
    return { summary, image };
  };

  watch(
    () =>
      [
        stage.value.cover.assetId,
        stage.value.cover.dataUrl,
        stage.value.backgroundImage?.assetId,
        stage.value.backgroundImage?.url,
      ] as const,
    async ([coverId, , bgId], _, onCleanup) => {
      let stale = false;
      onCleanup(() => {
        stale = true;
      });
      try {
        const [cover, bg] = await Promise.all([
          coverId ? resolve(coverId) : undefined,
          bgId ? resolve(bgId) : undefined,
        ]);
        if (stale || disposed) return;
        const current = stage.value;
        if ((!cover || current.cover.dataUrl === cover.src) && (!bg || current.backgroundImage?.url === bg.src)) return;
        stage.value = {
          ...current,
          cover: cover ? { ...current.cover, dataUrl: cover.src } : current.cover,
          backgroundImage:
            bg && current.backgroundImage ? { ...current.backgroundImage, url: bg.src } : current.backgroundImage,
        };
      } catch {
        if (!stale && !disposed) toast.warning('无法恢复工程中的图片素材。');
      }
    },
    { immediate: true }
  );

  // 先让制作台在 beforeUnmount 中保存草稿，再回收运行时 URL。
  onUnmounted(() => {
    disposed = true;
    for (const img of cache.values()) URL.revokeObjectURL(img.src);
    cache.clear();
  });
  const importReference = async (source: File | string) => {
    if (typeof source !== 'string') return importFile(source);
    const api = getElectronApi()?.musicVisual;
    if (!api) throw new Error('当前工程素材不可用。');
    const summary = await api.importImageAsset({
      projectId,
      sourcePath: source,
      fileName: source.split(/[\\/]/).pop() ?? 'reference.png',
    });
    const image = await resolve(summary.assetId);
    summaries.value = [...summaries.value.filter((item) => item.assetId !== summary.assetId), summary];
    return { summary, image };
  };
  return { importReference, importFile, resolve, summaries };
};
