import assert from 'node:assert/strict';
import { it } from 'node:test';
import { createRequire } from 'node:module';
const { lookupLyrics, readTrackTags } = createRequire(import.meta.url)('../../dist/studios/music-visual/lyrics.js');
it('精确查询失败后回退到搜索，拒绝同名异曲、错版和文件路径', async () => {
  const calls = [];
  const candidate = { trackName: '雨', artistName: '甲', duration: 123, syncedLyrics: '[00:01]雨' };
  const request = async (url, opts) => {
    const target = new URL(url);
    assert.equal(target.origin, 'https://lrclib.net');
    assert.equal(opts.redirect, 'error');
    calls.push(target.pathname);
    if (target.pathname === '/api/get') return new Response(null, { status: 404 });
    return Response.json([
      { ...candidate, artistName: '乙', syncedLyrics: '[00:01]错' },
      { ...candidate, duration: 140, syncedLyrics: '[00:01]错' },
      candidate,
    ]);
  };
  assert.equal(await lookupLyrics('雨', '甲', 124, '专辑', request), candidate.syncedLyrics);
  assert.deepEqual(calls, ['/api/get', '/api/search']);
  assert.equal(await lookupLyrics('C:/music/song.mp3', '甲', 124, '专辑', request), '');
  assert.equal(calls.length, 2);
  assert.equal(await lookupLyrics('雨', '丙', 124, undefined, request), '');
  assert.equal(await lookupLyrics('雨', '甲', 100, undefined, request), '');
});

it('清理文件名常见音质后缀，并在海外曲库英文歌手名或轻微时长差时成功回退匹配', async () => {
  const tags = await readTrackTags('nonexistent.mp3', '周杰伦 - 暗号_L.mp3');
  assert.equal(tags.artist, '周杰伦');
  assert.equal(tags.trackTitle, '暗号');

  const compact = await readTrackTags('nonexistent.flac', '01. 周杰伦-暗号 [无损].flac');
  assert.equal(compact.artist, '周杰伦');
  assert.equal(compact.trackTitle, '暗号');

  const queries = [];
  const request = async (url) => {
    const target = new URL(url);
    queries.push(target.search);
    if (target.searchParams.get('q') === '暗号') {
      return Response.json([
        { trackName: '暗号', artistName: 'Jay Chou', duration: 270, syncedLyrics: '[00:12.00]可是你却说' },
      ]);
    }
    return Response.json([]);
  };
  assert.equal(await lookupLyrics('暗号_L', '周杰伦', 271, undefined, request), '[00:12.00]可是你却说');
  assert.ok(queries.some((item) => item.includes('q=')));
});
