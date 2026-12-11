import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { it } from 'node:test';

const require = createRequire(import.meta.url);
const {
  buildDirectorSystemPrompt,
  buildDirectorTurnMessages,
  buildDirectorReflectMessages,
  trimAgentHistory,
} = require('../../dist/agent/modules/prompt-builder.js');

const definition = {
  studioId: 'mock-studio',
  displayName: '样例',
  role: '描述抽象对象。',
  instructions: ['保留已有属性。'],
  tools: {
    set_value: {
      description: '更新数值。',
      params: { value: { description: '目标数值', type: 'number', required: true } },
    },
    inspect: { description: '检查对象。', allowReflection: false },
  },
  buildContext: ({ value }) => '当前值 ' + value,
  artifactFences: [{ name: 'mock-source', description: '完整的源码。' }],
};

it('系统提示由通用纪律、工坊角色、参数和产物规则组成', () => {
  const prompt = buildDirectorSystemPrompt(definition, 'turn', { responseLocale: 'en-US' });
  for (const part of [
    '计划措辞',
    '严禁虚构',
    '纯问答',
    'en-US',
    '保留已有属性',
    'set_value',
    '目标数值',
    '必填',
    'director-actions',
    'mock-source',
  ]) {
    assert.ok(prompt.includes(part), part);
  }
  assert.doesNotMatch(buildDirectorSystemPrompt(definition, 'reflect'), /检查对象/);
});

it('规整同角色消息、过滤非法历史并保留最近完整问答', () => {
  const history = [
    { role: 'assistant', content: '缺少历史提问' },
    { role: 'user', content: '旧问' },
    { role: 'assistant', content: '旧答' },
    { role: 'system', content: '错误角色' },
    { role: 'user', content: ' 最近问 ' },
    { role: 'user', content: '补充' },
    { role: 'assistant', content: '最近答' },
    { role: 'user', content: '   ' },
    { role: 'user', content: '落单' },
  ];
  assert.deepEqual(trimAgentHistory(history, 2), [
    { role: 'user', content: '最近问\n补充' },
    { role: 'assistant', content: '最近答' },
  ]);
});

it('超预算的最近问答安全保留两个有效后缀', () => {
  const clipped = trimAgentHistory(
    [
      { role: 'user', content: '旧'.repeat(25) + '问' },
      { role: 'assistant', content: '长'.repeat(25) + '答' },
    ],
    12,
    6
  );
  assert.equal(clipped.length, 2);
  assert.equal(
    clipped.map(({ content }) => content.length).reduce((sum, length) => sum + length, 0),
    6
  );
  assert.equal(clipped[0].content.at(-1), '问');
  assert.equal(clipped[1].content.at(-1), '答');
});

it('只拼接完整历史问答，孤立用户消息及不足两条的预算不会带入历史', () => {
  const question = { role: 'user', content: '旧问' };
  const answer = { role: 'assistant', content: '😀' };
  const newest = { role: 'user', content: '落单问题' };
  assert.deepEqual(trimAgentHistory([question]), []);
  assert.deepEqual(trimAgentHistory([question, answer], 1), []);
  assert.deepEqual(trimAgentHistory([question, answer], 2, 2), []);
  assert.deepEqual(trimAgentHistory([question, answer, newest], 3), [question, answer]);
  const turn = buildDirectorTurnMessages(definition, { prompt: '新问', history: [question] });
  assert.deepEqual(
    turn.map(({ role }) => role),
    ['system', 'user']
  );
});

it('默认上下文保留 BigInt 精度和无环共享对象，循环引用可读地降级', () => {
  const shared = { value: 42 };
  const context = { amount: 9007199254740993n, left: shared, right: shared };
  context.self = context;
  const turn = buildDirectorTurnMessages(
    { ...definition, buildContext: undefined },
    { prompt: '更新', history: [], context }
  );
  const snapshot = turn.at(-1).content.split('宿主上下文：\n').at(-1);
  assert.deepEqual(JSON.parse(snapshot), {
    amount: '9007199254740993',
    left: { value: 42 },
    right: { value: 42 },
    self: '[循环引用]',
  });
});

it('上下文置于用户消息，反思提示保留宿主编号与修复原文', () => {
  const turn = buildDirectorTurnMessages(definition, { prompt: '更新', history: [], context: { value: 42 } });
  assert.doesNotMatch(turn[0].content, /当前值/);
  assert.match(turn[1].content, /更新[\s\S]*当前值 42/);
  const reflect = buildDirectorReflectMessages(definition, {
    originalPrompt: '保留上一轮请求',
    diagnostics: [
      { index: 1, kind: 'action-validation', tool: 'set_value', message: '数值范围' },
      { index: 2, kind: 'artifact-compile', artifactKey: 'main', message: '语法错误', repairSource: '旧内容' },
    ],
  });
  assert.match(reflect[0].content, /repairIndex/);
  assert.match(reflect[1].content, /1\. .*set_value[\s\S]*2\. .*key=main[\s\S]*旧内容/);
});
