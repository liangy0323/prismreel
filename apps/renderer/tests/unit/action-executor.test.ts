import { expect, it } from '@rstest/core';

import { reviewStageActions } from '../../src/views/music-visual/domain/action-executor';
import { seed } from '../fixtures/music-stage';

it('编译拒绝时返回反思路径并保持原舞台', async () => {
  const initial = seed();
  const output = {
    replyText: '',
    actions: [{ tool: 'set_custom_shader', args: { artifactKey: 'shader' } }],
    artifacts: {
      shader: {
        fence: 'glsl',
        meta: '',
        closed: true,
        content: '#version 300 es\nout vec4 outColor;\nvoid main(){outColor = vec4(undefinedSymbol);}',
      },
    },
  };
  const result = await reviewStageActions(output, initial, {
    shader: () => ({ ok: false, error: 'undefinedSymbol' }),
    scene: async () => ({ ok: true }),
  });
  expect(result.draft).toBe(initial);
  expect(result.diagnostics[0]).toMatchObject({
    artifactKey: 'shader',
    tool: 'set_custom_shader',
    message: 'undefinedSymbol',
  });
  expect(result.trace[0]?.status).toBe('rejected');
});
