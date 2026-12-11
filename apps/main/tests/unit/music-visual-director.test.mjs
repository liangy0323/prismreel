import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { it } from 'node:test';

const require = createRequire(import.meta.url);
const { musicVisualDirector } = require('../../dist/agent/studios/music-visual/index.js');
const { buildDirectorSystemPrompt } = require('../../dist/agent/modules/prompt-builder.js');
const { parseDirectorOutput } = require('../../dist/agent/modules/director-parser.js');

it('音乐视效插件公布工具与两类产物，拒绝无效 3D 和 GLSL', () => {
  const prompt = buildDirectorSystemPrompt(musicVisualDirector, 'turn');
  assert.equal(Object.keys(musicVisualDirector.tools).length, 12);
  assert.match(prompt, /scene-3d/);
  assert.match(prompt, /glsl/);
  assert.match(prompt, /set_storyboard/);
  const bad = parseDirectorOutput(
    '',
    [
      {
        fence: 'scene-3d',
        meta: 'key=scene',
        content: '{"nodes":[{"kind":"box","geometry":{"url":"asset.glb"}}]}',
        closed: true,
      },
      { fence: 'glsl', meta: 'key=shader', content: 'uniform sampler2D external;', closed: true },
    ],
    musicVisualDirector.tools,
    { validateArtifact: musicVisualDirector.validateArtifact }
  );
  assert.equal(bad.rejectedActions?.length, 2);
  assert.match(bad.rejectedActions[0].detail, /geometry.url/);
});
