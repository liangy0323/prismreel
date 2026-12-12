import { safeStorage } from 'electron';

/**
 * 异步密钥解密结果，附带操作系统安全存储提示的密钥轮换标记
 */
export interface DecryptedSecretResult {
  plaintext: string;
  shouldReEncrypt: boolean;
}

/**
 * 使用操作系统级异步安全存储加密敏感密钥并返回 Base64 密文
 *
 * 严格遵循安全红线：系统密钥存储不可用时直接拒绝落盘，绝不降级为明文保存。
 *
 * @param plaintext 待加密的明文 API Key
 */
export const encryptSecret = async (plaintext: string): Promise<string> => {
  const normalized = plaintext.trim();
  if (!normalized) {
    return '';
  }

  if (
    !(await safeStorage.isAsyncEncryptionAvailable()) ||
    (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')
  ) {
    throw new Error('当前系统安全密钥存储不可用，为保障安全已拒绝明文保存 API Key。');
  }

  const encryptedBuffer = await safeStorage.encryptStringAsync(normalized);
  return encryptedBuffer.toString('base64');
};

/**
 * 将本地持久化的 Base64 密文异步解密为明文，仅供主进程在内存中向 AI 导演下发凭据
 *
 * 兼容旧版同步 `encryptString` 落盘的密文，并在系统提示 `shouldReEncrypt` 时交由上层平滑重加密升级。
 *
 * @param encoded Base64 编码的密文字符串
 */
export const decryptSecret = async (encoded: string): Promise<DecryptedSecretResult> => {
  if (!encoded) {
    return { plaintext: '', shouldReEncrypt: false };
  }

  if (!(await safeStorage.isAsyncEncryptionAvailable())) {
    throw new Error('当前系统安全密钥存储不可用，无法解密本地 API Key。');
  }

  const decrypted = await safeStorage.decryptStringAsync(Buffer.from(encoded, 'base64'));
  return {
    plaintext: decrypted.result,
    shouldReEncrypt: decrypted.shouldReEncrypt,
  };
};

/**
 * 生成供设置页面回显的脱敏掩码，避免在任何界面或日志中暴露完整密钥
 *
 * @param apiKey 原始明文 API Key
 */
export const maskApiKey = (apiKey: string): string => {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    return '';
  }

  if (trimmed.length <= 8) return '••••';

  return `${trimmed.slice(0, 3)}••••${trimmed.slice(-4)}`;
};
