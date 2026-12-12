import type { ComposerAttachment } from '@/types';
export { parseLrcText as parseLrc, findLyricIndex } from '@/engine/lyrics/lrc-parser';
/**
 * 优先关联同名 LRC。单独显式选中的一份歌词也可关联当前音轨。
 */
export const findCompanionLrc = (attachments: readonly ComposerAttachment[], audioName: string): File | undefined => {
  const files = attachments.flatMap(({ file }) => (file && /\.lrc$/i.test(file.name) ? [file] : []));
  const stem = audioName
    .replace(/\.[^/.]+$/, '')
    .normalize()
    .toLowerCase();
  return (
    files.find((file) => file.name.slice(0, -4).normalize().toLowerCase() === stem) ??
    (files.length === 1 ? files[0] : undefined)
  );
};
