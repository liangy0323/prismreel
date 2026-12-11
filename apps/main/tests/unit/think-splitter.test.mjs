import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { it } from 'node:test';

const require = createRequire(import.meta.url);
const { createThinkSplitter } = require('../../dist/agent/modules/think-splitter.js');

const setup = () => {
  const result = { reasoning: '', content: '' };
  const splitter = createThinkSplitter(
    (chunk) => {
      result.reasoning += chunk;
    },
    (chunk) => {
      result.content += chunk;
    }
  );
  return { splitter, result };
};

it('普通文本直通并保留不属于标签的尖括号', () => {
  const { splitter, result } = setup();
  splitter.push('正文 < 2');
  assert.deepEqual(result, { reasoning: '', content: '正文 < 2' });
  splitter.push('</think><thi');
  splitter.finish();
  assert.equal(result.content, '正文 < 2</think><thi');
});

it('跨任意分片识别多段、嵌套及大小写不同的思考标签', () => {
  const source = '甲<THINK>A<think>内</THINK>B</think>乙<think>尾</ThInK>丙';
  for (let cut = 0; cut <= source.length; cut += 1) {
    const { splitter, result } = setup();
    splitter.push(source.slice(0, cut));
    splitter.push(source.slice(cut));
    splitter.finish();
    assert.deepEqual(result, { reasoning: 'A内B尾', content: '甲乙丙' });
  }
});

it('未闭合思考及其结尾的部分关闭标签停留在思考流', () => {
  const { splitter, result } = setup();
  for (const chunk of ['开始<thi', 'nk>内部', '</th']) splitter.push(chunk);
  assert.deepEqual(result, { reasoning: '内部', content: '开始' });
  splitter.finish();
  assert.deepEqual(result, { reasoning: '内部</th', content: '开始' });
});
