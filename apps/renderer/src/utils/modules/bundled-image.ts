const readViaXhr = (url: string): Promise<ArrayBuffer> =>
  new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', url, true);
    xhr.responseType = 'arraybuffer';
    xhr.onload = () => {
      if ((xhr.status === 0 || (xhr.status >= 200 && xhr.status < 300)) && xhr.response instanceof ArrayBuffer) {
        resolve(xhr.response);
        return;
      }
      reject(new Error(`读取内置原画失败 (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error('无法读取内置原画文件。'));
    xhr.send();
  });

const readViaCanvas = async (url: string, mimeType: string): Promise<Blob> => {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法解码内置原画。');
  ctx.drawImage(image, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mimeType, 0.95));
  if (!blob) throw new Error('无法转换内置原画。');
  return blob;
};

/**
 * 将随包静态原画读取为标准 File 对象，以便经工程受控资产目录持久化。
 * 兼容开发服务 http:// 与 Electron 打包态 file:// 协议。
 */
export const loadBundledImageAsFile = async (url: string, fileName: string, mimeType = 'image/webp'): Promise<File> => {
  const resolved = new URL(url, window.location.href).href;
  const isFileProtocol = resolved.startsWith('file:');

  if (!isFileProtocol) {
    try {
      const response = await fetch(resolved);
      if (response.ok) {
        const blob = await response.blob();
        return new File([blob], fileName, { type: blob.type || mimeType });
      }
    } catch {
      // 回退到 XHR 或画布解码
    }
  }

  try {
    const buffer = await readViaXhr(resolved);
    return new File([buffer], fileName, { type: mimeType });
  } catch {
    const blob = await readViaCanvas(resolved, mimeType);
    return new File([blob], fileName, { type: blob.type || mimeType });
  }
};
