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
  toolSessionId: 'session-1',
  modelId: null,
  prompt: '这三张图片轮播作为场景的背景',
  history: [],
  context: {
    turnImages: [
      { index: 1, assetId: 'A', role: 'auto' },
      { index: 2, assetId: 'B', role: 'auto' },
      { index: 3, assetId: 'C', role: 'auto' },
    ],
  },
};
const call = (id, name, args) => ({ type: 'function', id, function: { name, arguments: args } });
const reply = (message, finish = 'stop') =>
  Response.json({ choices: [{ message, finish_reason: finish }], usage: { prompt_tokens: 5, completion_tokens: 3 } });
const frame = (delta, finish) =>
  'data: ' + JSON.stringify({ choices: [{ index: 0, delta, finish_reason: finish }] }) + '\n\n';
const sse = (...chunks) =>
  new Response(chunks.join('') + 'data: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } });
const accept = async (calls) => calls.map(({ callId }) => ({ callId, ok: true, summary: '草稿已更新' }));
const run = (session, execute = accept, request = input, signal = new AbortController().signal, callbacks) =>
  session.run(request, profile, signal, execute, callbacks);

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

it('交错分片按索引执行，透传实时思考，并在重开工程时按真实角色恢复历史指代', async (t) => {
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
      frame({ tool_calls: [{ index: 0, function: { name: 'drop_image', arguments: 'Id":"A","fitMode":"cover"}' } }] }),
      frame({}, 'tool_calls')
    ),
    reply({ content: '草稿说明', reasoning_content: 'C' }),
    reply({ content: '第二轮', reasoning_content: 'D' }),
    reply({ content: '重开' })
  );
  const session = createToolSession(musicToolStudio);
  const executed = [];
  const reasoningChunks = [];
  const result = await run(
    session,
    async (calls) => {
      executed.push(...calls);
      return accept(calls);
    },
    input,
    new AbortController().signal,
    { onReasoningDelta: (chunk) => reasoningChunks.push(chunk) }
  );
  assert.deepEqual(executed, [
    { callId: 'first', tool: 'set_backdrop_image', args: { assetId: 'A', fitMode: 'cover' } },
    { callId: 'second', tool: 'set_overlay_fx', args: { enabled: true } },
  ]);
  assert.equal(reasoningChunks.join(''), 'ABC');
  assert.deepEqual(result, { text: '草稿说明', usage: { promptTokens: 5, completionTokens: 3, totalTokens: 8 } });
  assert.deepEqual(
    new Set(requests[0].tools.map((item) => item.function.name)),
    new Set([
      'inspect_stage',
      'set_builtin_stage',
      'set_backdrop_image',
      'set_overlay_fx',
      'set_custom_2d_shader',
      'set_custom_3d_scene',
      'set_storyboard',
      'set_foreground_visibility',
      'set_aspect_ratio',
      'set_stage_params',
      'set_palette',
      'set_post_fx',
      'set_audio_fx',
      'set_lyrics_style',
      'set_cover_overlay',
    ])
  );
  assert.equal(requests[1].messages.at(-3).reasoning_content, 'AB');
  assert.deepEqual(
    requests[1].messages.slice(-2).map((item) => item.tool_call_id),
    ['first', 'second']
  );

  // 同一会话下一轮保留原协议历史
  await run(session, accept, { ...input, requestId: 'turn-2', prompt: '再暗一点' });
  assert.deepEqual(
    requests[2].messages.filter((item) => item.role === 'assistant').map((item) => item.reasoning_content),
    ['AB', 'C']
  );

  // 重置/重开工程时按真实 user/assistant 角色恢复历史，包含附件顺序标签
  session.reset();
  await run(session, accept, {
    ...input,
    history: [
      { role: 'user', content: '[本轮附带图片按选择顺序: 1=A(a.jpg, role=auto)]\n上一轮' },
      { role: 'assistant', content: '已用图 A' },
    ],
  });
  assert.equal(requests[3].messages[1].role, 'user');
  assert.match(requests[3].messages[1].content, /1=A\(a\.jpg, role=auto\)/);
  assert.equal(requests[3].messages[2].role, 'assistant');
  assert.equal(requests[3].messages[2].content, '已用图 A');
});

it('全场景开放正交扁平工具，移除防贼锁，镜头工具仅对 custom-3d 开放', async (t) => {
  const requests = mockModel(
    t,
    reply({ content: '空舞台' }),
    reply({ content: '三维舞台' }),
    reply({ content: '脚本控制相机' })
  );
  const session = createToolSession(musicToolStudio);
  await run(session, accept, { ...input, context: { stage: { mode: null } } });
  await run(session, accept, { ...input, context: { stage: { mode: 'custom-3d' } } });
  await run(session, accept, {
    ...input,
    context: { stage: { mode: 'custom-3d', scene3d: { format: 'program', cameraControl: 'script' } } },
  });

  const schema = Object.fromEntries(requests[0].tools.map(({ function: fn }) => [fn.name, fn.parameters]));
  // 空舞台也开放全部主舞台与时间轴工具（无 allowPresets 隐藏、无空舞台禁 3D/分镜）
  assert.ok(schema.set_builtin_stage);
  assert.ok(schema.set_backdrop_image);
  assert.ok(schema.set_custom_2d_shader);
  assert.ok(schema.set_custom_3d_scene);
  assert.ok(schema.set_storyboard);
  assert.equal(schema.patch_3d_camera, undefined);
  assert.equal(schema.update_backdrop_framing, undefined);
  // 确认防贼字段均已彻底拆除
  assert.equal(schema.set_builtin_stage.properties.replaceCurrentImage, undefined);
  assert.equal(schema.set_custom_2d_shader.properties.replaceCurrentImage, undefined);
  assert.equal(schema.set_custom_3d_scene.properties.replaceCurrentImage, undefined);
  assert.equal(schema.set_backdrop_image.properties.framingRequest, undefined);
  assert.deepEqual(schema.set_builtin_stage.properties.shaderId.enum, MUSIC_DIRECTOR_SHADER_IDS);
  // 确认 set_storyboard 具备 loop、32 段上限与扁平 visual（image / builtin / inherit）
  const board = schema.set_storyboard.properties;
  assert.equal(board.loop.type, 'boolean');
  assert.equal(board.sections.maxItems, 32);
  assert.deepEqual(board.transition.enum, MUSIC_TRANSITION_STYLES);
  assert.deepEqual(board.sections.items.properties.kind.enum, MUSIC_SECTION_KINDS);
  assert.deepEqual(board.sections.items.properties.visual.properties.type.enum, ['image', 'builtin', 'inherit']);
  // 开放程序化 3D 与版本化局部修改字段就绪，旧版动效说明保留
  assert.ok(schema.set_custom_3d_scene.properties.code);
  assert.ok(schema.set_custom_3d_scene.properties.baseRevision);
  assert.ok(schema.set_custom_3d_scene.properties.patch);
  assert.match(schema.set_custom_3d_scene.properties.scene.description, /"swayDeg":5,"swayFreq":0.3/);
  assert.match(schema.set_custom_3d_scene.properties.scene.description, /"riseSpeed":[^}]*"beatBurst":/);
  // custom-3d 宿主控镜模式下开放 patch_3d_camera，脚本控镜模式下隐藏以避免无效操作
  assert.ok(requests[1].tools.some(({ function: fn }) => fn.name === 'patch_3d_camera'));
  assert.ok(!requests[2].tools.some(({ function: fn }) => fn.name === 'patch_3d_camera'));
});

it('同批并行调用中单个参数损坏绝不连坐跳过其余合法工具，并过滤敏感路径与凭据', async (t) => {
  const requests = mockModel(
    t,
    reply(
      {
        tool_calls: [
          call('bad-json', 'inspect_stage', '{broken'),
          call('good-aspect', 'set_aspect_ratio', '{"aspectRatio":"9:16"}'),
          call('unknown-tool', 'not_allowed', '{}'),
        ],
      },
      'tool_calls'
    ),
    reply({ content: '已调整画幅' })
  );
  const executed = [];
  await run(
    createToolSession(musicToolStudio),
    async (calls) => {
      executed.push(...calls);
      return [
        {
          callId: 'good-aspect',
          ok: true,
          summary: '画幅已设为 9:16',
          data: { path: 'privatefile', detail: 'file:/privatefile', aspectRatio: '9:16' },
        },
      ];
    },
    {
      ...input,
      prompt: '改成竖屏 D:\\privatefile.png',
      context: { nested: { apiKey: 'privatekey', dataUrl: 'data:privatefile' } },
    }
  );
  // 尽管第一项 JSON 解析失败，第二项合法工具依然被执行
  assert.deepEqual(executed, [{ callId: 'good-aspect', tool: 'set_aspect_ratio', args: { aspectRatio: '9:16' } }]);
  const toolResults = requests[1].messages.slice(-3).map((m) => JSON.parse(m.content));
  assert.deepEqual(
    toolResults.map((r) => r.ok),
    [false, true, false]
  );
  assert.doesNotMatch(JSON.stringify(requests), /privatefile|privatekey|fixture-token/);
});

it('截断、缺失完成标记、无编号或重复编号都不会执行写操作', async (t) => {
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

it('明确拒绝 tools 返回 TOOLS_UNSUPPORTED，执行中再次拒绝返回 NETWORK_ERROR 且不泄露密钥', async (t) => {
  const failure = (error, status = 400) => Response.json({ error }, { status });
  const unsupported = { param: 'tools', code: 'unsupported_parameter', message: 'fixture-token' };
  mockModel(
    t,
    failure(unsupported),
    failure('model does not support tools'),
    failure({ message: 'invalid arguments: fixture-token' }),
    failure(unsupported, 401),
    reply({ tool_calls: [call('i', 'inspect_stage', '{}')] }, 'tool_calls'),
    failure(unsupported)
  );
  const session = createToolSession(musicToolStudio);
  await assert.rejects(run(session), (err) => err instanceof ToolUnsupportedError && err.code === 'TOOLS_UNSUPPORTED');
  await assert.rejects(run(session), (err) => err instanceof ToolUnsupportedError && err.code === 'TOOLS_UNSUPPORTED');
  for (const code of ['NETWORK_ERROR', 'AUTH_ERROR', 'NETWORK_ERROR']) {
    await assert.rejects(
      run(session),
      (error) =>
        error.code === code && !(error instanceof ToolUnsupportedError) && !error.message.includes('fixture-token')
    );
  }
});

it('完全相同的连续失败触发换方案提醒，不同参数不误触发，触顶抛出 BUDGET_EXCEEDED', async (t) => {
  const requests = mockModel(
    t,
    ...Array.from({ length: 14 }, (_, i) =>
      reply({ tool_calls: [call('id' + i, 'inspect_stage', '{}')] }, 'tool_calls')
    )
  );
  const session = createToolSession(musicToolStudio);
  await assert.rejects(
    run(session, async ([{ callId }]) => [{ callId, ok: false, summary: '失败', error: '固定错误' }]),
    { code: 'BUDGET_EXCEEDED' }
  );
  assert.equal(requests.length, 6);
  assert.match(requests[2].messages.at(-1).content, /完全相同的调用已连续失败/);
  // 步数上限为 8 步，同样抛出 BUDGET_EXCEEDED
  await assert.rejects(run(session), { code: 'BUDGET_EXCEEDED' });
  assert.equal(requests.length, 14);
});

it('启用底座联网工具时自动注入 web_search，支持与舞台工具混跑分流并限制单轮最多 3 次', async (t) => {
  const requests = mockModel(
    t,
    reply(
      {
        tool_calls: [
          call('w1', 'web_search', '{"query":"aespa LEMONADE","scope":"music"}'),
          call('s1', 'inspect_stage', '{"parts":["lyrics"]}'),
        ],
      },
      'tool_calls'
    ),
    reply(
      {
        tool_calls: [
          call('w2', 'web_search', '{"query":"q2"}'),
          call('w3', 'web_search', '{"query":"q3"}'),
          call('w4', 'web_search', '{"query":"q4"}'),
        ],
      },
      'tool_calls'
    ),
    reply({ content: '已结合歌词与曲风资料完成分析。' })
  );

  const studioExecuted = [];
  const searchQueries = [];
  const traceEvents = [];
  const session = createToolSession(musicToolStudio);

  const result = await run(
    session,
    async (calls) => {
      studioExecuted.push(...calls);
      return calls.map(({ callId }) => ({ callId, ok: true, summary: '已读取歌词', data: { lyrics: ['[00:10] test'] } }));
    },
    input,
    new AbortController().signal,
    {
      onToolTrace: (event) => traceEvents.push(event),
      webSearch: async (query, scope) => {
        searchQueries.push({ query, scope });
        return {
          ok: true,
          summary: `「${query}」命中 2 条（iTunes / 维基百科）`,
          data: { query, scope, untrustedReference: true, results: [{ title: 'LEMONADE', snippet: 'K-Pop', source: 'itunes.apple.com' }] },
        };
      },
    }
  );

  assert.equal(result.text, '已结合歌词与曲风资料完成分析。');
  assert.ok(requests[0].tools.some((item) => item.function.name === 'web_search'));
  // 混跑时舞台执行器只收到 inspect_stage，不收到 web_search
  assert.deepEqual(
    studioExecuted.map((c) => c.tool),
    ['inspect_stage']
  );
  // 第 4 次 web_search 被上限拦截，真实检索只发生 3 次
  assert.equal(searchQueries.length, 3);
  assert.deepEqual(searchQueries[0], { query: 'aespa LEMONADE', scope: 'music' });
  assert.ok(traceEvents.some((e) => e.callId === 'w1' && e.status === 'running'));
  assert.ok(traceEvents.some((e) => e.callId === 'w1' && e.status === 'skipped'));
  assert.ok(traceEvents.some((e) => e.callId === 'w4' && e.status === 'rejected'));
  // 送回模型的 tool_call_id 顺序严格对齐原调用顺序
  assert.deepEqual(
    requests[1].messages.slice(-2).map((m) => m.tool_call_id),
    ['w1', 's1']
  );
});
