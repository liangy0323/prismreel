/**
 * 仅将制作台主动提供的参数和本地主体数据带入下一轮。
 */
export const formatMusicContext = (context: Readonly<Record<string, unknown>>): string => {
  const { visualIntent, scene, audio, lyrics, coverAvailable } = context;
  const imageAssets = Array.isArray(context.imageAssets)
    ? context.imageAssets
        .filter((item) => item && typeof item.assetId === 'string')
        .map(({ assetId, fileName, width, height }) => ({
          assetId,
          fileName: typeof fileName === 'string' ? fileName.split(/[\\/]/).pop() : undefined,
          width,
          height,
        }))
    : undefined;
  const selectedImageIds = imageAssets
    ?.filter(({ assetId }) => Array.isArray(context.selectedImageIds) && context.selectedImageIds.includes(assetId))
    .map(({ assetId }) => assetId);
  const referencePalettes = Array.isArray(context.referencePalettes)
    ? context.referencePalettes.flatMap((item) => {
        if (!item || !selectedImageIds?.includes(item.assetId)) return [];
        const palette = Object.fromEntries(
          ['bg', 'c1', 'c2', 'c3', 'accent'].flatMap((key) => {
            const color: unknown = item.palette?.[key];
            return typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? [[key, color]] : [];
          })
        );
        return Object.keys(palette).length ? [{ assetId: item.assetId, palette }] : [];
      })
    : undefined;
  return JSON.stringify(
    {
      visualIntent,
      scene,
      audio,
      lyrics,
      coverAvailable,
      imageAssets,
      selectedImageIds,
      referencePalettes,
      backgroundRequest: context.backgroundRequest,
      editPlan: context.editPlan,
    },
    (key, value: unknown) => {
      if (/^(?:dataUrl|url|.*path|apiKey|authorization)$/i.test(key)) return undefined;
      if (typeof value === 'string' && /^(?:file:|blob:|data:|[A-Za-z]:[\\/]|\\\\|\/[^/*])/i.test(value))
        return undefined;
      return value;
    }
  );
};
