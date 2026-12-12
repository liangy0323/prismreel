import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { it } from 'node:test';

const require = createRequire(import.meta.url);
const { musicVisualDirector } = require('../../dist/agent/studios/music-visual/index.js');
const { buildDirectorSystemPrompt } = require('../../dist/agent/modules/prompt-builder.js');
const { parseDirectorOutput } = require('../../dist/agent/modules/director-parser.js');

it('导演能读取工程内的可选图片 ID 和尺寸，省略嵌套路径与素材 URL', () => {
  const context = JSON.parse(
    musicVisualDirector.buildContext({
      imageAssets: [
        null,
        { assetId: 'cover-a', fileName: 'D:\\samples\\cover.jpg', width: 800, height: 600, sourcePath: 'private' },
      ],
      scene: {
        cover: { dataUrl: 'data:image/png;base64,x', title: '封面' },
        backgroundImage: { url: 'blob:preview', width: 800 },
        legacyPath: 'private',
        customFragmentShader: '/* stage */ void mainImage() {}',
      },
      audio: { title: 'track.wav', sourcePath: 'private' },
    })
  );
  assert.deepEqual(context.imageAssets, [{ assetId: 'cover-a', fileName: 'cover.jpg', width: 800, height: 600 }]);
  assert.deepEqual(context.scene, {
    cover: { title: '封面' },
    backgroundImage: { width: 800 },
    customFragmentShader: '/* stage */ void mainImage() {}',
  });
  assert.deepEqual(context.audio, { title: 'track.wav' });
});

it('音乐视效插件公布工具与两类产物，拒绝无效 3D 和 GLSL', () => {
  const prompt = buildDirectorSystemPrompt(musicVisualDirector, 'turn');
  assert.equal(Object.keys(musicVisualDirector.tools).length, 14);
  assert.match(musicVisualDirector.tools.set_shader.description, /vinyl-turntable-3d.*jiangnan-rain.*cassette-deck-3d/);
  for (const tool of [musicVisualDirector.tools.set_shader, musicVisualDirector.tools.set_visual_preset]) {
    assert.match(tool.description, /starry-piano-3d.*summer-train/);
    assert.doesNotMatch(tool.description, /prism-wave-3d|moon-tide/);
  }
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

it('原创首轮、追问和修复都不提供成品工具，只有灵感编辑能使用', () => {
  for (const visualIntent of ['create', 'edit-original', undefined]) {
    const definition = { ...musicVisualDirector, ...musicVisualDirector.configureTurn({ visualIntent }) };
    for (const mode of ['turn', 'reflect']) {
      const prompt = buildDirectorSystemPrompt(definition, mode);
      assert.doesNotMatch(prompt, /set_shader|set_visual_preset|prism-aurora|jiangnan-rain|vinyl-turntable-3d/);
      assert.match(prompt, /envPreset/);
      assert.match(prompt, /orbitSpeed/);
    }
    const result = parseDirectorOutput(
      '',
      [
        {
          fence: 'director-actions',
          meta: '',
          closed: true,
          content: JSON.stringify({ actions: [{ tool: 'set_shader', args: { shaderId: 'jiangnan-rain' } }] }),
        },
      ],
      definition.tools
    );
    assert.equal(result.actions.length, 0);
    assert.equal(result.rejectedActions?.[0].tool, 'set_shader');
  }
  assert.ok(musicVisualDirector.configureTurn({ visualIntent: 'edit-inspiration' }).tools.set_shader);
});
