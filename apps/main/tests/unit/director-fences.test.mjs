import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { it } from 'node:test';

const require = createRequire(import.meta.url);
const { createDirectorFenceReader } = require('../../dist/agent/modules/director-fences.js');
const fence = String.fromCharCode(96).repeat(3);

const setup = () => {
  const result = { prose: '', starts: [], blocks: [] };
  const reader = createDirectorFenceReader(
    [{ name: 'director-actions', stage: 'planning-actions' }, { name: 'mock-source' }],
    {
      prose: (text) => {
        result.prose += text;
      },
      start: (rule, meta) => result.starts.push([rule, meta]),
      block: (block) => result.blocks.push(block),
    }
  );
  return { reader, result };
};

it('普通 Markdown 代码原样透传，普通行在收到时立即显示', () => {
  const { reader, result } = setup();
  reader.push('普通正文');
  assert.equal(result.prose, '普通正文');
  const ordinary = '\n' + fence + '\u0060ts\n' + fence + 'mock-source key=main\n' + fence + '\u0060\n';
  reader.push(ordinary);
  reader.finish();
  assert.equal(result.prose, '普通正文' + ordinary);
  assert.deepEqual(result.blocks, []);
});

it('跨分片和 CRLF 保留自定义围栏元数据、正文与阶段', () => {
  const source =
    '前\r\n' +
    fence +
    'director-actions\r\n{}\r\n' +
    fence +
    '\r\n~~~MOCK-SOURCE key=main tag=test\r\n源码\r\n~~~\r\n后';
  const { reader, result } = setup();
  for (const char of source) reader.push(char);
  reader.finish();
  assert.equal(result.prose, '前\r\n后');
  assert.equal(result.starts[0][0].stage, 'planning-actions');
  assert.equal(result.starts[1][1], 'key=main tag=test');
  assert.deepEqual(result.blocks, [
    { fence: 'director-actions', meta: '', content: '{}\r\n', closed: true },
    { fence: 'mock-source', meta: 'key=main tag=test', content: '源码\r\n', closed: true },
  ]);
});

it('未闭合产物保留尾部原文，结束后正文不暴露协议内容', () => {
  const { reader, result } = setup();
  reader.push(fence + 'mock-source key=alt\n部分源码\n');
  reader.push(fence.slice(0, 2));
  reader.finish();
  assert.equal(result.prose, '');
  assert.deepEqual(result.blocks, [
    { fence: 'mock-source', meta: 'key=alt', content: '部分源码\n' + fence.slice(0, 2), closed: false },
  ]);
});
