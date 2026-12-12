import { afterEach, expect, it, rs } from '@rstest/core';
import { createSSRApp, ref } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { createDefaultStageParams } from '../../src/data/music-inspirations';
import { useMusicCover } from '../../src/views/music-visual/composables/use-music-cover';

const setup = async (api: object, audioId: Promise<string>) => {
  rs.stubGlobal('window', { electronAPI: { musicVisual: api } });
  const stage = ref(createDefaultStageParams({ title: '原曲', aspectRatio: '16:9' }));
  let cover!: ReturnType<typeof useMusicCover>;
  await renderToString(
    createSSRApp({
      setup() {
        cover = useMusicCover(
          'project',
          () => audioId,
          stage,
          () => false,
          async () => null
        );
        return () => null;
      },
    })
  );
  return { stage, cover };
};

afterEach(() => {
  rs.unstubAllGlobals();
});

it('智能封面在音轨入库后使用新歌名和素材编号，提前关闭时不再发起查询', async () => {
  const lookup = rs.fn(async () => ({ candidates: [], message: '暂无匹配' }));
  let ready!: (id: string) => void;
  const audio = new Promise<string>((resolve) => {
    ready = resolve;
  });
  const { stage, cover } = await setup({ resolveCover: lookup }, audio);
  const first = cover.handleEnableSmartCover();
  cover.handleDisableCover();
  expect(cover.isResolvingCover.value).toBe(false);
  const retry = cover.handleEnableSmartCover();
  expect(lookup).not.toHaveBeenCalled();
  stage.value = { ...stage.value, trackTitle: '新歌' };
  ready('audio-2');
  await Promise.all([first, retry]);
  expect(lookup).toHaveBeenCalledTimes(1);
  expect(lookup).toHaveBeenCalledWith(expect.objectContaining({ audioId: 'audio-2', trackTitle: '新歌' }));
  expect(cover.isResolvingCover.value).toBe(false);
});

it('换歌时清空旧候选，迟到的检索结果不能覆盖当前状态', async () => {
  const searchCover = rs.fn(async () => ({ candidates: [{ title: '旧歌' }], message: '已匹配旧歌' }));
  const { cover } = await setup({ searchCover }, Promise.resolve('audio-1'));
  await cover.handleSearchCover('旧歌');
  expect(cover.coverCandidates.value).toHaveLength(1);
  const pending = cover.handleSearchCover('旧歌');
  cover.cancelCoverLookup();
  await pending;
  expect(cover.coverCandidates.value).toHaveLength(0);
  expect(cover.coverStatusMessage.value).toBe('');
  expect(cover.isResolvingCover.value).toBe(false);
});
