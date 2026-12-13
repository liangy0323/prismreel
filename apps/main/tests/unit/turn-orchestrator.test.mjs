import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { it } from 'node:test';

const require = createRequire(import.meta.url);
const { StudioDirectorRegistry } = require('../../dist/agent/modules/studio-registry.js');
const { createToolChannel } = require('../../dist/agent/modules/tool-channel.js');
const { createTurnOrchestrator } = require('../../dist/agent/modules/turn-orchestrator.js');

const createContext = (credentials) => {
  const active = new Map();
  return {
    requestModelCredentials: async () => credentials,
    startRequest: (requestId) => {
      const controller = new AbortController();
      active.set(requestId, controller);
      return controller;
    },
    finishRequest: (requestId, controller) => {
      if (active.get(requestId) === controller) active.delete(requestId);
    },
    isCurrentRequest: (requestId, controller) => active.get(requestId) === controller,
  };
};

it('编排器校验请求、解析凭据并路由至已注册工坊，缺失工坊或模型返回清晰错误码', async () => {
  const registry = new StudioDirectorRegistry();
  registry.registerStudio({
    studioId: 'demo-studio',
    displayName: '示例工坊',
    instructions: '测试',
    tools: [{ name: 'ping_tool', description: '测试', parameters: { type: 'object', properties: {} } }],
  });
  const toolChannel = createToolChannel((id) => {
    if (id !== 'demo-studio') return undefined;
    return {
      reset() {},
      async run(request) {
        return { text: '完成：' + request.prompt, usage: { promptTokens: 3, completionTokens: 2, totalTokens: 5 } };
      },
    };
  });
  const orchestrator = createTurnOrchestrator({ registry, toolChannel });
  const credentials = {
    id: 'm1',
    name: 'DemoModel',
    provider: 'deepseek',
    baseUrl: 'https://model.invalid',
    modelId: 'm',
    apiKey: 'secret',
  };

  const run = async (payload, creds = credentials) => {
    const events = [];
    await orchestrator.handleStudioTurn({ postMessage: (msg) => events.push(msg) }, payload, createContext(creds));
    return events;
  };

  // 非法请求
  const bad = await run({ type: 'studio-turn', requestId: 'r0' });
  assert.equal(bad[0].code, 'INVALID_REQUEST');

  // 未注册工坊
  const unknown = await run({
    type: 'studio-turn',
    requestId: 'r1',
    studioId: 'missing',
    toolSessionId: 's1',
    modelId: null,
    prompt: '你好',
    history: [],
  });
  assert.equal(unknown[0].code, 'UNKNOWN_STUDIO');

  // 未配置模型
  const noModel = await run(
    {
      type: 'studio-turn',
      requestId: 'r2',
      studioId: 'demo-studio',
      toolSessionId: 's1',
      modelId: null,
      prompt: '你好',
      history: [],
    },
    null
  );
  assert.equal(noModel[0].code, 'NO_MODEL');

  // 正常完成
  const ok = await run({
    type: 'studio-turn',
    requestId: 'r3',
    studioId: 'demo-studio',
    toolSessionId: 's1',
    modelId: null,
    prompt: '做三图轮播',
    history: [],
  });
  assert.equal(ok.at(-2).type, 'turn-result');
  assert.equal(ok.at(-2).output.replyText, '完成：做三图轮播');
  assert.equal(ok.at(-1).type, 'done');
});
