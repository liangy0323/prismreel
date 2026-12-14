/**
 * ID3v2 标签长度和 v2.4 帧长度用每字节七位的同步安全整数表示。
 */
const syncSize = (bytes: Uint8Array, start: number): number => {
  const [a, b, c, d] = bytes.subarray(start, start + 4);
  return (a | b | c | d) & 0x80 ? -1 : (a << 21) | (b << 14) | (c << 7) | d;
};

/**
 * 只在副本上去除为防止误判 MPEG 同步头而插入的零字节，保留音轨原文。
 */
const restoreBytes = (bytes: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> => {
  const clean = bytes.slice();
  let end = 0;
  for (let i = 0; i < bytes.length; i++) {
    clean[end++] = bytes[i];
    if (bytes[i] === 0xff && bytes[i + 1] === 0) i++;
  }
  return clean.subarray(0, end);
};

/**
 * 跳过格式标识及可选的文字描述，按文件头识别图片。外链封面不发起下载。
 */
const readPicture = (data: Uint8Array<ArrayBuffer>, legacy: boolean) => {
  const type = legacy ? 4 : data.indexOf(0, 1) + 1;
  if (!type || type >= data.length || data[0] > 3) return;
  const width = data[0] === 1 || data[0] === 2 ? 2 : 1;
  let cursor = type + 1;
  while (cursor < data.length && (data[cursor] || (width === 2 && data[cursor + 1]))) cursor += width;
  const bytes = data.subarray(cursor + width);
  if (bytes.length < 12 || bytes.length > 50 * 1024 * 1024) return;
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const format =
    header.getUint16(0) === 0xffd8 && bytes[2] === 0xff
      ? 'jpeg'
      : header.getUint32(0) === 0x89504e47 && header.getUint32(4) === 0x0d0a1a0a
        ? 'png'
        : header.getUint32(0) === 0x52494646 && header.getUint32(8) === 0x57454250
          ? 'webp'
          : undefined;
  if (format) return { bytes, format, front: data[type] === 3 };
};

/**
 * 从已载入的音频字节读取 ID3v2.2 PIC 或 v2.3 / v2.4 APIC，优先采用正面封面。
 * 缺少封面、压缩加密或标签截断时跳过，不影响正常换歌。用户确认使用后才入库。
 */
export const readId3Cover = (audio: ArrayBuffer, fileName: string): File | undefined => {
  const bytes = new Uint8Array(audio);
  if (bytes.length < 10 || String.fromCharCode(...bytes.subarray(0, 3)) !== 'ID3') return;
  const version = bytes[3];
  const size = syncSize(bytes, 6);
  if (version < 2 || version > 4 || size <= 0 || size > bytes.length - 10) return;
  const legacy = version === 2;
  const modern = version === 4;
  const unsync = Boolean(bytes[5] & 0x80);
  const raw = bytes.subarray(10, 10 + size);
  const tag = unsync && !modern ? restoreBytes(raw) : raw;
  const view = new DataView(tag.buffer, tag.byteOffset, tag.byteLength);
  let offset = 0;
  if (bytes[5] & 0x40) {
    if (legacy || tag.length < 4) return;
    offset = modern ? syncSize(tag, 0) : 4 + view.getUint32(0);
    if (offset < 4) return;
  }
  let cover: ReturnType<typeof readPicture>;
  const headerSize = legacy ? 6 : 10;
  while (offset + headerSize <= tag.length && tag[offset] !== 0) {
    const id = String.fromCharCode(...tag.subarray(offset, offset + (legacy ? 3 : 4)));
    const length = legacy
      ? view.getUint32(offset + 2) & 0xffffff
      : modern
        ? syncSize(tag, offset + 4)
        : view.getUint32(offset + 4);
    const flags = legacy ? 0 : tag[offset + 9];
    const start = offset + headerSize;
    offset = start + length;
    if (length <= 0 || offset > tag.length) break;
    if (id !== (legacy ? 'PIC' : 'APIC') || flags & (modern ? 0x0c : 0xc0)) continue;
    const groupBytes = flags & (modern ? 0x40 : 0x20) ? 1 : 0;
    const prefix = groupBytes + (modern && flags & 1 ? 4 : 0);
    const frame = tag.subarray(start + prefix, offset);
    const picture = readPicture(modern && (unsync || flags & 2) ? restoreBytes(frame) : frame, legacy);
    if (picture && (!cover || picture.front)) cover = picture;
    if (cover?.front) break;
  }
  if (!cover) return;
  const ext = cover.format === 'jpeg' ? 'jpg' : cover.format;
  return new File([cover.bytes], fileName.replace(/\.[^.]+$/, '') + ' · 封面.' + ext, {
    type: 'image/' + cover.format,
  });
};
