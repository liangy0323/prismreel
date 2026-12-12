import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { it } from 'node:test';

const require = createRequire(import.meta.url);
const { StudioDirectorRegistry } = require('../../dist/agent/modules/studio-registry.js');
const { createToolChannel } = require('../../dist/agent/modules/tool-channel.js');
const { createToolSession } = require('../../dist/agent/modules/tool-session.js');
const { createTurnOrchestrator } = require('../../dist/agent/modules/turn-orchestrator.js');
const { musicToolStudio } = require('../../dist/agent/studios/music-visual/tool-studio.js');

const calls = () => {
  const tool_calls = ['inspect_stage', 'set_backdrop_image'].map((name, index) => ({
    index,
    id: 'call-' + index,
    type: 'function',
    function: { name, arguments: index ? '{"assetId":"img"}' : '{}' },
  }));
  const event = {
    choices: [{ delta: { reasoning_content: 'private-step', tool_calls }, finish_reason: 'tool_calls' }],
  };
  return new Response('data: ' + JSON.stringify(event) + '\n\ndata: [DONE]\n\n', {
    headers: { 'content-type': 'text/event-stream' },
  });
};
const answer = () =>
  Response.json({
    choices: [{ message: { content: '回复', reasoning_content: 'private-final' }, finish_reason: 'stop' }],
  });
const unsupported = () => Response.json({ error: { code: 'unsupported_parameter', param: 'tools' } }, { status: 400 });

/**
 * 走完整编排器、工具会话与协议解析器，仅模拟远端 HTTP 和制作台端口。
 */
const fixture = (t, ...responses) => {
  const { studioId } = musicToolStudio;
  const registry = new StudioDirectorRegistry();
  registry.registerStudio({ studioId, displayName: '测试' });
  const toolChannel = createToolChannel(studioId, () => createToolSession(musicToolStudio));
  const api = createTurnOrchestrator({ registry, toolChannel });
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (_url, { body }) => {
    requests.push(JSON.parse(body));
    return responses.shift();
  });
  t.after(() => toolChannel.close());
  const model = {
    id: 'p',
    name: '测试模型',
    baseUrl: 'https://model.invalid',
    provider: 'deepseek',
    modelId: 'm',
    apiKey: 'private-key',
  };
  let seq = 0;
  const run = async (toolSessionId = 'one', onCalls = ({ reply }) => reply()) => {
    const requestId = 'turn-' + ++seq;
    const events = [];
    const controller = new AbortController();
    const port = {
      postMessage(event) {
        events.push(event);
        if (event.type !== 'tool-call-request') return;
        const results = event.calls.map(({ callId }) => ({ callId, ok: true, summary: '已试改' }));
        onCalls({
          controller,
          results,
          reply: (rows = results, id = requestId) => toolChannel.receive(id, rows),
        });
      },
    };
    const request = {
      type: 'studio-turn',
      studioId,
      toolSessionId,
      requestId,
      prompt: '设为背景',
      history: [],
      modelId: null,
    };
    await api.handleStudioTurn(port, request, {
      requestModelCredentials: async () => model,
      startRequest: () => controller,
      isCurrentRequest: (id, current) => id === requestId && current === controller,
      finishRequest: () => {},
    });
    assert.doesNotMatch(JSON.stringify(events), /private-/);
    return events;
  };
  return { run, requests, model, close: toolChannel.close };
};

it('工具回包严格关联请求与调用顺序，旧编号被忽略，错误顺序不续接', async (t) => {
  const { run, requests } = fixture(t, calls(), answer(), calls());
  const ok = await run('one', ({ reply }) => {
    reply([], 'stale-turn');
    reply();
  });
  assert.deepEqual(
    ok.map(({ type }) => type),
    ['status', 'status', 'tool-call-request', 'status', 'status', 'turn-result', 'done']
  );
  assert.deepEqual(
    ok.find((item) => item.type === 'tool-call-request').calls.map(({ tool }) => tool),
    ['inspect_stage', 'set_backdrop_image']
  );
  assert.deepEqual(
    requests[1].messages.slice(-2).map((m) => m.tool_call_id),
    ['call-0', 'call-1']
  );
  assert.equal(ok.at(-2).output.replyText, '回复');
  assert.doesNotMatch(JSON.stringify(ok), /private-step|private-final/);
  const wrong = await run('one', ({ reply, results }) => reply(results.reverse()));
  assert.equal(wrong.at(-1).code, 'INVALID_REQUEST');
  assert.equal(requests.length, 3);
});

it('跨模型、切工程与关闭会话时清除原生协议历史，旧工程的迟到关闭不干扰当前会话', async (t) => {
  const { run, requests, model, close } = fixture(t, ...Array.from({ length: 6 }, answer));
  await run();
  await run();
  model.modelId = 'changed';
  await run();
  await run('two');
  close('one');
  await run('two');
  close('two');
  await run('two');
  assert.deepEqual(
    requests.map(({ messages }) => messages.some((m) => m.reasoning_content === 'private-final')),
    [false, true, false, false, true, false]
  );
});

it('等待工具时取消、断线或超时都能清理挂起请求，迟到回包不触发继续写入', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { run, requests, close } = fixture(t, calls(), calls(), calls(), answer());
  for (const stop of [(controller) => controller.abort(), () => close(), () => t.mock.timers.tick(30_001)]) {
    const events = await run('one', ({ controller, reply }) => {
      stop(controller);
      reply();
    });
    const end = events.at(-1);
    if (requests.length === 3) assert.equal(end.code, 'TIMEOUT');
    else assert.equal(end.aborted, true);
    assert.ok(!events.some((event) => event.type === 'turn-result'));
  }
  assert.equal((await run()).at(-1).type, 'done');
  assert.equal(requests.length, 4);
  assert.equal(requests.at(-1).messages.length, 2);
});

it('非聊天协议提前拒绝，模型首次拒绝工具可降级，派发后失败不能降级重放', async (t) => {
  const { run, requests, model } = fixture(t, unsupported(), calls(), unsupported());
  model.provider = 'anthropic';
  assert.equal((await run()).at(-1).code, 'TOOLS_UNSUPPORTED');
  assert.equal(requests.length, 0);
  model.provider = 'openai-compatible';
  assert.equal((await run()).at(-1).code, 'TOOLS_UNSUPPORTED');
  assert.equal((await run()).at(-1).code, 'NETWORK_ERROR');
  assert.equal(requests.length, 3);
});
