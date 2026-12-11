import { expect, it } from '@rstest/core';
import type { StudioTurnRequest, StudioTurnResult } from '@prismreel/shared';

import { runAgentTurn } from '../../src/agent/agent-turn-runner';

const request: StudioTurnRequest = {
  type: 'studio-turn',
  requestId: 'first',
  studioId: 'music-visual',
  modelId: null,
  prompt: '制作舞台',
  history: [],
};
const response = (requestId: string, mode: 'turn' | 'reflect'): StudioTurnResult => ({
  type: 'turn-result',
  requestId,
  studioId: 'music-visual',
  modelName: 'fixture',
  durationMs: 1,
  mode,
  output: { replyText: '', actions: [{ tool: 'set_aspect_ratio', args: { aspectRatio: '9:16' } }] },
});

it('转发真实分片并最多反思两轮', async () => {
  const kinds: string[] = [];
  const events: string[] = [];
  const result = await runAgentTurn({
    request,
    state: 0,
    signal: new AbortController().signal,
    onEvent: (event) => events.push(event.type),
    buildRepairContext: (draft) => ({ draft }),
    transport: async (input, _signal, onEvent) => {
      kinds.push(input.type);
      onEvent({ type: 'reasoning-delta', requestId: input.requestId, chunk: '推理分片' });
      return response(input.requestId, input.type === 'studio-turn' ? 'turn' : 'reflect');
    },
    review: async (_output, draft) => ({
      draft: draft + 1,
      diagnostics: [{ index: 1, kind: 'action-validation', tool: 'set_aspect_ratio', message: '仍需修复' }],
    }),
  });
  expect(kinds).toEqual(['studio-turn', 'studio-reflect', 'studio-reflect']);
  expect(events).toEqual(['reasoning-delta', 'reasoning-delta', 'reasoning-delta']);
  expect(result.review.diagnostics).toHaveLength(1);
});

it('取消后不交付迟到的场景', async () => {
  const controller = new AbortController();
  await expect(
    runAgentTurn({
      request,
      state: 0,
      signal: controller.signal,
      onEvent: () => {},
      buildRepairContext: () => ({}),
      review: async () => {
        throw new Error('不应评估已取消的请求');
      },
      transport: async (input) => {
        controller.abort();
        return response(input.requestId, 'turn');
      },
    })
  ).rejects.toMatchObject({ name: 'AbortError' });
});
