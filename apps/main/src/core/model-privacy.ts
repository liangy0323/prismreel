import type { DatabaseSync } from 'node:sqlite';

const credentialParameter =
  /^(?:(?:x[-_]?)?api[-_]?key|key|token|access[-_]?token|refresh[-_]?token|authorization|password|client[-_]?secret)$/i;

/**
 * 接口地址只描述路由；新配置拒绝其中的凭据，旧配置可移除凭据后保留原端点。
 */
export const inspectModelEndpoint = (value: unknown): { url: string; hadCredentials: boolean } => {
  if (typeof value !== 'string' || !URL.canParse(value))
    throw new Error('接口地址格式无效，请填写合法的 http:// 或 https:// 地址。');
  const endpoint = new URL(value);
  if (endpoint.protocol !== 'http:' && endpoint.protocol !== 'https:')
    throw new Error('接口地址仅支持 http:// 或 https:// 协议。');
  const keys = [...endpoint.searchParams.keys()].filter((key) => credentialParameter.test(key));
  const hadCredentials = Boolean(endpoint.username || endpoint.password || keys.length);
  if (!hadCredentials && !endpoint.hash) return { url: value.trim().replace(/\/+$/, ''), hadCredentials };
  endpoint.username = '';
  endpoint.password = '';
  endpoint.hash = '';
  for (const key of keys) endpoint.searchParams.delete(key);
  return { url: endpoint.href, hadCredentials };
};

/**
 * 清洗旧版本的明文 URL 和可能暴露整个短密钥的提示，保留原有加密列。
 */
export const scrubLegacyModelProfiles = (db: DatabaseSync): boolean => {
  const rows = db.prepare('SELECT id, base_url, api_key_hint FROM ai_models').all();
  const update = db.prepare('UPDATE ai_models SET base_url=?, api_key_hint=? WHERE id=?');
  let changed = false;
  for (const row of rows) {
    let url = '';
    try {
      url = inspectModelEndpoint(row.base_url).url;
    } catch {
      /* 无效旧地址需由用户重新填写。 */
    }
    const hint = String(row.api_key_hint ?? '');
    const safeHint = !hint || /^.{3}••••.{4}$/u.test(hint) ? hint : '••••';
    if (url !== row.base_url || hint !== safeHint) {
      update.run(url, safeHint, row.id!);
      changed = true;
    }
  }
  return changed;
};
