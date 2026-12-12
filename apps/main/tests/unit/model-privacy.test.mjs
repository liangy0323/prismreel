import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { it } from 'node:test';
const require = createRequire(import.meta.url);
const { inspectModelEndpoint, scrubLegacyModelProfiles } = require('../../dist/core/model-privacy.js');

it('旧模型隐私迁移保持加密列、接口路由参数与长期掩码，重复打开时无需再写', () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('CREATE TABLE ai_models(id TEXT PRIMARY KEY, base_url TEXT, api_key_hint TEXT, api_key_encrypted TEXT)');
    const insert = db.prepare('INSERT INTO ai_models VALUES (?,?,?,?)');
    insert.run('exposed', 'https://example.test/v1?x-api-key=test&region=cn&accessToken=test', '••••xy', 'cipher');
    insert.run('normal', 'https://example.test/v1', 'abc••••WXYZ', 'existing');
    insert.run('bad', 'not an endpoint', 'unmasked', '');
    assert.equal(scrubLegacyModelProfiles(db), true);
    assert.equal(scrubLegacyModelProfiles(db), false);
    const rows = db.prepare('SELECT * FROM ai_models ORDER BY id').all();
    assert.deepEqual(
      rows.map((r) => [r.id, r.base_url, r.api_key_hint, r.api_key_encrypted]),
      [
        ['bad', '', '••••', ''],
        ['exposed', 'https://example.test/v1?region=cn', '••••', 'cipher'],
        ['normal', 'https://example.test/v1', 'abc••••WXYZ', 'existing'],
      ]
    );
    for (const endpoint of [
      'https://user:pw@example.test/v1',
      'https://example.test/v1?password=x',
      'https://example.test/v1?x-api-key=x',
    ])
      assert.equal(inspectModelEndpoint(endpoint).hadCredentials, true);
  } finally {
    db.close();
  }
});
