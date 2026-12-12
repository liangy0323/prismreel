import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';

const require = createRequire(import.meta.url);
const { resolveMusicCover, searchMusicCover } = require('../../dist/studios/music-visual/cover-service.js');
const { normalizeAllowedCcLicense } = require('../../dist/studios/music-visual/cover-request.js');
const { extractEmbeddedCoverFromBuffer } = require('../../dist/studios/music-visual/cover-embedded.js');
const { detectImageMime } = require('../../dist/studios/music-visual/cover-format.js');

/**
 * 构造最小合法 PNG 魔数字节流（含完整 8 字节 PNG 头）
 */
const SAMPLE_PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00,
  0x01, 0x00, 0x00, 0x00, 0x01,
]);

/**
 * 构造最小合法 JPEG 魔数字节流
 */
const SAMPLE_JPEG_BYTES = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0xff, 0xd9,
]);

/**
 * 编码 28 位 ID3v2 synchsafe 整数
 */
const encodeSynchsafe = (value) =>
  Buffer.from([(value >> 21) & 0x7f, (value >> 14) & 0x7f, (value >> 7) & 0x7f, value & 0x7f]);

/**
 * 构造单个 MP4/M4A box（4 字节大端长度 + 4 字节类型 + 载荷）
 */
const makeMp4Box = (type, payload) => {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(8 + payload.length, 0);
  header.write(type, 4, 4, 'ascii');
  return Buffer.concat([header, payload]);
};

describe('主进程 4 级零 Key 智能封面解析服务（music-cover-service）', () => {
  it('能按文件魔数精准识别 JPEG / PNG / WebP 并拦截非位图伪装载荷', () => {
    assert.equal(detectImageMime(SAMPLE_PNG_BYTES), 'image/png');
    assert.equal(detectImageMime(SAMPLE_JPEG_BYTES), 'image/jpeg');
    assert.equal(detectImageMime(Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'latin1')), 'image/webp');
    assert.equal(detectImageMime(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
    assert.equal(detectImageMime(Buffer.from('<html>not image</html>')), null);
  });

  it('能原生二进制解析 MP3 ID3v2.3 APIC 内嵌专辑封面', () => {
    const apicPayload = Buffer.concat([
      Buffer.from([0x03]), // UTF-8
      Buffer.from('image/png\0', 'latin1'),
      Buffer.from([0x03]), // Front Cover
      Buffer.from('Cover\0', 'utf8'),
      SAMPLE_PNG_BYTES,
    ]);
    const frameHeader = Buffer.alloc(10);
    frameHeader.write('APIC', 0, 4, 'ascii');
    frameHeader.writeUInt32BE(apicPayload.length, 4);

    const id3Header = Buffer.concat([
      Buffer.from('ID3', 'ascii'),
      Buffer.from([3, 0, 0]),
      encodeSynchsafe(frameHeader.length + apicPayload.length),
    ]);
    const mp3Mock = Buffer.concat([id3Header, frameHeader, apicPayload]);

    const extracted = extractEmbeddedCoverFromBuffer(mp3Mock, '.mp3');
    assert.ok(extracted);
    assert.equal(extracted.mime, 'image/png');
    assert.deepEqual(Buffer.from(extracted.bytes), SAMPLE_PNG_BYTES);
  });

  it('能原生二进制解析 FLAC METADATA_BLOCK_PICTURE（块类型 6）内嵌封面', () => {
    const mimeBuf = Buffer.from('image/jpeg', 'ascii');
    const descBuf = Buffer.from('Front', 'utf8');
    const picBlock = Buffer.alloc(4 + 4 + mimeBuf.length + 4 + descBuf.length + 16 + 4 + SAMPLE_JPEG_BYTES.length);
    let pos = 0;
    picBlock.writeUInt32BE(3, pos);
    pos += 4;
    picBlock.writeUInt32BE(mimeBuf.length, pos);
    pos += 4;
    mimeBuf.copy(picBlock, pos);
    pos += mimeBuf.length;
    picBlock.writeUInt32BE(descBuf.length, pos);
    pos += 4;
    descBuf.copy(picBlock, pos);
    pos += descBuf.length;
    pos += 16; // width/height/depth/colors
    picBlock.writeUInt32BE(SAMPLE_JPEG_BYTES.length, pos);
    pos += 4;
    SAMPLE_JPEG_BYTES.copy(picBlock, pos);

    const blockHeader = Buffer.from([
      0x80 | 6, // isLast + PICTURE
      (picBlock.length >> 16) & 0xff,
      (picBlock.length >> 8) & 0xff,
      picBlock.length & 0xff,
    ]);
    const flacMock = Buffer.concat([Buffer.from('fLaC', 'ascii'), blockHeader, picBlock]);

    const extracted = extractEmbeddedCoverFromBuffer(flacMock, '.flac');
    assert.ok(extracted);
    assert.equal(extracted.mime, 'image/jpeg');
    assert.deepEqual(Buffer.from(extracted.bytes), SAMPLE_JPEG_BYTES);
  });

  it('能原生递归解析 M4A/MP4 moov -> udta -> meta -> ilst -> covr 内嵌封面', () => {
    const dataBox = makeMp4Box('data', Buffer.concat([Buffer.alloc(8), SAMPLE_PNG_BYTES]));
    const covrBox = makeMp4Box('covr', dataBox);
    const ilstBox = makeMp4Box('ilst', covrBox);
    const metaBox = makeMp4Box('meta', Buffer.concat([Buffer.alloc(4), ilstBox]));
    const udtaBox = makeMp4Box('udta', metaBox);
    const moovBox = makeMp4Box('moov', udtaBox);
    const ftypBox = makeMp4Box('ftyp', Buffer.from('M4A \x00\x00\x00\x00', 'latin1'));
    const m4aMock = Buffer.concat([ftypBox, moovBox]);

    const extracted = extractEmbeddedCoverFromBuffer(m4aMock, '.m4a');
    assert.ok(extracted);
    assert.equal(extracted.mime, 'image/png');
    assert.deepEqual(Buffer.from(extracted.bytes), SAMPLE_PNG_BYTES);
  });

  it('第 1 级离线瀑布流能优先读取音频同目录同名封面图并生成合法 Data URL', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'prismreel-cover-unit-'));
    try {
      const wavPath = join(dir, 'midnight-demo.wav');
      const pngPath = join(dir, 'midnight-demo.png');
      await writeFile(wavPath, Buffer.alloc(64));
      await writeFile(pngPath, SAMPLE_PNG_BYTES);

      const resolved = await resolveMusicCover({
        localPath: wavPath,
        trackTitle: '午夜海浪',
        artist: 'PrismReel',
        allowOnline: false,
      });

      assert.equal(resolved.source, 'sibling');
      assert.ok(resolved.primary);
      assert.equal(resolved.candidates.length, 1);
      assert.ok(resolved.primary.dataUrl.startsWith('data:image/png;base64,'));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('P2 许可筛选与图源区分：过滤 BY-NC、ND、Fair use 与缺失许可条目，并保留真实图源、作者、许可与原始页面', async () => {
    assert.equal(normalizeAllowedCcLicense('cc0', '1.0'), 'CC0 1.0');
    assert.equal(normalizeAllowedCcLicense('Public domain'), 'PDM');
    assert.equal(normalizeAllowedCcLicense('CC BY-SA 4.0'), 'CC BY-SA 4.0');
    assert.equal(normalizeAllowedCcLicense('Creative Commons Attribution 4.0 International'), 'CC BY 4.0');
    assert.equal(normalizeAllowedCcLicense('Creative Commons Attribution-ShareAlike 3.0 Unported'), 'CC BY-SA 3.0');
    assert.equal(normalizeAllowedCcLicense('by', '4.0'), 'CC BY 4.0');
    assert.equal(normalizeAllowedCcLicense('by-nc'), null);
    assert.equal(normalizeAllowedCcLicense('CC BY-NC-SA 4.0'), null);
    assert.equal(normalizeAllowedCcLicense('by-nd'), null);
    assert.equal(normalizeAllowedCcLicense('Fair use'), null);
    assert.equal(normalizeAllowedCcLicense('Reuse by permission only'), null);
    assert.equal(normalizeAllowedCcLicense('CC BY 4.0 NonCommercial'), null);
    assert.equal(normalizeAllowedCcLicense('CC0 only with separate permission'), null);
    assert.equal(normalizeAllowedCcLicense('Public domain status disputed'), null);
    assert.equal(normalizeAllowedCcLicense('by', 'NC 4.0'), null);
    assert.equal(normalizeAllowedCcLicense(''), null);
    assert.equal(normalizeAllowedCcLicense(undefined), null);

    // 模拟 Openverse（含 BY-NC、缺失许可、CC0）与 Wikimedia Commons（含 CC BY-SA 4.0、Fair use、缺失许可）
    const fakePng = Buffer.concat([SAMPLE_PNG_BYTES, Buffer.alloc(64)]);
    const mockFetcher = async (url) => {
      if (url.startsWith('https://api.openverse.org/')) {
        assert.ok(url.includes('license_type=commercial%2Cmodification'));
        return new Response(
          JSON.stringify({
            results: [
              {
                id: 'ov-nc',
                title: 'Non-Commercial Night',
                thumbnail: 'https://img.example.test/ov-nc.png',
                foreign_landing_url: 'https://openverse.org/image/ov-nc',
                creator: 'Alice NC',
                license: 'by-nc',
                license_version: '4.0',
                width: 1280,
                height: 720,
              },
              {
                id: 'ov-nc-long',
                title: 'NonCommercial Label',
                thumbnail: 'https://img.example.test/ov-nc-long.png',
                license: 'CC BY 4.0 NonCommercial',
                width: 1280,
                height: 720,
              },
              {
                id: 'ov-missing',
                title: 'Missing License',
                thumbnail: 'https://img.example.test/ov-missing.png',
                creator: 'Unknown',
                width: 1280,
                height: 720,
              },
              {
                id: 'ov-cc0',
                title: 'Neon City Rain',
                thumbnail: 'https://img.example.test/ov-cc0.png',
                foreign_landing_url: 'https://openverse.org/image/ov-cc0',
                creator: 'Bob CC0',
                license: 'cc0',
                license_version: '1.0',
                width: 1600,
                height: 900,
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.startsWith('https://commons.wikimedia.org/')) {
        return new Response(
          JSON.stringify({
            query: {
              pages: {
                101: {
                  pageid: 101,
                  title: 'File:Chicago Rain Night.jpg',
                  imageinfo: [
                    {
                      thumburl: 'https://img.example.test/wm-bysa.png',
                      descriptionurl: 'https://commons.wikimedia.org/wiki/File:Chicago_Rain_Night.jpg',
                      mime: 'image/png',
                      width: 1920,
                      height: 1080,
                      extmetadata: {
                        Artist: { value: '<a href="#">Daniel Powell</a>' },
                        LicenseShortName: { value: 'CC BY-SA 4.0' },
                      },
                    },
                  ],
                },
                102: {
                  pageid: 102,
                  title: 'File:FairUsePoster.png',
                  imageinfo: [
                    {
                      thumburl: 'https://img.example.test/wm-fairuse.png',
                      mime: 'image/png',
                      width: 1200,
                      height: 800,
                      extmetadata: {
                        Artist: { value: 'Studio' },
                        LicenseShortName: { value: 'Fair use' },
                      },
                    },
                  ],
                },
                103: {
                  pageid: 103,
                  title: 'File:NoLicense.png',
                  imageinfo: [
                    {
                      thumburl: 'https://img.example.test/wm-none.png',
                      mime: 'image/png',
                      width: 1200,
                      height: 800,
                      extmetadata: { Artist: { value: 'Nobody' } },
                    },
                  ],
                },
                104: {
                  pageid: 104,
                  title: 'File:PermissionOnly.png',
                  imageinfo: [
                    {
                      thumburl: 'https://img.example.test/wm-permission.png',
                      mime: 'image/png',
                      width: 1200,
                      height: 800,
                      extmetadata: { LicenseShortName: { value: 'Reuse by permission only' } },
                    },
                  ],
                },
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(fakePng, { status: 200, headers: { 'Content-Type': 'image/png' } });
    };

    const result = await searchMusicCover({ query: 'midnight city rain', limit: 4 }, { fetcher: mockFetcher });
    assert.equal(result.candidates.length, 2);

    const openverseItem = result.candidates.find((c) => c.id === 'openverse-ov-cc0');
    assert.ok(openverseItem);
    assert.equal(openverseItem.source, 'openverse');
    assert.equal(openverseItem.creator, 'Bob CC0');
    assert.equal(openverseItem.license, 'CC0 1.0');
    assert.equal(openverseItem.sourcePageUrl, 'https://openverse.org/image/ov-cc0');

    const wikimediaItem = result.candidates.find((c) => c.id === 'wikimedia-101');
    assert.ok(wikimediaItem);
    assert.equal(wikimediaItem.source, 'wikimedia');
    assert.equal(wikimediaItem.creator, 'Daniel Powell');
    assert.equal(wikimediaItem.license, 'CC BY-SA 4.0');
    assert.equal(wikimediaItem.sourcePageUrl, 'https://commons.wikimedia.org/wiki/File:Chicago_Rain_Night.jpg');
  });
});

it('显式搜图区分双源连接失败与真实零结果', async () => {
  const input = { query: 'rainy night' };
  await assert.rejects(
    () => searchMusicCover(input, { fetcher: async () => new Response(null, { status: 502 }) }),
    /开源图库连接失败/
  );
  const empty = await searchMusicCover(input, {
    fetcher: async (url) => Response.json(url.includes('openverse') ? { results: [] } : { query: { pages: {} } }),
  });
  assert.deepEqual(empty.candidates, []);
});

it('超过预读上限的 M4A 在媒体尾部仍可找到 moov/covr', async (t) => {
  const root = await mkdtemp(join(process.cwd(), '.media-cover-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const path = join(root, 'late-metadata.m4a');
  const cover = makeMp4Box('covr', makeMp4Box('data', Buffer.concat([Buffer.alloc(8), SAMPLE_JPEG_BYTES])));
  await writeFile(
    path,
    Buffer.concat([
      makeMp4Box('ftyp', Buffer.from('M4A ')),
      makeMp4Box('mdat', Buffer.alloc(9 * 1024 * 1024)),
      makeMp4Box(
        'moov',
        makeMp4Box('udta', makeMp4Box('meta', Buffer.concat([Buffer.alloc(4), makeMp4Box('ilst', cover)])))
      ),
    ])
  );
  const found = await resolveMusicCover({ localPath: path, allowOnline: false });
  assert.equal(found.source, 'embedded');
  assert.equal(found.primary.dataUrl, 'data:image/jpeg;base64,' + SAMPLE_JPEG_BYTES.toString('base64'));
});
