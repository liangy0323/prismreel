import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { it } from 'node:test';

const require = createRequire(import.meta.url);
const { musicVisualDirector } = require('../../dist/agent/studios/music-visual/index.js');
const { musicToolStudio } = require('../../dist/agent/studios/music-visual/tool-studio.js');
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

it('原创与内置场景共用按需跟拍规则，两个导演协议都不开放全局节拍工具参数', () => {
  const original = musicVisualDirector.configureTurn({ visualIntent: 'create' });
  for (const instructions of [original.instructions, musicVisualDirector.instructions, musicToolStudio.instructions]) {
    const prompt = Array.isArray(instructions) ? instructions.join(' ') : instructions;
    assert.match(prompt, /根据用户的自然语言判断画面是否需要跟拍/);
    assert.match(prompt, /默认只用时间驱动/);
    assert.match(prompt, /内置舞台沿用自身的节奏设计/);
  }
  const postFx = musicToolStudio.tools.find((tool) => tool.name === 'set_post_fx');
  assert.deepEqual(Object.keys(postFx.parameters.properties).sort(), ['bloom', 'grain', 'preset']);
  assert.doesNotMatch(musicVisualDirector.tools.set_post_fx.description, /cameraPunch|chromaticOnBeat/);
});

it('音乐视效插件公布工具与两类产物，拒绝无效 3D 和 GLSL', () => {
  const prompt = buildDirectorSystemPrompt(musicVisualDirector, 'turn');
  assert.equal(Object.keys(musicVisualDirector.tools).length, 15);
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

it('兼容规划器只读取已注册的前景状态，隐藏前景时不开放光效与画面替换', async () => {
  const task = musicVisualDirector.tasks['plan-music-edit'];
  const plan = await task.run(
    {
      prompt: '去掉进度条',
      scene: {
        mode: 'image-backdrop',
        foreground: { progress: true, cover: { enabled: true, visible: false, label: 'private' }, other: 'unknown' },
      },
    },
    {
      signal: new AbortController().signal,
      streamLlm: async (messages) => {
        assert.deepEqual(JSON.parse(messages[1].content).scene.foreground, {
          progress: true,
          cover: { enabled: true, visible: false, label: '封面' },
        });
        return { text: '{"visual":"keep","tools":["set_foreground_visibility"]}', finishReason: 'stop' };
      },
    }
  );
  for (const visualIntent of ['edit-inspiration', 'edit-original', 'create']) {
    const scoped = musicVisualDirector.configureTurn({ visualIntent, editPlan: plan });
    assert.deepEqual(Object.keys(scoped.tools), ['set_foreground_visibility']);
    assert.deepEqual(scoped.artifactFences, []);
    assert.match(scoped.tools.set_foreground_visibility.description, /progress.*进度条/);
  }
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

it('图片和三维创作按目标限制工具、产物及修复提示', () => {
  for (const mode of ['turn', 'reflect']) {
    const prompt = (context) =>
      buildDirectorSystemPrompt(
        { ...musicVisualDirector, ...musicVisualDirector.configureTurn({ visualIntent: 'create', ...context }) },
        mode
      );
    const photo = prompt({ editPlan: { visual: 'overlay', photos: ['background'] } });
    assert.match(photo, /背景|底层/);
    assert.doesNotMatch(photo, /set_background_image|set_stage_params|set_aspect_ratio/);
    assert.match(photo, /set_custom_shader/);
    assert.doesNotMatch(photo, /set_custom_3d_scene|scene-3d/);
    const three = prompt({ editPlan: { visual: 'scene-3d' } });
    assert.match(three, /set_custom_3d_scene/);
    assert.match(three, /倒角.*轮廓光/);
    assert.doesNotMatch(three, /set_custom_shader|set_background_image/);
  }
});

it('语义规划只返回受限的编辑协议，输入不带本地路径、密钥、场景代码或图片 URL', async () => {
  const task = musicVisualDirector.tasks['plan-music-edit'];
  const payload = {
    prompt: '把画面主体往后退一点',
    images: [{ name: 'D:/private/a.png', role: 'background', url: 'blob:secret' }],
    scene: { mode: 'image-backdrop', customFragmentShader: 'secret-code', zoom: 1, apiKey: 'secret-key' },
    lastEdits: ['set_background_image'],
  };
  const run = (text) =>
    task.run(payload, {
      signal: new AbortController().signal,
      streamLlm: async (messages) => {
        assert.doesNotMatch(messages[1].content, /private|secret/);
        assert.deepEqual(JSON.parse(messages[1].content).images, [{ name: 'a.png', role: 'background' }]);
        return { text, finishReason: 'stop' };
      },
    });
  const plan = await run(JSON.stringify({ visual: 'image', frame: { scaleBy: 0.8 }, photos: ['background'] }));
  assert.equal(plan.frame.scaleBy, 0.8);
  const fenced = await run(
    '计划如下\n```json\n{"visual":"overlay","photos":["background"],"frame":null,"tools":[],}\n```\n'
  );
  assert.equal(fenced.visual, 'overlay');
  assert.deepEqual(fenced.photos, ['background']);
  for (const text of [
    '{}',
    'not json',
    '```json\n{"visual":"image"}\n```\n```json\n{"visual":"shader"}\n```',
    '{"visual":"overlay","assetId":null}',
    '{"visual":"image","frame":{"assetId":"other"}}',
    '{"visual":"answer","tools":["set_palette"]}',
  ])
    assert.equal(await run(text), null);
});
it('同一份计划在创作和修复请求中只提供授权工具', () => {
  const scoped = musicVisualDirector.configureTurn({
    visualIntent: 'edit-inspiration',
    editPlan: { visual: 'keep', tools: ['set_lyrics_style'] },
  });
  assert.deepEqual(Object.keys(scoped.tools), ['set_lyrics_style']);
  assert.deepEqual(scoped.artifactFences, []);
  const invalid = musicVisualDirector.configureTurn({ editPlan: { visual: 'unrecognized' } });
  assert.deepEqual(invalid.tools, {});
});

it('首轮选景、追问和修复按本轮计划授权，入口不改变选景权限', async () => {
  const task = musicVisualDirector.tasks['plan-music-edit'];
  let count = 0;
  const editPlan = await task.run(
    { prompt: '为这段配乐挑个合适的舞台' },
    {
      signal: new AbortController().signal,
      streamLlm: async () => ({
        text: ++count === 1 ? '{"visual":"preset","tools":["set_shader"]}' : '{"visual":"preset"}',
        finishReason: 'stop',
      }),
    }
  );
  assert.equal(count, 2);
  for (const visualIntent of ['create', 'edit-original', 'edit-inspiration']) {
    const scoped = musicVisualDirector.configureTurn({ visualIntent, editPlan });
    assert.deepEqual(Object.keys(scoped.tools).sort(), ['set_shader', 'set_visual_preset']);
    assert.deepEqual(scoped.artifactFences, []);
    assert.doesNotMatch(scoped.instructions.join(' '), /禁止检索/);
    const original = musicVisualDirector.configureTurn({ visualIntent, editPlan: { visual: 'original' } });
    assert.equal(original.tools.set_shader, undefined);
  }
});

it('兼容协议的参考色只接受本轮已选图库素材和合法十六进制颜色', () => {
  const context = JSON.parse(
    musicVisualDirector.buildContext({
      imageAssets: [{ assetId: 'sample' }],
      selectedImageIds: ['sample'],
      referencePalettes: [
        { assetId: 'sample', palette: { bg: '#023456', c1: 'invalid', file: 'private' } },
        { assetId: 'unknown', palette: { bg: '#ffffff' } },
      ],
    })
  );
  assert.deepEqual(context.referencePalettes, [{ assetId: 'sample', palette: { bg: '#023456' } }]);
});
