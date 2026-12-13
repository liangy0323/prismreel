import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';

const require = createRequire(import.meta.url);
const { createMp4VideoWriter } = require('../../dist/core/mp4-video-writer.js');
const { buildFfmpegCompressedMuxArgs } = require('../../dist/core/ffmpeg-args.js');

const SAMPLE_AVCC = Buffer.from([
  0x01, 0x64, 0x00, 0x2a, 0xff, 0xe1, 0x00, 0x04, 0x67, 0x64, 0x00, 0x2a, 0x01, 0x00, 0x04, 0x68, 0xee, 0x3c, 0x80,
]);

describe('增量纯视频 MP4 容器写入器与无损混流参数', () => {
  it('按单调时间戳增量写入样本并生成包含 ftyp / mdat(64位) / moov / avcC / colr 的标准结构', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'prismreel-mp4-writer-'));
    try {
      const target = join(dir, 'video-only.mp4');
      const writer = await createMp4VideoWriter(target, {
        width: 1920,
        height: 1080,
        fps: 60,
        avcConfig: SAMPLE_AVCC,
      });

      const fakeIdr = Buffer.from([0x00, 0x00, 0x00, 0x04, 0x65, 0x88, 0x84, 0x01]);
      const fakeP = Buffer.from([0x00, 0x00, 0x00, 0x04, 0x41, 0x9a, 0x22, 0x02]);
      await writer.appendSample(fakeIdr, 0, 16_667, true);
      await writer.appendSample(fakeP, 16_667, 16_667, false);
      await writer.appendSample(fakeP, 33_333, 16_667, false);
      await writer.finalize();

      assert.equal(existsSync(target), true);
      const bytes = readFileSync(target);
      assert.equal(bytes.subarray(4, 8).toString('ascii'), 'ftyp');
      assert.equal(bytes.readUInt32BE(0), 32);
      assert.equal(bytes.readUInt32BE(32), 1);
      assert.equal(bytes.subarray(36, 40).toString('ascii'), 'mdat');
      assert.equal(bytes.readBigUInt64BE(40), BigInt(16 + fakeIdr.length + fakeP.length * 2));
      assert.ok(bytes.includes(Buffer.from('moov', 'ascii')), '应包含 moov 盒子');
      assert.ok(bytes.includes(Buffer.from('avcC', 'ascii')), '应包含 avcC 配置盒子');
      assert.ok(bytes.includes(Buffer.from('nclx', 'ascii')), '应声明 BT.709 colr 色彩盒子');
      assert.ok(bytes.includes(Buffer.from('co64', 'ascii')), '应使用 64 位偏移表 co64');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('拒绝非法 avcC 描述与非单调递增时间戳（拦截帧重排）', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'prismreel-mp4-reject-'));
    try {
      const target = join(dir, 'invalid.mp4');
      await assert.rejects(
        () =>
          createMp4VideoWriter(target, {
            width: 1280,
            height: 720,
            fps: 30,
            avcConfig: Buffer.from([0x00, 0x01, 0x02]),
          }),
        /avcC/
      );

      const writer = await createMp4VideoWriter(target, {
        width: 1280,
        height: 720,
        fps: 30,
        avcConfig: SAMPLE_AVCC,
      });
      const sample = Buffer.from([0x00, 0x00, 0x00, 0x02, 0x65, 0x01]);
      await writer.appendSample(sample, 33_333, 33_333, true);
      await assert.rejects(() => writer.appendSample(sample, 16_667, 33_333, false), /非单调|重排/);
      await writer.abort();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('无损混流参数使用 -c:v copy 与 +faststart 且不附加导致丢音轨的 -shortest', () => {
    const withAudio = buildFfmpegCompressedMuxArgs({
      videoInputPath: 'C:\\tmp\\v.mp4',
      outputPath: 'C:\\tmp\\out.mp4',
      audioMode: 'rendered-wav',
      audioInputPath: 'C:\\tmp\\a.wav',
    });
    assert.ok(withAudio.includes('-c:v') && withAudio[withAudio.indexOf('-c:v') + 1] === 'copy');
    assert.ok(withAudio.includes('-c:a') && withAudio[withAudio.indexOf('-c:a') + 1] === 'aac');
    assert.ok(withAudio.includes('+faststart'));
    assert.equal(withAudio.includes('-shortest'), false, '压缩视频混流禁止沿用会导致静默丢音轨的 -shortest');

    const silent = buildFfmpegCompressedMuxArgs({
      videoInputPath: 'C:\\tmp\\v.mp4',
      outputPath: 'C:\\tmp\\out.mp4',
      audioMode: 'none',
    });
    assert.ok(silent.includes('-an'));
  });
});
