import type { ModelProviderId } from '@prismreel/shared';

/**
 * 主进程 SQLite `ai_models` 表原始行记录结构
 */
export interface ModelProfileRow {
  /**
   * 主键 UUID
   */
  id: string;

  /**
   * 模型展示名称
   */
  name: string;

  /**
   * 提供商标识
   */
  provider: ModelProviderId;

  /**
   * 接口基址
   */
  base_url: string;

  /**
   * 远端或本地模型标识符
   */
  model_id: string;

  /**
   * 经 Electron safeStorage 加密并 Base64 编码的密钥密文
   */
  api_key_encrypted: string;

  /**
   * 面向 UI 展示的脱敏密钥掩码
   */
  api_key_hint: string;

  /**
   * 默认标记（1 为默认模型，0 为普通模型）
   */
  is_default: number;

  /**
   * 创建时间戳（毫秒）
   */
  created_at: number;

  /**
   * 最近更新时间戳（毫秒）
   */
  updated_at: number;
}

/**
 * 仅供主进程与 AI 导演工作进程内部使用的解密后模型凭据，严禁经 IPC 传回渲染进程
 */
export interface ResolvedModelCredentials {
  /**
   * 模型配置记录唯一 ID
   */
  id: string;

  /**
   * 模型展示名称
   */
  name: string;

  /**
   * 模型提供商标识
   */
  provider: ModelProviderId;

  /**
   * 接口基址
   */
  baseUrl: string;

  /**
   * 接口侧模型标识符
   */
  modelId: string;

  /**
   * 解密后的明文 API Key（本地 Ollama 可为空字符串）
   */
  apiKey: string;
}

/**
 * 异步密钥解密结果，附带操作系统安全存储提示的密钥轮换标记
 */
export interface DecryptedSecretResult {
  /**
   * 仅在授权进程的本轮请求中使用的明文凭据
   */
  plaintext: string;
  /**
   * 操作系统是否建议以当前密钥重新加密原密文
   */
  shouldReEncrypt: boolean;
}
