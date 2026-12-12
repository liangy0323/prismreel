import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { it } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

const require = createRequire(import.meta.url);
const { MODEL_PROVIDER_PRESETS } = require('@prismreel/shared');
const { streamLlmCompletion, LlmStreamError } = require('../../dist/agent/modules/llm-stream.js');
const { buildLlmRequest, normalizeModelEvent } = require('../../dist/agent/modules/llm-provider.js');

const request = async (handle, verify) => {
  const server = createServer((incoming, outgoing) => {
    void handle(incoming, outgoing);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    await verify('http://127.0.0.1:' + server.address().port);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
};

const baseMessages = [
  { role: 'system', content: '角色' },
  { role: 'user', content: '开始' },
];
const generate = (baseUrl, options = {}) =>
  streamLlmCompletion(
    { baseUrl, modelId: 'mock-model', provider: options.provider ?? 'openai-compatible', apiKey: 'fixture-token' },
    baseMessages,
    options.callbacks ?? { onTextDelta: () => {} },
    options.signal ?? new AbortController().signal,
    options.transport
  );

const sse = (res) => {
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  return res;
};
const frame = (value) => 'data: ' + JSON.stringify(value) + '\r\n\r\n';
const readRequest = async (req) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  return JSON.parse(body);
};
const normalizeError = (code) => (error) => error instanceof LlmStreamError && error.code === code;

it('只向 OpenAI 官方端点发送官方用量和 Token 上限参数', () => {
  const profile = {
    provider: 'openai',
    modelId: 'mock-model',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: 'fixture-token',
  };
  const official = buildLlmRequest(profile, baseMessages, { maxTokens: 120 });
  const compatible = buildLlmRequest({ ...profile, baseUrl: 'http://127.0.0.1:10000/v1' }, baseMessages, {
    maxTokens: 120,
  });
  assert.deepEqual(official.body.stream_options, { include_usage: true });
  assert.equal(official.body.max_completion_tokens, 120);
  assert.equal('stream_options' in compatible.body, false);
  assert.equal('max_completion_tokens' in compatible.body, false);
  assert.equal(compatible.body.max_tokens, 120);
});

it('Ollama 缺省采样参数时不发空选项，Anthropic 空增量不产生正文或思考', () => {
  const native = buildLlmRequest({ provider: 'ollama', baseUrl: 'http://127.0.0.1:11434' }, baseMessages, {});
  assert.equal(Object.hasOwn(native.body, 'options'), false);
  const heartbeat = normalizeModelEvent('anthropic', { type: 'ping' });
  assert.equal(heartbeat.text, undefined);
  assert.equal(heartbeat.reasoning, undefined);
});

it('Kimi、GLM、MiniMax 与 Gemini 使用通用 OpenAI 兼容请求和鉴权', () => {
  for (const provider of ['kimi', 'glm', 'minimax', 'gemini']) {
    const preset = MODEL_PROVIDER_PRESETS.find(({ id }) => id === provider);
    assert.ok(preset);
    const config = {
      provider,
      baseUrl: preset.defaultBaseUrl,
      modelId: preset.defaultModelId,
      apiKey: 'fixture-token',
    };
    const request = buildLlmRequest(config, baseMessages, { maxTokens: 120 });
    const compatible = buildLlmRequest({ ...config, provider: 'openai-compatible' }, baseMessages, { maxTokens: 120 });
    assert.deepEqual(request, compatible);
    assert.match(request.endpoint.pathname, /\/chat\/completions$/);
    assert.equal(request.headers.Authorization, 'Bearer fixture-token');
    assert.equal(request.body.model, preset.defaultModelId);
    assert.equal(request.body.max_tokens, 120);
  }
});

it('OpenAI 兼容 SSE 同时处理 UTF-8、多行数据、思考、用量和长度结束原因', async () => {
  const received = {};
  await request(
    async (req, res) => {
      received.url = req.url;
      received.auth = req.headers.authorization;
      received.body = await readRequest(req);
      const first = Buffer.from(
        ': keepalive\r\n\r\ndata: {"choices":[\r\ndata: {"delta":{"reasoning_content":"推理","content":"<thi"}}]}\r\n\r\n'
      );
      sse(res).write(first.subarray(0, first.indexOf(Buffer.from('推')) + 1));
      await delay(5);
      res.write(first.subarray(first.indexOf(Buffer.from('推')) + 1));
      res.write(frame({ choices: [{ delta: { content: 'nk>隐藏</THINK>正文' } }] }));
      res.write(frame({ choices: [{ delta: {}, finish_reason: 'length' }] }));
      res.end(
        frame({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 } }) +
          'data: [DONE]\n\n'
      );
    },
    async (base) => {
      const chunks = [];
      const reasons = [];
      const result = await generate(base + '/v1?route=demo', {
        callbacks: { onTextDelta: (text) => chunks.push(text), onReasoningDelta: (text) => reasons.push(text) },
        transport: { temperature: 0.3, maxTokens: 100 },
      });
      assert.deepEqual(result, {
        text: '正文',
        reasoning: '推理隐藏',
        finishReason: 'length',
        usage: { promptTokens: 10, completionTokens: 4, totalTokens: 14 },
      });
      assert.equal(chunks.join(''), '正文');
      assert.equal(reasons.join(''), '推理隐藏');
      assert.equal(received.url, '/v1/chat/completions?route=demo');
      assert.equal(received.auth, 'Bearer fixture-token');
      assert.equal(received.body.max_tokens, 100);
      assert.equal(received.body.temperature, 0.3);
      assert.equal('stream_options' in received.body, false);
    }
  );
});

it('Anthropic 原生 SSE 合并开始和结束用量，区分正文与原生思考', async () => {
  const received = {};
  await request(
    async (req, res) => {
      received.url = req.url;
      received.key = req.headers['x-api-key'];
      received.body = await readRequest(req);
      sse(res).end(
        [
          { type: 'message_start', message: { usage: { input_tokens: 11, output_tokens: 1 } } },
          { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: '思考' } },
          { type: 'content_block_delta', delta: { type: 'text_delta', text: '回复' } },
          { type: 'message_delta', delta: { stop_reason: 'max_tokens' }, usage: { output_tokens: 5 } },
          { type: 'message_stop' },
        ]
          .map((event) => 'event: ' + event.type + '\n' + frame(event))
          .join('')
      );
    },
    async (base) => {
      const result = await generate(base + '/v1/messages', { provider: 'anthropic' });
      assert.deepEqual(result, {
        text: '回复',
        reasoning: '思考',
        finishReason: 'length',
        usage: { promptTokens: 11, completionTokens: 5, totalTokens: 16 },
      });
      assert.equal(received.url, '/v1/messages');
      assert.equal(received.key, 'fixture-token');
      assert.equal(received.body.system, '角色');
      assert.deepEqual(received.body.messages, [baseMessages[1]]);
    }
  );
});

it('显式 Responses 地址发送 input 和 max_output_tokens，流式返回正文、推理摘要与用量', async () => {
  await request(
    async (req, res) => {
      const body = await readRequest(req);
      assert.equal(req.url, '/v1/responses');
      assert.deepEqual(body.input, baseMessages);
      assert.equal(body.max_output_tokens, 150);
      assert.equal(body.store, false);
      sse(res).end(
        [
          { type: 'response.reasoning_summary_text.delta', delta: '推理' },
          { type: 'response.output_text.delta', delta: '文字' },
          {
            type: 'response.completed',
            response: { status: 'completed', usage: { input_tokens: 8, output_tokens: 2, total_tokens: 10 } },
          },
        ]
          .map(frame)
          .join('')
      );
    },
    async (base) => {
      assert.deepEqual(await generate(base + '/v1/responses', { transport: { maxTokens: 150 } }), {
        text: '文字',
        reasoning: '推理',
        finishReason: 'stop',
        usage: { promptTokens: 8, completionTokens: 2, totalTokens: 10 },
      });
    }
  );
});

it('流式 HTTP 正常 EOF 但缺失协议结束标记时拒绝交付半截结果', async () => {
  await request(
    (_, res) => sse(res).end(frame({ choices: [{ delta: { content: '第一段' } }] })),
    async (base) => {
      await assert.rejects(generate(base), normalizeError('NETWORK_ERROR'));
    }
  );
});

it('兼容单包 JSON，并识别内容过滤的结束原因', async () => {
  await request(
    (_, res) => {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          choices: [{ message: { content: '<think>内</think>外' }, finish_reason: 'content_filter' }],
          usage: { completion_tokens: 8 },
        })
      );
    },
    async (base) => {
      assert.deepEqual(await generate(base), {
        text: '外',
        reasoning: '内',
        finishReason: 'content-filter',
        usage: { completionTokens: 8 },
      });
    }
  );
});

it('Ollama 原生 NDJSON 与 v1 兼容 SSE 均可流式返回', async () => {
  const paths = [];
  await request(
    async (req, res) => {
      paths.push(req.url);
      const body = await readRequest(req);
      if (req.url === '/api/chat') {
        assert.equal(body.options.num_predict, 50);
        res.writeHead(200, { 'content-type': 'application/x-ndjson' });
        res.end(
          '{"message":{"thinking":"内","content":"外"},"done":false}\n{"done":true,"done_reason":"stop","prompt_eval_count":2,"eval_count":6}\n'
        );
      } else {
        assert.ok(!('stream_options' in body));
        sse(res).end(frame({ choices: [{ delta: { content: '兼容' }, finish_reason: 'stop' }] }) + 'data: [DONE]\n\n');
      }
    },
    async (base) => {
      assert.deepEqual(await generate(base + '/api', { provider: 'ollama', transport: { maxTokens: 50 } }), {
        text: '外',
        reasoning: '内',
        finishReason: 'stop',
        usage: { promptTokens: 2, completionTokens: 6, totalTokens: 8 },
      });
      assert.equal((await generate(base, { provider: 'ollama', transport: { maxTokens: 50 } })).text, '外');
      assert.equal((await generate(base + '/v1', { provider: 'ollama' })).text, '兼容');
      assert.deepEqual(paths, ['/api/chat', '/api/chat', '/v1/chat/completions']);
    }
  );
});

it('鉴权错误不重试，且不会转发供应商响应中的凭据', async () => {
  let count = 0;
  await request(
    (_, res) => {
      count += 1;
      res.writeHead(401).end('{"error":"fixture-token"}');
    },
    async (base) => {
      await assert.rejects(
        generate(base),
        (error) => normalizeError('AUTH_ERROR')(error) && !error.message.includes('fixture-token')
      );
      assert.equal(count, 1);
    }
  );
});

it('503 首包前可恢复，但已经送出思考或正文时不重试', async () => {
  let retries = 0;
  let outputRequests = 0;
  await request(
    (req, res) => {
      if (req.url === '/fail/chat/completions') {
        outputRequests += 1;
        sse(res).end(
          frame({ choices: [{ delta: { reasoning_content: '先思考' } }] }) +
            frame({ error: { type: 'overloaded_error' } })
        );
      } else if (++retries === 1) {
        res.writeHead(503).end();
      } else {
        sse(res).end(frame({ choices: [{ delta: { content: '恢复' }, finish_reason: 'stop' }] }));
      }
    },
    async (base) => {
      assert.equal((await generate(base)).text, '恢复');
      assert.equal(retries, 2);
      await assert.rejects(generate(base + '/fail'), normalizeError('NETWORK_ERROR'));
      assert.equal(outputRequests, 1);
    }
  );
});

it('429 限流按 Retry-After 有限重试，耗尽后返回 RATE_LIMIT', async () => {
  let count = 0;
  await request(
    (_, res) => {
      count += 1;
      res.writeHead(429, { 'retry-after': '0' }).end();
    },
    async (base) => {
      await assert.rejects(generate(base), (error) => normalizeError('RATE_LIMIT')(error) && error.retryable);
      assert.equal(count, 2);
    }
  );
});

it('首包计时涵盖响应头之后的等待，首包后空闲单独超时', async () => {
  await request(
    (req, res) => {
      sse(res).flushHeaders();
      if (req.url === '/idle/chat/completions') res.write(frame({ choices: [{ delta: { content: '已收到' } }] }));
    },
    async (base) => {
      await assert.rejects(
        generate(base, { transport: { firstByteTimeoutMs: 80 } }),
        (error) => normalizeError('TIMEOUT')(error) && /首个数据包/.test(error.message)
      );
      const chunks = [];
      await assert.rejects(
        generate(base + '/idle', {
          callbacks: { onTextDelta: (text) => chunks.push(text) },
          transport: { idleTimeoutMs: 80 },
        }),
        (error) => normalizeError('TIMEOUT')(error) && /后续输出/.test(error.message)
      );
      assert.deepEqual(chunks, ['已收到']);
    }
  );
});

it('取消立即中断读取和退避，不发送下一次请求', async () => {
  const bodyAbort = new AbortController();
  const backoffAbort = new AbortController();
  let count = 0;
  await request(
    (req, res) => {
      if (req.url === '/backoff/chat/completions') {
        count += 1;
        res.writeHead(429, { 'retry-after': '2' }).end();
        setTimeout(() => backoffAbort.abort(), 40).unref();
      } else {
        sse(res).write(frame({ choices: [{ delta: { content: '分片' } }] }));
      }
    },
    async (base) => {
      await assert.rejects(
        generate(base, {
          signal: bodyAbort.signal,
          callbacks: { onTextDelta: () => bodyAbort.abort() },
        }),
        normalizeError('ABORTED')
      );
      await assert.rejects(generate(base + '/backoff', { signal: backoffAbort.signal }), normalizeError('ABORTED'));
      assert.equal(count, 1);
    }
  );
});

it('纯 SSE 注释和 ping 事件不会切换到流空闲计时', async () => {
  await request(
    (_, res) => {
      const sendHeartbeat = () => res.write(': keep-alive\n\n' + frame({ type: 'ping' }));
      sse(res);
      const timer = setInterval(sendHeartbeat, 10);
      res.once('close', () => clearInterval(timer));
      sendHeartbeat();
    },
    async (base) => {
      await assert.rejects(
        generate(base, {
          signal: AbortSignal.timeout(1500),
          transport: { firstByteTimeoutMs: 120, idleTimeoutMs: 300 },
        }),
        (error) => normalizeError('TIMEOUT')(error) && /首个数据包/.test(error.message)
      );
    }
  );
});

it('3xx 提示填写最终接口地址，且不跟随跳转或重试', async () => {
  const calls = [];
  await request(
    (req, res) => {
      calls.push(req.url);
      res.writeHead(307, { location: '/final' }).end();
    },
    async (base) => {
      await assert.rejects(
        generate(base),
        (error) => normalizeError('NETWORK_ERROR')(error) && !error.retryable && /最终接口地址/.test(error.message)
      );
      assert.deepEqual(calls, ['/chat/completions']);
    }
  );
});
