import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { it } from 'node:test';

const require = createRequire(import.meta.url);
const { parseDirectorOutput } = require('../../dist/agent/modules/director-parser.js');
const tools = {
  set_value: { description: '设置参数。' },
  make_source: { description: '生成产物。', artifactFence: 'mock-source' },
};
const actions = (content, closed = true) => ({ fence: 'director-actions', content, meta: '', closed });
const source = (content, meta = '', closed = true) => ({ fence: 'mock-source', content, meta, closed });

it('允许 BOM 与 JSON 尾逗号，保持动作顺序与字符串值不变', () => {
  const block = actions(
    '\ufeff {"versionSummary":"版本","actions":[{"tool":"set_value","args":{"text":"a,}","value":7,},},{"tool":"make_source","args":{},},],}'
  );
  assert.deepEqual(parseDirectorOutput('正文', [block], tools), {
    replyText: '正文',
    versionSummary: '版本',
    actions: [
      { tool: 'set_value', args: { text: 'a,}', value: 7 } },
      { tool: 'make_source', args: {} },
    ],
  });
});

it('逐项拒绝未知工具、非对象参数和非法编号，损坏 JSON 输出诊断', () => {
  const request = actions(
    JSON.stringify({
      actions: [
        { tool: 'constructor', args: {} },
        { tool: 'set_value', args: [] },
        { tool: 'set_value', args: null },
        { tool: 'set_value', args: {}, repairIndex: 0 },
        { tool: 'make_source', args: {} },
      ],
    })
  );
  const result = parseDirectorOutput('', [request, actions('{?'), actions('{}')], tools);
  assert.deepEqual(result.actions, [{ tool: 'make_source', args: {} }]);
  assert.equal(result.rejectedActions.length, 6);
  assert.match(result.rejectedActions[0].detail, /未在当前工坊注册/);
  assert.match(result.rejectedActions[3].detail, /正整数/);
  assert.match(result.rejectedActions[4].detail, /JSON/);
});

it('保留重名产物与截断源码，并提供逐个校验的诊断', () => {
  const result = parseDirectorOutput(
    '',
    [source('好', 'key=main'), source('坏', 'key=main'), source('部分', '', false), actions('{"actions":[]}', false)],
    tools,
    { validateArtifact: ({ content }) => (content === '坏' ? '无法编译。' : undefined) }
  );
  assert.deepEqual(Object.keys(result.artifacts), ['main', 'main-2', 'mock-source']);
  assert.equal(result.artifacts['main-2'].content, '坏');
  assert.equal(result.artifacts['mock-source'].closed, false);
  assert.equal(result.truncated, true);
  assert.deepEqual(
    result.rejectedActions.map(({ artifactKey }) => artifactKey),
    ['main-2', 'mock-source', undefined]
  );
  assert.equal(parseDirectorOutput('正文', [], tools, { finishReason: 'length' }).truncated, true);
});

it('反思限定宿主已诊断的编号、工具和产物键', () => {
  const result = parseDirectorOutput(
    '',
    [
      actions(
        JSON.stringify({
          actions: [
            { tool: 'set_value', args: {}, repairIndex: 9 },
            { tool: 'set_value', args: { value: 3 }, repairIndex: 4 },
            { tool: 'make_source', args: {}, repairIndex: 4 },
          ],
        })
      ),
      source('完整', 'key=main'),
      source('无关', 'key=other'),
    ],
    tools,
    {
      repairDiagnostics: [
        { index: 4, kind: 'action-validation', tool: 'set_value', message: '数值超界。' },
        { index: 5, kind: 'artifact-compile', artifactKey: 'main', message: '语法错误。' },
      ],
    }
  );
  assert.deepEqual(result.actions, [{ tool: 'set_value', args: { value: 3 }, repairIndex: 4 }]);
  assert.deepEqual(Object.keys(result.artifacts), ['main']);
  assert.deepEqual(
    result.rejectedActions.map(({ repairIndex, artifactKey }) => [repairIndex, artifactKey]),
    [
      [9, undefined],
      [4, undefined],
      [undefined, 'other'],
    ]
  );
});

it('仅授权修复产物的诊断编号不能授权动作', () => {
  const result = parseDirectorOutput(
    '',
    [
      actions(
        JSON.stringify({
          actions: [
            { tool: 'set_value', args: {}, repairIndex: 1 },
            { tool: 'make_source', args: {}, repairIndex: 1 },
            { tool: 'make_source', args: {}, repairIndex: 2 },
          ],
        })
      ),
      source('修复源码', 'key=main'),
    ],
    tools,
    {
      repairDiagnostics: [
        { index: 1, kind: 'artifact-compile', artifactKey: 'main', message: '编译失败' },
        { index: 2, kind: 'artifact-compile', tool: 'make_source', message: '重做产物' },
      ],
    }
  );
  assert.deepEqual(result.actions, [{ tool: 'make_source', args: {}, repairIndex: 2 }]);
  assert.deepEqual(
    result.rejectedActions.map(({ repairIndex }) => repairIndex),
    [1, 1]
  );
  assert.equal(result.artifacts.main.content, '修复源码');
});

it('无目标的编译诊断不会放行产物，显式工具诊断限定已注册的产物围栏', () => {
  const blocks = [source('待修复', 'key=main'), { ...source('无关围栏', 'key=other'), fence: 'mock-config' }];
  const ambiguous = parseDirectorOutput('', blocks, tools, {
    repairDiagnostics: [{ index: 1, kind: 'artifact-compile', message: '编译失败' }],
  });
  assert.equal(ambiguous.artifacts, undefined);
  assert.equal(ambiguous.rejectedActions.length, 2);

  const wrongFence = parseDirectorOutput('', blocks, tools, {
    repairDiagnostics: [
      { index: 1, kind: 'artifact-compile', tool: 'make_source', artifactKey: 'other', message: '编译失败' },
    ],
  });
  assert.equal(wrongFence.artifacts, undefined);
  assert.equal(wrongFence.rejectedActions.length, 2);
});

it('原型保留字不能作为显式产物键或默认产物键', () => {
  const keys = ['__proto__', 'prototype', 'constructor'];
  const result = parseDirectorOutput(
    '',
    [
      ...keys.map((key) => source('错误键', 'key=' + key)),
      { ...source('错误默认键'), fence: 'constructor' },
      source('有效产物', 'key=main'),
    ],
    tools
  );
  assert.deepEqual(Object.keys(result.artifacts), ['main']);
  assert.deepEqual(
    result.rejectedActions.map(({ artifactKey }) => artifactKey),
    [...keys, 'constructor']
  );
});
