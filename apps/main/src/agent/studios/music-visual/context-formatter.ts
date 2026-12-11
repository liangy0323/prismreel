/**
 * 仅将制作台主动提供的参数和本地主体数据带入下一轮。
 */
export const formatMusicContext = (context: Readonly<Record<string, unknown>>): string => {
  const { scene, audio, lyrics, coverAvailable } = context;
  return JSON.stringify({ scene, audio, lyrics, coverAvailable });
};
