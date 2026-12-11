const MAX_FRAME_CHARS = 4 * 1024 * 1024;

/**
 * 流式解码 UTF-8，按实际网络数据推进超时计时器，并在提前结束时取消剩余读取。
 */
async function* readChunks(body: ReadableStream<Uint8Array>, onBytes: () => void): AsyncGenerator<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let exhausted = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        exhausted = true;
        const tail = decoder.decode();
        if (tail) yield tail;
        return;
      }
      if (value.byteLength) onBytes();
      const decoded = decoder.decode(value, { stream: true });
      if (decoded) yield decoded;
    }
  } finally {
    if (!exhausted) await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

/**
 * 保留跨网络分片的换行边界，兼容 LF、CRLF 与独立 CR。
 */
async function* readLines(chunks: AsyncIterable<string>): AsyncGenerator<string> {
  let rest = '';
  for await (const chunk of chunks) {
    const block = rest + chunk;
    let start = 0;
    for (let offset = 0; offset < block.length; offset += 1) {
      const char = block[offset];
      if (char !== '\n' && char !== '\r') continue;
      if (char === '\r' && offset + 1 === block.length) break;
      yield block.slice(start, offset);
      if (char === '\r' && block[offset + 1] === '\n') offset += 1;
      start = offset + 1;
    }
    rest = block.slice(start);
    if (rest.length > MAX_FRAME_CHARS) throw new SyntaxError('模型响应的单行长度超限。');
  }
  if (rest) yield rest.endsWith('\r') ? rest.slice(0, -1) : rest;
}

/**
 * 从原始模型响应读出完整的 SSE 事件、NDJSON 行或单个 JSON 对象。
 */
export async function* readModelFrames(
  body: ReadableStream<Uint8Array>,
  contentType: string,
  nativeOllama: boolean,
  onBytes: () => void
): AsyncGenerator<string> {
  const chunks = readChunks(body, onBytes);
  if (/\bapplication\/(?:[\w.+-]+\+)?json\b/i.test(contentType)) {
    let json = '';
    for await (const chunk of chunks) {
      json += chunk;
      if (json.length > MAX_FRAME_CHARS) throw new SyntaxError('模型 JSON 响应长度超限。');
    }
    if (json.trim()) yield json;
    return;
  }

  const ndjson = !contentType.includes('text/event-stream') && (nativeOllama || /ndjson/i.test(contentType));
  const data: string[] = [];
  let length = 0;
  for await (const line of readLines(chunks)) {
    if (ndjson) {
      if (line.trim()) yield line;
    } else if (line.startsWith('data:') || line === 'data') {
      const value = line.slice(5).replace(/^ /, '');
      length += value.length + 1;
      if (length > MAX_FRAME_CHARS) throw new SyntaxError('模型 SSE 事件长度超限。');
      data.push(value);
    } else if (!line && data.length) {
      yield data.join('\n');
      data.length = 0;
      length = 0;
    }
  }
  if (data.length) yield data.join('\n');
}
