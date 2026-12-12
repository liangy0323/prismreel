/**
 * 同时支持带 BOM 的 Unicode 文本和旧版 Windows 歌词。
 */
export function decodeLrcBytes(bytes: Uint8Array): string {
  if (bytes.length > 2097152) throw new Error('歌词文件不能超过 2 MB。');
  if (bytes[0] === 255 && bytes[1] === 254) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 254 && bytes[1] === 255) return new TextDecoder('utf-16be').decode(bytes);
  const text = new TextDecoder().decode(bytes);
  return text.includes('�') ? new TextDecoder('gb18030').decode(bytes) : text;
}
