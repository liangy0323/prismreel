/**
 * 受控响应只验证协议与画面落地。固定顺序，无需按口语关键词推断编辑目标。
 */
export function serveSession(legacy, foreground = false, controls = false) {
  const fragmentShader = [
    '#version 300 es',
    'precision highp float;',
    'uniform float uTime;',
    'out vec4 outColor;',
    'void main() {outColor=vec4(0.9,0.15+0.06*sin(uTime+gl_FragCoord.y*0.02),0.21,1.);}',
  ].join('\n');
  const assetId = 'sample-a';
  let seq = 0;
  const calls = (...tools) => ({
    tool_calls: tools.map(([name, args], index) => ({
      index,
      id: 'tool-' + ++seq,
      type: 'function',
      function: { name, arguments: JSON.stringify(args) },
    })),
  });
  const text = (value) => ({ content: typeof value === 'string' ? value : JSON.stringify(value) });
  const done = text('已完成编辑。');
  const fence = String.fromCharCode(96).repeat(3);
  const shader = text(
    [
      fence + 'glsl key=shader',
      fragmentShader,
      fence,
      fence + 'director-actions',
      JSON.stringify({ actions: [{ tool: 'set_custom_shader', args: { artifactKey: 'shader' } }] }),
      fence,
    ].join('\n')
  );
  const replies = controls
    ? [
        calls(
          ['set_backdrop_image', { assetId }],
          [
            'update_backdrop_framing',
            { fitMode: 'cover', framingRequest: '铺满整个画面', blur: 0.2, dim: 0.24, drift: 0.35 },
          ]
        ),
        done,
        calls(
          ['set_foreground_visibility', { spatialRail: false }],
          ['set_audio_fx', { preset: '8d-orbit' }],
          ['set_post_fx', { preset: 'clean' }]
        ),
        done,
        calls(['set_post_fx', { preset: 'cinema' }], ['set_audio_fx', { preset: 'slowed-reverb' }]),
        done,
      ]
    : foreground && legacy
      ? [false, true].flatMap((progress) => [
          text({ visual: 'keep', tools: ['set_foreground_visibility'] }),
          text(
            [
              fence + 'director-actions',
              JSON.stringify({ actions: [{ tool: 'set_foreground_visibility', args: { progress } }] }),
              fence,
            ].join('\n')
          ),
        ])
      : foreground
        ? [
            calls(['set_foreground_visibility', { progress: false }]),
            done,
            calls(['set_foreground_visibility', { progress: true }]),
            done,
            calls(['set_foreground_visibility', { progress: false, title: false }]),
            done,
            calls(['set_foreground_visibility', { title: true }], ['set_overlay_fx', { overlayOpacity: 0.15 }]),
            done,
            text('叠加光效强度为 15%。'),
          ]
        : legacy
          ? [
              text({ visual: 'overlay', photos: ['background'] }),
              shader,
              text({ visual: 'image', frame: { scaleBy: 0.8 } }),
              text({ visual: 'image', frame: { overlayOpacity: 0.14 } }),
              text({ visual: 'shader', photos: ['reference'] }),
              shader,
              text({ visual: 'image', photos: [] }),
            ]
          : [
              calls(['set_backdrop_image', { assetId }]),
              calls(['set_overlay_fx', { fragmentShader }]),
              done,
              calls(['update_backdrop_framing', { scaleBy: 0.8 }]),
              done,
              calls(['set_overlay_fx', { overlayOpacity: 0.14 }]),
              done,
              calls(['inspect_stage', { assetId }]),
              calls(['create_2d_shader_stage', { fragmentShader }]),
              done,
              calls(['set_backdrop_image', { assetId }]),
              done,
            ];
  return async (req, res) => {
    const chunks = [];
    for await (const bytes of req) chunks.push(bytes);
    let payload;
    try {
      payload = JSON.parse(Buffer.concat(chunks));
    } catch {
      return res.writeHead(400).end();
    }
    if (!Array.isArray(payload?.messages) || Boolean(payload.tools) === legacy) return res.writeHead(400).end();
    if (foreground && !legacy && !payload.tools.some(({ function: fn }) => fn.name === 'set_foreground_visibility'))
      return res.writeHead(400).end();
    if (!legacy) {
      const turns = payload.messages.filter((m) => m.role === 'assistant');
      const tools = payload.messages.filter((m) => m.role === 'tool');
      const ids = turns.flatMap((m) => (m.tool_calls ?? []).map((call) => call.id));
      if (
        turns.some((m) => m.reasoning_content !== 'audit') ||
        ids.length !== tools.length ||
        tools.some((tool, i) => tool.tool_call_id !== ids[i])
      )
        return res.writeHead(400).end();
    }
    const reply = replies.shift();
    if (!reply) return res.writeHead(400).end();
    const packet = (delta, finish_reason = null) =>
      'data: ' + JSON.stringify({ choices: [{ index: 0, delta, finish_reason }] }) + '\n\n';
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(
      packet({ reasoning_content: 'audit' }) +
        packet(reply) +
        packet({}, reply.tool_calls ? 'tool_calls' : 'stop') +
        'data: [DONE]\n\n'
    );
  };
}
