import assert from 'node:assert/strict';
import { it } from 'node:test';
import { createRequire } from 'node:module';
const { lookupLyrics } = createRequire(import.meta.url)('../../dist/studios/music-visual/lyrics.js');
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
