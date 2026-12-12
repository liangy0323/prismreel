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
  output: {
    replyText: '',
    actions: [
      { tool: 'set_aspect_ratio', args: { aspectRatio: '9:16' }, ...(mode === 'reflect' ? { repairIndex: 1 } : {}) },
    ],
  },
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

it('保留模型漏修的第二个动作以及无法定点修复的截断诊断', async () => {
  const attempts: string[][] = [];
  const result = await runAgentTurn({
    request,
    state: 0,
    signal: new AbortController().signal,
    onEvent: () => {},
    buildRepairContext: () => ({}),
    transport: async (input) => {
      const result = response(input.requestId, input.type === 'studio-turn' ? 'turn' : 'reflect');
      if (input.type === 'studio-reflect') {
        attempts.push(input.diagnostics.map((item) => item.tool ?? ''));
        if (attempts.length === 2) result.output.actions = [];
      }
      return result;
    },
    review: async (_output, draft) => ({
      draft: draft + 1,
      diagnostics: draft
        ? []
        : [
            { index: 1, kind: 'action-validation', tool: 'set_aspect_ratio', message: '比例' },
            { index: 2, kind: 'action-validation', tool: 'set_palette', message: '色板' },
            { index: 3, kind: 'constraint-violation', message: '输出截断' },
          ],
    }),
  });
  expect(attempts).toEqual([['set_aspect_ratio', 'set_palette'], ['set_palette']]);
  expect(result.review.diagnostics.map((item) => item.message)).toEqual(['色板', '输出截断']);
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
