import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { MODEL_PROVIDER_IDS } from '@prismreel/shared';
import type { ModelProfile, ModelProviderId, SaveModelProfileInput } from '@prismreel/shared';

import type { ModelProfileRow, ResolvedModelCredentials } from '@/types';

import { getDatabase } from './database-service';
import { decryptSecret, encryptSecret, maskApiKey } from './secret-service';

const PROVIDER_SET = new Set<string>(MODEL_PROVIDER_IDS);

/**
 * 校验未知输入是否为允许的模型提供商标识
 */
const isValidProvider = (value: unknown): value is ModelProviderId => {
  return typeof value === 'string' && PROVIDER_SET.has(value);
};

/**
 * 规范化并校验 HTTP/HTTPS 接口基址，去除末尾多余斜杠
 */
const normalizeBaseUrl = (value: unknown): string => {
  if (typeof value !== 'string') {
    throw new Error('接口地址不能为空。');
  }

  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error('接口地址不能为空。');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('接口地址格式无效，请填写合法的 http:// 或 https:// 地址。');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('接口地址仅支持 http:// 或 https:// 协议。');
  }

  return trimmed.replace(/\/+$/, '');
};

/**
 * 校验非空字符串字段及其最大长度
 */
const normalizeRequiredText = (value: unknown, label: string, maxLength: number): string => {
  if (typeof value !== 'string') {
    throw new Error(`${label}不能为空。`);
  }

  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error(`${label}不能为空。`);
  }

  if (trimmed.length > maxLength) {
    throw new Error(`${label}长度不能超过 ${maxLength} 个字符。`);
  }

  return trimmed;
};

/**
 * 将 SQLite 原始行记录安全转换为前端可见的脱敏模型对象
 */
const toModelProfile = (row: ModelProfileRow): ModelProfile => ({
  id: row.id,
  name: row.name,
  provider: row.provider,
  baseUrl: row.base_url,
  modelId: row.model_id,
  hasApiKey: Boolean(row.api_key_encrypted),
  apiKeyHint: row.api_key_hint,
  isDefault: row.is_default === 1,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

/**
 * 将 `node:sqlite` 查询返回的对象收窄为强类型 ModelProfileRow
 */
const parseModelProfileRow = (raw: Record<string, unknown>): ModelProfileRow => {
  const provider = isValidProvider(raw.provider) ? raw.provider : 'openai-compatible';
  return {
    id: String(raw.id ?? ''),
    name: String(raw.name ?? ''),
    provider,
    base_url: String(raw.base_url ?? ''),
    model_id: String(raw.model_id ?? ''),
    api_key_encrypted: String(raw.api_key_encrypted ?? ''),
    api_key_hint: String(raw.api_key_hint ?? ''),
    is_default: Number(raw.is_default ?? 0),
    created_at: Number(raw.created_at ?? 0),
    updated_at: Number(raw.updated_at ?? 0),
  };
};

/**
 * 在单一 SQLite 事务内执行写入动作，异常时自动回滚以防止默认标记状态撕裂
 */
const runInTransaction = <T>(db: DatabaseSync, task: () => T): T => {
  db.exec('BEGIN');
  try {
    const result = task();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // 回滚失败不覆盖原始业务异常。
    }
    throw error;
  }
};

/**
 * 校验来自渲染进程的新增或更新入参，拦截缺省或非法字段
 */
const parseSaveInput = (rawInput: unknown): SaveModelProfileInput => {
  if (!rawInput || typeof rawInput !== 'object') {
    throw new Error('模型配置参数格式无效。');
  }

  const candidate = rawInput as Record<string, unknown>;
  const id = typeof candidate.id === 'string' && candidate.id.trim() ? candidate.id.trim() : undefined;
  const name = normalizeRequiredText(candidate.name, '模型名称', 60);
  if (!isValidProvider(candidate.provider)) {
    throw new Error('不支持的模型提供商类型。');
  }
  const baseUrl = normalizeBaseUrl(candidate.baseUrl);
  const modelId = normalizeRequiredText(candidate.modelId, '模型 ID', 120);
  const apiKey = typeof candidate.apiKey === 'string' ? candidate.apiKey.trim() : undefined;
  const clearApiKey = candidate.clearApiKey === true;
  const isDefault = typeof candidate.isDefault === 'boolean' ? candidate.isDefault : undefined;

  return {
    id,
    name,
    provider: candidate.provider,
    baseUrl,
    modelId,
    apiKey,
    clearApiKey,
    isDefault,
  };
};

/**
 * 按 ID 查询原始数据库记录，供内部更新与凭据解析使用
 */
const findModelRowById = (db: DatabaseSync, id: string): ModelProfileRow | null => {
  const raw = db.prepare('SELECT * FROM ai_models WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  return raw ? parseModelProfileRow(raw) : null;
};

/**
 * 读取全部已保存的模型配置（脱敏视图），默认模型置顶，其余按更新时间倒序
 */
export const listModelProfiles = (): ModelProfile[] => {
  const db = getDatabase();
  const rows = db
    .prepare('SELECT * FROM ai_models ORDER BY is_default DESC, updated_at DESC, created_at DESC')
    .all() as Record<string, unknown>[];

  return rows.map((row) => toModelProfile(parseModelProfileRow(row)));
};

/**
 * 新增或更新单条模型配置，API Key 经系统异步安全存储加密后写入 SQLite
 *
 * @param rawInput 来自 IPC 的模型配置入参
 */
export const saveModelProfile = async (rawInput: unknown): Promise<ModelProfile> => {
  const input = parseSaveInput(rawInput);
  const db = getDatabase();
  const now = Date.now();

  // 先在事务外完成异步安全存储加密，确保 SQLite 事务保持同步原子且不跨 await 持锁。
  const nextEncryptedKey = input.apiKey ? await encryptSecret(input.apiKey) : null;
  const nextKeyHint = input.apiKey ? maskApiKey(input.apiKey) : null;

  const savedRow = runInTransaction(db, () => {
    const existing = input.id ? findModelRowById(db, input.id) : null;
    if (input.id && !existing) {
      throw new Error('要编辑的模型配置不存在，请刷新后重试。');
    }

    let encryptedKey = existing?.api_key_encrypted ?? '';
    let keyHint = existing?.api_key_hint ?? '';

    if (nextEncryptedKey !== null && nextKeyHint !== null) {
      encryptedKey = nextEncryptedKey;
      keyHint = nextKeyHint;
    } else if (input.clearApiKey) {
      encryptedKey = '';
      keyHint = '';
    }

    const totalRow = db.prepare('SELECT COUNT(*) AS total FROM ai_models').get() as Record<string, unknown> | undefined;
    const totalCount = Number(totalRow?.total ?? 0);
    const shouldBeDefault = input.isDefault ?? (existing ? existing.is_default === 1 : totalCount === 0);

    if (shouldBeDefault) {
      db.prepare('UPDATE ai_models SET is_default = 0 WHERE is_default = 1').run();
    }

    if (existing) {
      db.prepare(
        `UPDATE ai_models
         SET name = ?, provider = ?, base_url = ?, model_id = ?, api_key_encrypted = ?, api_key_hint = ?, is_default = ?, updated_at = ?
         WHERE id = ?`
      ).run(
        input.name,
        input.provider,
        input.baseUrl,
        input.modelId,
        encryptedKey,
        keyHint,
        shouldBeDefault ? 1 : 0,
        now,
        existing.id
      );

      return findModelRowById(db, existing.id);
    }

    const newId = randomUUID();
    db.prepare(
      `INSERT INTO ai_models (
        id, name, provider, base_url, model_id, api_key_encrypted, api_key_hint, is_default, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      newId,
      input.name,
      input.provider,
      input.baseUrl,
      input.modelId,
      encryptedKey,
      keyHint,
      shouldBeDefault ? 1 : 0,
      now,
      now
    );

    return findModelRowById(db, newId);
  });

  if (!savedRow) {
    throw new Error('保存模型配置后未能读取记录。');
  }

  return toModelProfile(savedRow);
};

/**
 * 按 ID 删除模型配置；若删除的是默认模型，则自动提升最近更新的模型为新默认项
 *
 * @param rawId 待删除的模型配置 ID
 */
export const deleteModelProfile = (rawId: unknown): void => {
  const id = normalizeRequiredText(rawId, '模型配置 ID', 120);
  const db = getDatabase();

  runInTransaction(db, () => {
    const existing = findModelRowById(db, id);
    if (!existing) {
      return;
    }

    db.prepare('DELETE FROM ai_models WHERE id = ?').run(id);

    if (existing.is_default === 1) {
      const fallback = db
        .prepare('SELECT id FROM ai_models ORDER BY updated_at DESC, created_at DESC LIMIT 1')
        .get() as Record<string, unknown> | undefined;
      if (typeof fallback?.id === 'string' && fallback.id) {
        db.prepare('UPDATE ai_models SET is_default = 1 WHERE id = ?').run(fallback.id);
      }
    }
  });
};

/**
 * 将指定模型切换为工作台唯一默认模型，并返回最新排序后的列表
 *
 * @param rawId 目标默认模型配置 ID
 */
export const setDefaultModelProfile = (rawId: unknown): ModelProfile[] => {
  const id = normalizeRequiredText(rawId, '模型配置 ID', 120);
  const db = getDatabase();

  runInTransaction(db, () => {
    const existing = findModelRowById(db, id);
    if (!existing) {
      throw new Error('指定的模型配置不存在。');
    }

    db.prepare('UPDATE ai_models SET is_default = 0 WHERE is_default = 1').run();
    db.prepare('UPDATE ai_models SET is_default = 1, updated_at = ? WHERE id = ?').run(Date.now(), id);
  });

  return listModelProfiles();
};

/**
 * 异步读取指定模型的解密凭据，仅供主进程向 AI 导演 UtilityProcess 注入内存使用
 *
 * 当系统安全存储提示 `shouldReEncrypt` 时，自动在后台平滑升级落盘密文。
 *
 * @param id 模型配置唯一 ID；传入空值或未命中时自动回退当前默认模型
 */
export const getDecryptedModelCredentials = async (id?: string | null): Promise<ResolvedModelCredentials | null> => {
  const db = getDatabase();
  let row = typeof id === 'string' && id.trim() ? findModelRowById(db, id.trim()) : null;

  if (!row) {
    const rawDefault = db
      .prepare('SELECT * FROM ai_models ORDER BY is_default DESC, updated_at DESC, created_at DESC LIMIT 1')
      .get() as Record<string, unknown> | undefined;
    row = rawDefault ? parseModelProfileRow(rawDefault) : null;
  }

  if (!row) {
    return null;
  }

  const decrypted = await decryptSecret(row.api_key_encrypted);
  if (decrypted.shouldReEncrypt && decrypted.plaintext) {
    try {
      const upgraded = await encryptSecret(decrypted.plaintext);
      db.prepare('UPDATE ai_models SET api_key_encrypted = ?, updated_at = ? WHERE id = ?').run(
        upgraded,
        Date.now(),
        row.id
      );
    } catch {
      // 密钥轮换重加密失败不阻断本次已成功的解密调用。
    }
  }

  return {
    id: row.id,
    name: row.name,
    provider: row.provider,
    baseUrl: row.base_url,
    modelId: row.model_id,
    apiKey: decrypted.plaintext,
  };
};
