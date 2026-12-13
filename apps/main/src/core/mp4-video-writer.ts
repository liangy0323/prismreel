import { open } from 'node:fs/promises';
import type { FileHandle } from 'node:fs/promises';

import type { IncrementalMp4VideoWriter } from '@/types';

const MP4_TIMESCALE = 90_000;
const MDAT_HEADER_SIZE = 16;

const u32 = (value: number): Buffer => {
  const buf = Buffer.alloc(4);
  buf.writeUInt32BE(value >>> 0, 0);
  return buf;
};

const u16 = (value: number): Buffer => {
  const buf = Buffer.alloc(2);
  buf.writeUInt16BE(value & 0xffff, 0);
  return buf;
};

const u64 = (value: bigint): Buffer => {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(value, 0);
  return buf;
};

const box = (type: string, ...parts: Buffer[]): Buffer => {
  let total = 8;
  for (const part of parts) total += part.byteLength;
  const header = Buffer.alloc(8);
  header.writeUInt32BE(total >>> 0, 0);
  header.write(type, 4, 4, 'ascii');
  return Buffer.concat([header, ...parts], total);
};

const fullBox = (type: string, version: number, flags: number, ...parts: Buffer[]): Buffer => {
  const vf = Buffer.from([version & 0xff, (flags >> 16) & 0xff, (flags >> 8) & 0xff, flags & 0xff]);
  return box(type, vf, ...parts);
};

const UNITY_MATRIX = Buffer.from([
  0x00, 0x01, 0x00, 0x00, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x00, 0x01, 0x00, 0x00, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  0, 0x40, 0x00, 0x00, 0x00,
]);

const buildFtypBox = (): Buffer =>
  box(
    'ftyp',
    Buffer.from('isom', 'ascii'),
    u32(0x00000200),
    Buffer.from('isom', 'ascii'),
    Buffer.from('iso2', 'ascii'),
    Buffer.from('avc1', 'ascii'),
    Buffer.from('mp41', 'ascii')
  );

const FTYP_BOX = buildFtypBox();
const FTYP_SIZE = FTYP_BOX.byteLength;
const MDAT_DATA_OFFSET = BigInt(FTYP_SIZE + MDAT_HEADER_SIZE);

const buildMdatLargesizeHeader = (totalMdatBytes: bigint): Buffer => {
  const header = Buffer.alloc(MDAT_HEADER_SIZE);
  header.writeUInt32BE(1, 0);
  header.write('mdat', 4, 4, 'ascii');
  header.writeBigUInt64BE(totalMdatBytes, 8);
  return header;
};

const buildAvc1Entry = (width: number, height: number, avcConfig: Buffer): Buffer => {
  const fixed = Buffer.alloc(78);
  // data_reference_index = 1
  fixed.writeUInt16BE(1, 6);
  // width & height
  fixed.writeUInt16BE(width, 24);
  fixed.writeUInt16BE(height, 26);
  // 72 dpi fixed 16.16
  fixed.writeUInt32BE(0x00480000, 28);
  fixed.writeUInt32BE(0x00480000, 32);
  // frame_count = 1
  fixed.writeUInt16BE(1, 40);
  // depth = 24, pre_defined = -1
  fixed.writeUInt16BE(0x0018, 74);
  fixed.writeInt16BE(-1, 76);

  const avcC = box('avcC', avcConfig);
  // 声明标准 BT.709 TV Range 色彩参数（colour_primaries=1, transfer=1, matrix=1, full_range=0）
  const colr = box('colr', Buffer.from('nclx', 'ascii'), u16(1), u16(1), u16(1), Buffer.from([0x00]));
  const pasp = box('pasp', u32(1), u32(1));
  return box('avc1', fixed, avcC, colr, pasp);
};

const buildSttsBox = (sampleDurations: readonly number[]): Buffer => {
  const runs: Array<{ count: number; delta: number }> = [];
  for (const delta of sampleDurations) {
    const prev = runs.at(-1);
    if (prev && prev.delta === delta) {
      prev.count += 1;
    } else {
      runs.push({ count: 1, delta });
    }
  }
  const payload = Buffer.alloc(4 + runs.length * 8);
  payload.writeUInt32BE(runs.length, 0);
  for (let i = 0; i < runs.length; i += 1) {
    payload.writeUInt32BE(runs[i]!.count, 4 + i * 8);
    payload.writeUInt32BE(runs[i]!.delta, 8 + i * 8);
  }
  return fullBox('stts', 0, 0, payload);
};

const buildStssBox = (keyFrameNumbers: readonly number[]): Buffer => {
  const payload = Buffer.alloc(4 + keyFrameNumbers.length * 4);
  payload.writeUInt32BE(keyFrameNumbers.length, 0);
  for (let i = 0; i < keyFrameNumbers.length; i += 1) {
    payload.writeUInt32BE(keyFrameNumbers[i]!, 4 + i * 4);
  }
  return fullBox('stss', 0, 0, payload);
};

const buildStscBox = (): Buffer => fullBox('stsc', 0, 0, u32(1), u32(1), u32(1), u32(1));

const buildStszBox = (sampleSizes: readonly number[]): Buffer => {
  const payload = Buffer.alloc(8 + sampleSizes.length * 4);
  payload.writeUInt32BE(0, 0);
  payload.writeUInt32BE(sampleSizes.length, 4);
  for (let i = 0; i < sampleSizes.length; i += 1) {
    payload.writeUInt32BE(sampleSizes[i]!, 8 + i * 4);
  }
  return fullBox('stsz', 0, 0, payload);
};

const buildCo64Box = (chunkOffsets: readonly bigint[]): Buffer => {
  const payload = Buffer.alloc(4 + chunkOffsets.length * 8);
  payload.writeUInt32BE(chunkOffsets.length, 0);
  for (let i = 0; i < chunkOffsets.length; i += 1) {
    payload.writeBigUInt64BE(chunkOffsets[i]!, 4 + i * 8);
  }
  return fullBox('co64', 0, 0, payload);
};

const buildMoovBox = (
  width: number,
  height: number,
  avcConfig: Buffer,
  sampleSizes: readonly number[],
  chunkOffsets: readonly bigint[],
  sampleDurations: readonly number[],
  keyFrameNumbers: readonly number[]
): Buffer => {
  let totalTicks = 0n;
  for (const d of sampleDurations) totalTicks += BigInt(d);

  // mvhd (version 1 以支持任意时长不溢出 32 位)
  const mvhd = fullBox(
    'mvhd',
    1,
    0,
    u64(0n),
    u64(0n),
    u32(MP4_TIMESCALE),
    u64(totalTicks),
    u32(0x00010000),
    u16(0x0100),
    Buffer.alloc(10),
    UNITY_MATRIX,
    Buffer.alloc(24),
    u32(2)
  );

  // tkhd (version 1, flags = enabled | in_movie)
  const tkhd = fullBox(
    'tkhd',
    1,
    0x000003,
    u64(0n),
    u64(0n),
    u32(1),
    u32(0),
    u64(totalTicks),
    Buffer.alloc(8),
    u16(0),
    u16(0),
    u16(0),
    u16(0),
    UNITY_MATRIX,
    u32(width << 16),
    u32(height << 16)
  );

  const mdhd = fullBox('mdhd', 1, 0, u64(0n), u64(0n), u32(MP4_TIMESCALE), u64(totalTicks), u16(0x55c4), u16(0));

  const hdlr = fullBox(
    'hdlr',
    0,
    0,
    u32(0),
    Buffer.from('vide', 'ascii'),
    Buffer.alloc(12),
    Buffer.from('PrismReelVideo\0', 'ascii')
  );

  const vmhd = fullBox('vmhd', 0, 1, Buffer.alloc(8));
  const dref = fullBox('dref', 0, 0, u32(1), fullBox('url ', 0, 1));
  const dinf = box('dinf', dref);

  const stsd = fullBox('stsd', 0, 0, u32(1), buildAvc1Entry(width, height, avcConfig));
  const stts = buildSttsBox(sampleDurations);
  const stsc = buildStscBox();
  const stsz = buildStszBox(sampleSizes);
  const co64 = buildCo64Box(chunkOffsets);
  const stblChildren =
    keyFrameNumbers.length > 0 && keyFrameNumbers.length < sampleSizes.length
      ? [stsd, stts, buildStssBox(keyFrameNumbers), stsc, stsz, co64]
      : [stsd, stts, stsc, stsz, co64];
  const stbl = box('stbl', ...stblChildren);

  const minf = box('minf', vmhd, dinf, stbl);
  const mdia = box('mdia', mdhd, hdlr, minf);
  const trak = box('trak', tkhd, mdia);
  return box('moov', mvhd, trak);
};

/**
 * 计算严格无累计漂移的 90kHz 逐帧持续时间（确保 3 分钟以上长视频与音频零漂移）。
 */
const computeSampleDurationsTicks = (
  timestampsUs: readonly number[],
  durationsUs: readonly number[],
  fps: number
): number[] => {
  const count = timestampsUs.length;
  if (count === 0) return [];
  const nominalFrameUs = 1_000_000 / Math.max(1, fps);
  const baseTs = timestampsUs[0]!;
  const result: number[] = new Array<number>(count);

  let prevEndTick = 0;
  for (let i = 0; i < count; i += 1) {
    let nextCumUs: number;
    if (i + 1 < count) {
      nextCumUs = timestampsUs[i + 1]! - baseTs;
    } else {
      const explicitDur = durationsUs[i]!;
      const fallbackDur =
        explicitDur > 0 ? explicitDur : i > 0 ? timestampsUs[i]! - timestampsUs[i - 1]! : nominalFrameUs;
      nextCumUs = timestampsUs[i]! - baseTs + fallbackDur;
    }
    const targetEndTick = Math.max(prevEndTick + 1, Math.round((nextCumUs * MP4_TIMESCALE) / 1_000_000));
    result[i] = targetEndTick - prevEndTick;
    prevEndTick = targetEndTick;
  }
  return result;
};

/**
 * 零依赖纯 Node 增量 H.264（AVCC）纯视频 MP4 写入器：
 * - 每帧压缩载荷实时追加落盘，内存仅保留极轻索引，支持 4GB+ 大文件（64 位 mdat + co64）；
 * - 完整保留 `EncodedVideoChunk` 逐帧时间戳与 `avcC` 配置，供 FFmpeg `-c:v copy` 无损混流音频；
 * - 强制要求时间戳单调递增（首版拒绝 B 帧重排，避免把展示时间误作解码时间）。
 */
export const createMp4VideoWriter = async (
  filePath: string,
  config: {
    width: number;
    height: number;
    fps: number;
    avcConfig: Buffer;
  }
): Promise<IncrementalMp4VideoWriter> => {
  if (config.avcConfig.byteLength < 7 || config.avcConfig[0] !== 1) {
    throw new Error('无效的 H.264 avcC 解码配置描述。');
  }
  const handle: FileHandle = await open(filePath, 'w');
  let closed = false;
  let mdatPayloadBytes = 0n;
  const sampleSizes: number[] = [];
  const chunkOffsets: bigint[] = [];
  const timestampsUs: number[] = [];
  const durationsUs: number[] = [];
  const keyFrameNumbers: number[] = [];

  try {
    const mdatHeader = buildMdatLargesizeHeader(BigInt(MDAT_HEADER_SIZE));
    await handle.write(Buffer.concat([FTYP_BOX, mdatHeader]), 0, FTYP_SIZE + MDAT_HEADER_SIZE, 0);
  } catch (error) {
    closed = true;
    await handle.close().catch(() => undefined);
    throw error;
  }

  return {
    async appendSample(chunk, timestampUs, durationUs, isKey) {
      if (closed) throw new Error('临时 MP4 写入器已关闭。');
      if (chunk.byteLength <= 0) throw new Error('压缩视频帧载荷为空。');
      if (!Number.isFinite(timestampUs) || timestampUs < 0) {
        throw new Error('压缩视频帧时间戳无效。');
      }
      const prevTs = timestampsUs.at(-1);
      if (prevTs !== undefined && timestampUs <= prevTs) {
        throw new Error('检测到非单调递增的视频时间戳或帧重排，已停止压缩封装。');
      }
      const offset = MDAT_DATA_OFFSET + mdatPayloadBytes;
      let written = 0;
      while (written < chunk.byteLength) {
        const res = await handle.write(chunk, written, chunk.byteLength - written, Number(offset) + written);
        if (res.bytesWritten <= 0) throw new Error('写入临时 MP4 视频数据失败。');
        written += res.bytesWritten;
      }
      chunkOffsets.push(offset);
      sampleSizes.push(chunk.byteLength);
      timestampsUs.push(timestampUs);
      durationsUs.push(Number.isFinite(durationUs) && durationUs > 0 ? durationUs : 0);
      if (isKey) keyFrameNumbers.push(sampleSizes.length);
      mdatPayloadBytes += BigInt(chunk.byteLength);
    },

    async finalize() {
      if (closed) return;
      if (sampleSizes.length === 0) {
        throw new Error('临时 MP4 不包含任何视频帧。');
      }
      try {
        // 1. 回填 mdat 64 位长度
        const mdatSizeBuf = u64(BigInt(MDAT_HEADER_SIZE) + mdatPayloadBytes);
        await handle.write(mdatSizeBuf, 0, 8, FTYP_SIZE + 8);

        // 2. 在文件末尾写入标准 moov 盒子
        const durationsTicks = computeSampleDurationsTicks(timestampsUs, durationsUs, config.fps);
        const moov = buildMoovBox(
          config.width,
          config.height,
          config.avcConfig,
          sampleSizes,
          chunkOffsets,
          durationsTicks,
          keyFrameNumbers
        );
        const moovOffset = Number(MDAT_DATA_OFFSET + mdatPayloadBytes);
        let written = 0;
        while (written < moov.byteLength) {
          const res = await handle.write(moov, written, moov.byteLength - written, moovOffset + written);
          if (res.bytesWritten <= 0) throw new Error('写入临时 MP4 moov 元数据失败。');
          written += res.bytesWritten;
        }
      } finally {
        closed = true;
        await handle.close().catch(() => undefined);
      }
    },

    async abort() {
      if (closed) return;
      closed = true;
      await handle.close().catch(() => undefined);
    },
  };
};
