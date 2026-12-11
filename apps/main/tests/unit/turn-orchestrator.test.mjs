import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { it } from 'node:test';
import { setImmediate } from 'node:timers/promises';

const require = createRequire(import.meta.url);
const { LlmStreamError } = require('../../dist/agent/modules/llm-stream.js');
const { StudioDirectorRegistry } = require('../../dist/agent/modules/studio-registry.js');
const { createTurnOrchestrator } = require('../../dist/agent/modules/turn-orchestrator.js');

const credentials = {
  name: 'Mock Model',
  modelId: 'mock-model',
  provider: 'openai-compatible',
  baseUrl: '',
  apiKey: '',
};
const turn = {
  type: 'studio-turn',
  studioId: 'mock-studio',
  requestId: 'request-1',
  modelId: null,
  prompt: '更新参数',
  history: [],
};
const reflect = {
  type: 'studio-reflect',
  studioId: turn.studioId,
  requestId: 'reflect-1',
  modelId: null,
  originalPrompt: turn.prompt,
  attempt: 1,
  diagnostics: [{ index: 1, kind: 'action-validation', tool: 'set_value', message: '数值超界。' }],
};
const task = { type: 'studio-task', requestId: 'task-1', studioId: turn.studioId, taskType: 'extract', modelId: null };
const fence = String.fromCharCode(96).repeat(3);
const actionBlock = (entries) =>
  fence + 'director-actions\n' + JSON.stringify({ actions: entries }) + '\n' + fence + '\n';

it('Worker 端口失效时兜底回复不会变成未处理拒绝，重连后可继续心跳', async () => {
  const parentPort = new EventEmitter();
  const previousParentPort = Object.getOwnPropertyDescriptor(process, 'parentPort');
  Object.defineProperty(process, 'parentPort', { configurable: true, value: parentPort });
  try {
    require('../../dist/agent/worker.js');
  } finally {
    if (previousParentPort) Object.defineProperty(process, 'parentPort', previousParentPort);
    else delete process.parentPort;
  }

  let posts = 0;
  let closes = 0;
  const broken = Object.assign(new EventEmitter(), {
    start() {},
    close() {
      closes += 1;
      throw new Error('端口已失效');
    },
    postMessage() {
      posts += 1;
      throw new Error('端口已失效');
    },
  });
  parentPort.emit('message', { data: { type: 'init-port' }, ports: [broken] });
  broken.emit('message', { data: { type: 'ping' } });
  await setImmediate();
  assert.deepEqual([posts, closes], [2, 1]);

  const messages = [];
  const working = Object.assign(new EventEmitter(), { start() {}, postMessage: (message) => messages.push(message) });
  parentPort.emit('message', { data: { type: 'init-port' }, ports: [working] });
  working.emit('message', { data: { type: 'ping' } });
  assert.equal(messages[0].type, 'pong');
});

const fixture = (streamLlm, overrides = {}) => {
  const registry = new StudioDirectorRegistry();
  registry.registerStudio({
    studioId: turn.studioId,
    displayName: '抽象测试工坊',
    tools: {
      set_value: { description: '更新数值。' },
      emit_source: { description: '生成产物。', artifactFence: 'mock-source' },
    },
    artifactFences: [{ name: 'mock-source' }],
    tasks: {
      extract: {
        run: async ({ field }, { streamLlm, signal }) => {
          assert.equal(signal.aborted, false);
          const { text } = await streamLlm([{ role: 'user', content: String(field) }]);
          return JSON.parse(text);
        },
      },
    },
    ...overrides.definition,
  });
  const active = new Map();
  const events = [];
  const usedCredentials = [];
  const port = { postMessage: (message) => events.push(message) };
  const context = {
    requestModelCredentials: (modelId) => {
      usedCredentials.push(modelId);
      return Promise.resolve(credentials);
    },
    startRequest: (id) => {
      const old = active.get(id);
      const controller = new AbortController();
      active.set(id, controller);
      old?.abort();
      return controller;
    },
    finishRequest(id, controller) {
      if (active.get(id) === controller) active.delete(id);
    },
    isCurrentRequest: (id, controller) => active.get(id) === controller,
    ...overrides.context,
  };
  let clock = 70;
  return {
    registry,
    active,
    events,
    port,
    context,
    usedCredentials,
    api: createTurnOrchestrator({ registry, streamLlm, now: () => (clock += 10) }),
  };
};

it('独立注册表拒绝重复工坊和保留围栏，并支持注销与查询', () => {
  const { registry } = fixture();
  const other = new StudioDirectorRegistry();
  const definition = registry.getStudio(turn.studioId);
  assert.deepEqual(other.listStudioIds(), []);
  assert.throws(() => registry.registerStudio(definition), /重复/);
  assert.throws(() => other.registerStudio({ ...definition, artifactFences: [{ name: 'DIRECTOR-ACTIONS' }] }), /围栏/);
  assert.throws(() => other.registerStudio({ ...definition, displayName: ' ' }), /显示名称/);
  other.registerStudio(definition);
  assert.deepEqual(other.listStudioIds(), [turn.studioId]);
  assert.equal(other.unregisterStudio(turn.studioId), true);
  assert.equal(other.getStudio(turn.studioId), undefined);
  assert.equal(registry.getStudio(turn.studioId), definition);
});

it('通用回合经真实本地 SSE 分离思考、正文和产物，按序发出阶段与结果', async () => {
  let body = '';
  let requestUrl;
  const server = createServer((req, res) => {
    requestUrl = req.url;
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      const write = (value) => res.write('data: ' + JSON.stringify(value) + '\n\n');
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      write({ choices: [{ delta: { reasoning_content: '思考' } }] });
      write({ choices: [{ delta: { content: '准备更新。\n' } }] });
      write({
        choices: [{ delta: { content: actionBlock([{ tool: 'set_value', args: { value: 5 } }]).slice(0, 8) } }],
      });
      write({
        choices: [
          {
            delta: {
              content:
                actionBlock([{ tool: 'set_value', args: { value: 5 } }]).slice(8) +
                fence +
                'mock-source key=main\n生成内容\n' +
                fence +
                '\n',
            },
            finish_reason: 'stop',
          },
        ],
      });
      write({ choices: [{ delta: { content: '更新说明。' } }] });
      write({ choices: [], usage: { prompt_tokens: 2, completion_tokens: 3 } });
      res.end('data: [DONE]\n\n');
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const baseUrl = 'http://127.0.0.1:' + server.address().port + '/v1';
  try {
    const { api, context, port, events, active } = fixture(undefined, {
      context: { requestModelCredentials: async () => ({ ...credentials, baseUrl }) },
    });
    await api.handleStudioTurn(port, turn, context);
    assert.deepEqual(
      events.map(({ type, stage }) => stage ?? type),
      [
        'thinking',
        'reasoning-delta',
        'streaming-prose',
        'text-delta',
        'planning-actions',
        'authoring-artifact',
        'streaming-prose',
        'text-delta',
        'validating',
        'turn-result',
        'done',
      ]
    );
    const result = events.at(-2);
    assert.deepEqual(result.output.actions, [{ tool: 'set_value', args: { value: 5 } }]);
    assert.equal(result.output.replyText, '准备更新。\n更新说明。');
    assert.equal(result.output.artifacts.main.content, '生成内容\n');
    assert.deepEqual(result.usage, { promptTokens: 2, completionTokens: 3, totalTokens: 5 });
    assert.equal(result.durationMs, 10);
    assert.equal(result.finishReason, 'stop');
    assert.equal(active.size, 0);
    assert.equal(requestUrl, '/v1/chat/completions');
    assert.match(JSON.parse(body).messages[0].content, /抽象测试工坊/);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

it('反思默认低温度和静默，合法修复保留原编号，可显式打开增量', async () => {
  const generations = [];
  const { api, context, port, events, active } = fixture(async (_, messages, callbacks, signal, options) => {
    generations.push({ messages, options });
    assert.equal(signal.aborted, false);
    callbacks.onReasoningDelta('内部');
    callbacks.onTextDelta('修复说明\n' + actionBlock([{ tool: 'set_value', args: { value: 2 }, repairIndex: 1 }]));
    return { finishReason: 'length' };
  });
  await api.handleStudioReflect(port, reflect, context);
  assert.equal(generations[0].options.temperature, 0.25);
  assert.match(generations[0].messages.at(-1).content, /1\. .*set_value/);
  assert.ok(events.every(({ type }) => !type.endsWith('-delta')));
  assert.equal(events[0].attempt, 1);
  const result = events.at(-2);
  assert.equal(result.mode, 'reflect');
  assert.equal(result.output.truncated, true);
  assert.equal(result.output.actions[0].repairIndex, 1);
  events.length = 0;
  await api.handleStudioReflect(port, { ...reflect, options: { streamProse: true, temperature: 0.1 } }, context);
  assert.ok(events.some(({ type }) => type === 'text-delta'));
  assert.ok(events.some(({ type }) => type === 'reasoning-delta'));
  assert.equal(generations[1].options.temperature, 0.1);
  assert.equal(active.size, 0);
});

it('专职任务复用本次凭据、取消、选项和模型结果元数据', async () => {
  const { api, context, port, events, active, usedCredentials } = fixture(
    async (resolved, messages, callbacks, signal, options) => {
      assert.equal(resolved, credentials);
      assert.equal(messages[0].content, 'amount');
      assert.equal(signal.aborted, false);
      assert.equal(options.maxTokens, 80);
      callbacks.onTextDelta('{"amount":7}');
      return { text: '{"amount":7}', finishReason: 'stop', usage: { completionTokens: 4 } };
    }
  );
  await api.handleStudioTask(
    port,
    { ...task, modelId: 'selected', payload: { field: 'amount' }, options: { maxTokens: 80 } },
    context
  );
  assert.deepEqual(usedCredentials, ['selected']);
  assert.deepEqual(
    events.map(({ type, stage }) => stage ?? type),
    ['running-task', 'task-result', 'done']
  );
  assert.deepEqual(events[1].payload, { amount: 7 });
  assert.deepEqual(events[1].usage, { completionTokens: 4 });
  assert.equal(active.size, 0);
});

it('校验非法请求和反思上限，区分不存在的工坊、任务、模型及网关错误', async () => {
  const { api, context, port, events, active, usedCredentials } = fixture(async () => {
    throw new LlmStreamError('请稍后重试。', 'RATE_LIMIT', true);
  });
  await api.handleStudioTurn(port, { ...turn, history: null }, context);
  await api.handleStudioReflect(port, { ...reflect, attempt: 3, maxAttempts: 10 }, context);
  await api.handleStudioTurn(port, { ...turn, studioId: 'unknown' }, context);
  await api.handleStudioTask(port, { ...task, taskType: 'constructor' }, context);
  assert.deepEqual(usedCredentials, []);
  await api.handleStudioTurn(port, turn, { ...context, requestModelCredentials: async () => null });
  await api.handleStudioTurn(port, turn, context);
  assert.deepEqual(
    events.filter(({ type }) => type === 'error').map(({ code }) => code),
    ['INVALID_REQUEST', 'INVALID_REQUEST', 'UNKNOWN_STUDIO', 'UNKNOWN_TASK', 'NO_MODEL', 'RATE_LIMIT']
  );
  assert.equal(events.at(-1).retryable, true);
  assert.equal(active.size, 0);
});

it('运行中取消立即结束，忽略滞后的回调并释放活跃请求', async () => {
  const started = Promise.withResolvers();
  const delayed = Promise.withResolvers();
  const harness = fixture(async (_, _messages, callbacks) => {
    callbacks.onTextDelta('先到');
    started.resolve(callbacks);
    return delayed.promise;
  });
  const { api, context, port, events, active } = harness;
  const run = api.handleStudioTurn(port, turn, context);
  const late = await started.promise;
  active.get(turn.requestId).abort();
  await run;
  late.onReasoningDelta('迟到思考');
  late.onTextDelta('迟到正文');
  delayed.resolve({ finishReason: 'stop' });
  assert.deepEqual(
    events.map(({ type }) => type),
    ['status', 'status', 'text-delta', 'done']
  );
  assert.deepEqual(events.at(-1), { type: 'done', requestId: turn.requestId, aborted: true });
  assert.equal(active.size, 0);
});

it('同编号重入只交付新请求，旧请求的终止消息不会覆盖新回合', async () => {
  const first = Promise.withResolvers();
  const { api, context, port, events, active } = fixture(async (_, input, callbacks, signal) => {
    if (input.at(-1).content === turn.prompt) {
      first.resolve(signal);
      return new Promise(() => {});
    }
    callbacks.onTextDelta('新结果');
    return { finishReason: 'stop' };
  });
  const initial = api.handleStudioTurn(port, turn, context);
  const priorSignal = await first.promise;
  await api.handleStudioTurn(port, { ...turn, prompt: '新的输入' }, context);
  await initial;
  assert.equal(priorSignal.aborted, true);
  assert.deepEqual(
    events.filter(({ type }) => type === 'done'),
    [{ type: 'done', requestId: turn.requestId }]
  );
  assert.equal(events.find(({ type }) => type === 'turn-result').output.replyText, '新结果');
  assert.equal(active.size, 0);
});

it('凭据尚未返回时可以取消，且不会启动上游模型请求', async () => {
  const lookup = Promise.withResolvers();
  let called = false;
  const { api, port, context, active, events } = fixture(
    async () => {
      called = true;
    },
    {
      context: {
        requestModelCredentials: () => {
          lookup.resolve();
          return new Promise(() => {});
        },
      },
    }
  );
  const pending = api.handleStudioTurn(port, turn, context);
  await lookup.promise;
  active.get(turn.requestId).abort();
  await pending;
  assert.equal(called, false);
  assert.deepEqual(events, [{ type: 'done', requestId: turn.requestId, aborted: true }]);
  assert.equal(active.size, 0);
});
