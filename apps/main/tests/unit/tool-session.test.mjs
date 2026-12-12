import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { it } from 'node:test';

const require = createRequire(import.meta.url);
const { createToolSession, ToolUnsupportedError } = require('../../dist/agent/modules/tool-session.js');
const { musicToolStudio } = require('../../dist/agent/studios/music-visual/tool-studio.js');
const { MUSIC_DIRECTOR_SHADER_IDS, MUSIC_SECTION_KINDS, MUSIC_TRANSITION_STYLES } = require('@prismreel/shared');

const profile = {
  provider: 'deepseek',
  baseUrl: 'https://model.invalid/v1',
  modelId: 'fake-model',
  apiKey: 'fixture-token',
};
const input = {
  type: 'studio-turn',
  requestId: 'turn-1',
  studioId: 'music-visual',
  prompt: '这张图片做背景，加一点光效',
  history: [],
  context: { turnImages: [{ assetId: 'A', role: 'auto' }] },
};
const call = (id, name, args) => ({ type: 'function', id, function: { name, arguments: args } });
const reply = (message, finish = 'stop') =>
  Response.json({ choices: [{ message, finish_reason: finish }], usage: { prompt_tokens: 5, completion_tokens: 3 } });
const frame = (delta, finish) =>
  'data: ' + JSON.stringify({ choices: [{ index: 0, delta, finish_reason: finish }] }) + '\n\n';
const sse = (...chunks) =>
  new Response(chunks.join('') + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
const accept = async (calls) => calls.map(({ callId }) => ({ callId, ok: true, summary: '草稿已更新' }));
const run = (session, execute = accept, request = input, signal = new AbortController().signal) =>
  session.run(request, profile, signal, execute);

/**
 * 每个用例只消费预置响应，不读取模型配置，不发送网络请求。
 */
const mockModel = (t, ...replies) => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (_url, { body }) => {
    requests.push(JSON.parse(body));
    const response = replies.shift();
    assert.ok(response, '模型请求次数超出预期');
    return response;
  });
  return requests;
};

it('交错分片按索引执行，回传原编号和协议历史，下一轮与重开工程分别处理', async (t) => {
  const requests = mockModel(
    t,
    sse(
      frame({
        reasoning_content: 'A',
        content: '中间说明',
        tool_calls: [{ index: 0, ...call('first', 'set_back', '{"asset') }],
      }),
      frame({
        reasoning_content: 'B',
        tool_calls: [{ index: 1, ...call('second', 'set_overlay_fx', '{"enabled":true}') }],
      }),
      frame({ tool_calls: [{ index: 0, function: { name: 'drop_image', arguments: 'Id":"A"}' } }] }),
      frame({}, 'tool_calls')
    ),
    reply({ content: '草稿说明', reasoning_content: 'C' }),
    reply({ content: '第二轮', reasoning_content: 'D' }),
    reply({ content: '重开' })
  );
  const session = createToolSession(musicToolStudio);
  const executed = [];
  const result = await run(session, async (calls) => {
    executed.push(...calls);
    return accept(calls);
  });
  assert.deepEqual(executed, [
    { callId: 'first', tool: 'set_backdrop_image', args: { assetId: 'A' } },
    { callId: 'second', tool: 'set_overlay_fx', args: { enabled: true } },
  ]);
  assert.deepEqual(result, { text: '草稿说明', usage: { promptTokens: 5, completionTokens: 3, totalTokens: 8 } });
  assert.deepEqual(
    new Set(requests[0].tools.map((item) => item.function.name)),
    new Set([
      'inspect_stage',
      'set_backdrop_image',
      'update_backdrop_framing',
      'set_overlay_fx',
      'create_2d_shader_stage',
      'set_foreground_visibility',
      'set_aspect_ratio',
      'set_stage_params',
      'set_palette',
      'set_post_fx',
      'set_audio_fx',
      'set_lyrics_style',
      'set_cover_overlay',
      'set_storyboard',
      'set_custom_3d_scene',
    ])
  );
  assert.equal(requests[1].messages.at(-3).reasoning_content, 'AB');
  assert.deepEqual(
    requests[1].messages.slice(-2).map((item) => item.tool_call_id),
    ['first', 'second']
  );
  const next = {
    ...input,
    requestId: 'turn-2',
    prompt: '再缩小一点',
    context: { stage: { mode: 'image-backdrop', backdrop: { assetId: 'A' } } },
  };
  await run(session, accept, next);
  assert.ok(requests[2].tools.some((item) => item.function.name === 'update_backdrop_framing'));
  assert.deepEqual(
    requests[2].messages.filter((item) => item.role === 'assistant').map((item) => item.reasoning_content),
    ['AB', 'C']
  );
  session.reset();
  await run(session, accept, {
    ...input,
    history: [
      { role: 'user', content: '上一轮' },
      { role: 'assistant', content: '已用图 A' },
    ],
  });
  assert.ok(JSON.stringify(requests[3]).includes('已用图 A'));
  assert.equal(
    requests[3].messages.some((item) => item.role === 'tool' || item.role === 'assistant'),
    false
  );
});

it('空舞台可单独隐藏前景，镜头工具只对自定义三维舞台开放', async (t) => {
  const requests = mockModel(
    t,
    reply({ tool_calls: [call('hide', 'set_foreground_visibility', '{"progress":false}')] }, 'tool_calls'),
    reply({ content: '完成' }),
    reply({ content: '已读取' }),
    reply({ content: '已读取' })
  );
  const session = createToolSession(musicToolStudio);
  const invoke = (mode) =>
    run(
      session,
      async (calls) => {
        assert.deepEqual(calls, [{ callId: 'hide', tool: 'set_foreground_visibility', args: { progress: false } }]);
        return accept(calls);
      },
      { ...input, prompt: '去掉进度条', context: { stage: { mode } } }
    );
  await invoke(null);
  const schema = Object.fromEntries(requests[0].tools.map(({ function: fn }) => [fn.name, fn.parameters]));
  const visibility = schema.set_foreground_visibility;
  assert.deepEqual(Object.keys(visibility.properties), [
    'progress',
    'title',
    'cover',
    'lyrics',
    'watermark',
    'spatialRail',
    'spectrum',
  ]);
  assert.ok(Object.values(visibility.properties).every(({ type }) => type === 'boolean'));
  assert.deepEqual(visibility.required, []);
  assert.equal(visibility.minProperties, 1);
  assert.equal(visibility.additionalProperties, false);
  const parts = schema.inspect_stage.properties.parts.items.enum;
  assert.ok(['shader', 'foreground', 'controls', 'scene3d', 'storyboard'].every((part) => parts.includes(part)));
  assert.equal(schema.patch_3d_camera, undefined);
  assert.equal(schema.set_storyboard, undefined);
  assert.equal(schema.set_custom_3d_scene, undefined);
  assert.equal(schema.set_shader, undefined);
  await invoke('vinyl-turntable-3d');
  await invoke('custom-3d');
  const camera = (request) => request.tools.find(({ function: fn }) => fn.name === 'patch_3d_camera');
  assert.equal(camera(requests[2]), undefined);
  assert.ok(camera(requests[3]));
});

it('有舞台时提供分镜与三维场景对象，仅明确允许的工程可以切换内置舞台', async (t) => {
  const scene = { nodes: [{ kind: 'box', id: 'main', geometry: { size: [1, 2, 1] } }] };
  const requests = mockModel(
    t,
    reply({ tool_calls: [call('denied', 'set_shader', '{"shaderId":"prism-aurora"}')] }, 'tool_calls'),
    reply({ tool_calls: [call('build', 'set_custom_3d_scene', JSON.stringify({ scene }))] }, 'tool_calls'),
    reply({ content: '完成' }),
    reply({ content: '已读取' })
  );
  const executed = [];
  const invoke = (allowPresets) =>
    run(
      createToolSession(musicToolStudio),
      async (calls) => {
        executed.push(...calls);
        return accept(calls);
      },
      { ...input, context: { stage: { mode: 'prism-aurora' }, turnImages: [], allowPresets } }
    );
  await invoke('true');
  await invoke(true);
  assert.deepEqual(executed, [{ callId: 'build', tool: 'set_custom_3d_scene', args: { scene } }]);
  const params = (request, name) => request.tools.find(({ function: fn }) => fn.name === name)?.function.parameters;
  assert.equal(params(requests[0], 'set_shader'), undefined);
  const preset = params(requests[3], 'set_shader');
  assert.deepEqual(preset.required, ['shaderId']);
  assert.deepEqual(preset.properties.shaderId.enum, MUSIC_DIRECTOR_SHADER_IDS);
  assert.equal(preset.properties.replaceCurrentImage.type, 'boolean');
  const three = params(requests[0], 'set_custom_3d_scene');
  assert.deepEqual(three.required, ['scene']);
  assert.equal(three.properties.scene.type, 'object');
  assert.equal(three.properties.replaceCurrentImage.type, 'boolean');
  assert.match(three.properties.scene.description, /envPreset.*orbitSpeed/);
  assert.doesNotMatch(three.properties.scene.description, /key=scene/);
  const { sections, transition } = params(requests[0], 'set_storyboard').properties;
  assert.equal(sections.maxItems, 16);
  assert.deepEqual(transition.enum, MUSIC_TRANSITION_STYLES);
  assert.deepEqual(sections.items.properties.kind.enum, MUSIC_SECTION_KINDS);
  assert.deepEqual(Object.keys(sections.items.properties.patch.properties), ['intensity', 'speed']);
});

it('只将已注册的完整调用交给渲染端，错误可在同轮修复，工具观察和用户数据均过滤私有字段', async (t) => {
  const requests = mockModel(
    t,
    reply({ tool_calls: [call('1', 'inspect_stage', '{'), call('2', 'not_allowed', '{}')] }, 'tool_calls'),
    reply({ tool_calls: [call('3', 'inspect_stage', '{"assetId":"A"}')] }, 'tool_calls'),
    reply({ content: '取色成功' })
  );
  const seen = [];
  await run(
    createToolSession(musicToolStudio),
    async (calls) => {
      seen.push(...calls);
      return [
        {
          callId: '3',
          ok: true,
          summary: '配色',
          data: { palette: '#0bd', path: 'privatefile', detail: 'file:/privatefile' },
        },
      ];
    },
    {
      ...input,
      prompt: '取色 D:\\privatefile.png',
      context: { nested: { apiKey: 'privatekey', dataUrl: 'data:privatefile', fileName: 'blob:privatefile' } },
      history: [
        { role: 'user', content: '上一轮 /tmp/privatefile' },
        { role: 'assistant', content: '已使用' },
      ],
    }
  );
  assert.deepEqual(
    seen.map((item) => item.callId),
    ['3']
  );
  assert.deepEqual(
    requests[1].messages.slice(-2).map((item) => JSON.parse(item.content).ok),
    [false, false]
  );
  assert.match(requests[2].messages.at(-1).content, /#0bd/);
  assert.doesNotMatch(JSON.stringify(requests), /privatefile|privatekey|fixture-token/);
});

it('截断、缺失完成标记或调用编号、重复编号都不会执行写操作', async (t) => {
  const one = call('1', 'set_backdrop_image', '{"assetId":"A"}');
  mockModel(
    t,
    reply({ tool_calls: [one] }, 'length'),
    sse(frame({ tool_calls: [one] })),
    reply({ tool_calls: [{ ...one, id: undefined }] }, 'tool_calls'),
    reply({ tool_calls: [one, one] }, 'tool_calls')
  );
  let count = 0;
  for (let n = 0; n < 4; n++) {
    await assert.rejects(
      run(createToolSession(musicToolStudio), async () => {
        count++;
        return [];
      }),
      { code: 'NETWORK_ERROR' }
    );
  }
  assert.equal(count, 0);
});

it('仅明确拒绝 tools 的首次请求可降级，普通 400、鉴权和工具执行后的拒绝不能重跑', async (t) => {
  const failure = (error, status = 400) => Response.json({ error }, { status });
  const unsupported = { param: 'tools', code: 'unsupported_parameter', message: 'fixture-token' };
  mockModel(
    t,
    failure(unsupported),
    failure({ message: 'invalid arguments: fixture-token' }),
    failure(unsupported, 401),
    reply({ tool_calls: [call('i', 'inspect_stage', '{}')] }, 'tool_calls'),
    failure(unsupported)
  );
  const session = createToolSession(musicToolStudio);
  await assert.rejects(run(session), ToolUnsupportedError);
  for (const code of ['NETWORK_ERROR', 'AUTH_ERROR', 'NETWORK_ERROR']) {
    await assert.rejects(
      run(session),
      (error) =>
        error.code === code && !(error instanceof ToolUnsupportedError) && !error.message.includes('fixture-token')
    );
  }
});

it('工具回复编号错误或取消后到达时不发起下一次请求，过期结果不能污染新会话', async (t) => {
  const inspect = () => reply({ tool_calls: [call('i', 'inspect_stage', '{}')] }, 'tool_calls');
  const requests = mockModel(t, inspect(), inspect(), reply({ content: '正常' }));
  const session = createToolSession(musicToolStudio);
  await assert.rejects(
    run(session, async () => [{ callId: 'other', ok: true, summary: '' }]),
    { code: 'INVALID_REQUEST' }
  );
  const controller = new AbortController();
  await assert.rejects(
    run(
      session,
      async (calls) => {
        controller.abort();
        return accept(calls);
      },
      input,
      controller.signal
    ),
    { code: 'ABORTED' }
  );
  await run(session);
  assert.equal(requests.length, 3);
  assert.equal(requests[2].messages.length, 2);
});

it('重复工具失败与模型步数分别有界，触顶后不会再调用模型总结', async (t) => {
  const requests = mockModel(
    t,
    ...Array.from({ length: 10 }, (_, i) =>
      reply({ tool_calls: [call('id' + i, 'inspect_stage', '{}')] }, 'tool_calls')
    )
  );
  const session = createToolSession(musicToolStudio);
  await assert.rejects(
    run(session, async ([{ callId }]) => [{ callId, ok: false, summary: '失败' }]),
    { code: 'INVALID_REQUEST' }
  );
  assert.equal(requests.length, 4);
  assert.match(requests[2].messages.at(-1).content, /换方案/);
  await assert.rejects(run(session), { code: 'INVALID_REQUEST' });
  assert.equal(requests.length, 10);
});

it('无参数查询兼容空字符串、重复标识分片与首请求暂时失败，不重放工具', async (t) => {
  const requests = mockModel(
    t,
    new Response('', { status: 503 }),
    sse(
      frame({ tool_calls: [{ index: 0, ...call('read', 'inspect_stage', '') }] }),
      frame({ tool_calls: [{ index: 0, ...call('read', 'inspect_stage', '') }] }, 'tool_calls')
    ),
    reply({ content: '' }),
    reply({ content: '完成' })
  );
  const session = createToolSession(musicToolStudio);
  let count = 0;
  await run(session, async (calls) => {
    count++;
    assert.deepEqual(calls, [{ callId: 'read', tool: 'inspect_stage', args: {} }]);
    return accept(calls);
  });
  await run(session);
  assert.equal(count, 1);
  assert.equal(requests.length, 4);
  assert.equal(requests[3].messages.at(-2).content, '');
});
