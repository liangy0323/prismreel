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
  return JSON.stringify({ visualIntent, scene, audio, lyrics, coverAvailable, imageAssets }, (key, value: unknown) => {
    if (/^(?:dataUrl|url|.*path|apiKey|authorization)$/i.test(key)) return undefined;
    if (typeof value === 'string' && /^(?:file:|blob:|data:|[A-Za-z]:[\\/]|\\\\|\/[^/*])/i.test(value))
      return undefined;
    return value;
  });
};
