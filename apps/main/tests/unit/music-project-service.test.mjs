import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { it } from 'node:test';

const require = createRequire(import.meta.url);
const {
  DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS,
  createAudioDspForRecipe,
  applyAudioDspPatch,
  validateCustom3DProgram,
} = require('@prismreel/shared');
const { MusicProjectService } = require('../../dist/studios/music-visual/project-service.js');
const { migrateMusicVisualSchema } = require('../../dist/studios/music-visual/schema.js');

const palette = { bg: '#111111', c1: '#773313', c2: '#44dd55', accent: '#ddeeee' };
const stage = {
  aspectRatio: '9:16',
  shaderId: 'prism-aurora',
  palette,
  enableSoundRail: true,
  intensity: 1,
  speed: 0.8,
  exposure: 0,
  vignette: 10,
  enableLyricGuard: true,
  lyricStyle: 'focus-depth',
  lyricScale: 1,
  lyricOffsetSec: 0,
  safeAreaPreset: 'none',
  trackTitle: '鼓点',
  artist: '',
  channelWatermark: '',
  audioFxPreset: 'off',
  audioFxIntensity: 0.5,
  playbackRate: 1,
  postFx: { preset: 'clean', bloom: 0, grain: 0 },
  cover: {
    enabled: true,
    source: 'custom',
    assetId: 'image-1',
    dataUrl: 'blob:preview',
    title: '封面',
    style: 'floating-card',
    placementMode: 'manual',
    anchor: 'top-left',
    scale: 1,
    reason: '',
    extractedPalette: palette,
  },
};

const setup = (t) => {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  migrateMusicVisualSchema(db);
  migrateMusicVisualSchema(db);
  t.after(() => db.close());
  const directories = new Map();
  const assets = {
    copy: async (from, to) => {
      directories.set(to, structuredClone(directories.get(from) ?? []));
    },
    remove: async (id) => {
      directories.delete(id);
    },
  };
  return { db, service: new MusicProjectService(db, assets), directories, assets };
};

it('幂等建表，模板和新工程各有独立归属，删除只清理所属资产和对话', async (t) => {
  const { service, directories } = setup(t);
  const original = service.createProject({ title: '第一版', aspectRatio: '16:9', stage });
  assert.equal(original.aspectRatio, '9:16');
  assert.equal(original.stage.cover.dataUrl, '');
  assert.equal(original.stage.cover.assetId, 'image-1');
  directories.set(original.id, ['image-1']);
  service.saveProject(original.id, { title: '第二版', audioId: 'audio-1', lyrics: [{ timeSec: 0.5, text: '你好' }] });
  service.appendMessages(original.id, [{ id: 'hello', role: 'user', content: '加入律动' }]);
  const template = await service.saveTemplate(original.id, '我的构图');
  const clone = await service.applyTemplate(template.id);
  assert.notEqual(clone.id, original.id);
  assert.equal(service.listTemplates().length, 1);
  assert.equal(service.listProjects().length, 2);
  assert.equal(clone.audioId, 'audio-1');
  assert.deepEqual(service.listMessages(clone.id), []);
  await service.deleteProject(original.id);
  assert.equal(service.getProject(original.id), null);
  assert.deepEqual(service.listMessages(original.id), []);
  assert.equal(directories.has(original.id), false);
  await service.deleteTemplate(template.id);
  assert.equal(directories.has(template.id), false);
  assert.deepEqual(directories.get(clone.id), ['image-1']);
});

it('旧工程、历史版本和模板只恢复画面后期，保留场景自身的跟拍配置', async (t) => {
  const { service, db } = setup(t);
  const project = service.createProject({ title: '雨景', aspectRatio: '9:16', stage });
  const postFx = { preset: 'cinema', bloom: 0.44, grain: 0.28 };
  const legacy = {
    ...project.stage,
    postFx: { ...postFx, cameraPunch: 1, chromaticOnBeat: 1 },
    backgroundImage: {
      ...DEFAULT_MUSIC_BACKGROUND_IMAGE_PARAMS,
      assetId: 'image-1',
      width: 1280,
      height: 720,
      url: '',
      beatZoom: 0.08,
    },
  };
  const message = { id: 'v1', role: 'director', content: '雨落池塘', snapshot: legacy };
  db.prepare('UPDATE music_projects SET scene_json=? WHERE id=?').run(JSON.stringify(legacy), project.id);
  db.prepare('INSERT INTO music_director_messages(project_id,id,message_json,action_trace_json) VALUES(?,?,?,?)').run(
    project.id,
    message.id,
    JSON.stringify(message),
    'null'
  );
  assert.deepEqual(service.getProject(project.id).stage.postFx, postFx);
  const history = service.listMessages(project.id);
  assert.deepEqual(history[0].snapshot.postFx, postFx);
  service.appendMessages(project.id, history);
  assert.equal(service.listMessages(project.id).length, 1);
  assert.throws(() => service.appendMessages(project.id, [{ ...history[0], content: '另一个版本' }]), /编号冲突/);
  const template = await service.saveTemplate(project.id, '旧版模板');
  const restored = await service.applyTemplate(template.id);
  assert.deepEqual(restored.stage.postFx, postFx);
  assert.equal(restored.stage.backgroundImage.beatZoom, 0.08);
  assert.deepEqual(service.saveProject(project.id, { stage: legacy }).stage.postFx, postFx);
  assert.deepEqual(
    JSON.parse(db.prepare('SELECT scene_json FROM music_projects WHERE id=?').get(project.id).scene_json).postFx,
    postFx
  );
});

it('前景显隐按工程与模板保存，不更改底层素材或接受未知图层', async (t) => {
  const { service } = setup(t);
  const project = service.createProject({ title: '前景', aspectRatio: '9:16', stage });
  assert.equal(project.stage.foreground, undefined);
  const foreground = { progress: false, title: true, watermark: false, spatialRail: false };
  const hidden = {
    ...stage,
    foreground,
    channelWatermark: '深夜电台',
    audioFxPreset: '8d-orbit',
    cover: { ...stage.cover, enabled: false },
    lyricStyle: 'hidden',
    lastLyricStyle: 'cinema-line',
  };
  service.saveProject(project.id, { stage: hidden });
  const saved = service.getProject(project.id).stage;
  assert.deepEqual(saved.foreground, foreground);
  assert.equal(saved.cover.enabled, false);
  assert.equal(saved.cover.assetId, stage.cover.assetId);
  assert.equal(saved.channelWatermark, hidden.channelWatermark);
  assert.equal(saved.audioFxPreset, hidden.audioFxPreset);
  assert.equal(saved.lyricStyle, 'hidden');
  assert.equal(saved.lastLyricStyle, 'cinema-line');
  const template = await service.saveTemplate(project.id, '无进度条');
  const copied = (await service.applyTemplate(template.id)).stage;
  assert.deepEqual(copied.foreground, foreground);
  assert.equal(copied.lastLyricStyle, hidden.lastLyricStyle);
  for (const bad of [
    null,
    [],
    true,
    { progress: 0 },
    { title: 'false' },
    { timeline: false },
    { cover: false },
    { lyrics: false },
  ])
    assert.throws(() => service.saveProject(project.id, { stage: { ...stage, foreground: bad } }), /前景图层/);
  for (const lastLyricStyle of ['hidden', 'invalid', 1, null])
    assert.throws(() => service.saveProject(project.id, { stage: { ...stage, lastLyricStyle } }), /上次歌词排版/);
  assert.deepEqual(service.getProject(project.id).stage.foreground, foreground);
});

it('用户消息保留图片顺序和原始用途，禁止携带路径、越界标识和重复背景', (t) => {
  const { service } = setup(t);
  const { id } = service.createProject({ title: '导入', aspectRatio: '16:9' });
  const photo = { assetId: 'img-a', role: 'auto' };
  const background = { assetId: 'img-b', role: 'background' };
  const backdropBaseline = { assetId: 'img-a', zoom: 0.9, fitMode: 'contain' };
  const input = { id: 'user', role: 'user', content: '用图创作', imageInputs: [photo, background], backdropBaseline };
  for (const base of [
    { ...backdropBaseline, zoom: 0 },
    { ...backdropBaseline, fitMode: 'unknown' },
    { ...backdropBaseline, url: 'blob:test' },
    { assetId: '../a', zoom: 1 },
  ])
    assert.throws(() => service.appendMessages(id, [{ ...input, backdropBaseline: base }]));
  for (const images of [
    [{ ...photo, url: 'blob:test' }],
    [{ ...photo, assetId: '../photo' }],
    [background, background],
    [{ ...photo, role: 'other' }],
  ]) {
    assert.throws(() => service.appendMessages(id, [{ ...input, imageInputs: images }]));
  }
  service.appendMessages(id, [input]);
  assert.deepEqual(service.listMessages(id)[0].imageInputs, input.imageInputs);
  assert.deepEqual(service.listMessages(id)[0].backdropBaseline, backdropBaseline);
});

it('事务写入两条消息和快照，校验和 SQL 异常均回滚，重试保持幂等', (t) => {
  const { service, db } = setup(t);
  const project = service.createProject({ title: '原工程', aspectRatio: '16:9' });
  const input = {
    projectId: project.id,
    stage,
    activeVersionId: 'v1',
    messages: [
      { id: 'q1', role: 'user', content: '构图' },
      { id: 'v1', role: 'director', content: '已生成', reasoning: '校核光照', snapshot: stage },
    ],
  };
  assert.throws(() => service.commitMusicDirectorTurn({ ...input, activeVersionId: 'missing' }), /版本/);
  db.exec("CREATE TRIGGER test_fail BEFORE UPDATE ON music_projects BEGIN SELECT RAISE(ABORT,'fail'); END");
  assert.throws(() => service.commitMusicDirectorTurn(input), /fail/);
  assert.deepEqual(service.listMessages(project.id), []);
  assert.equal(service.getProject(project.id).stage, null);
  db.exec('DROP TRIGGER test_fail');
  service.commitMusicDirectorTurn(input);
  const committed = service.getProject(project.id);
  assert.equal(committed.activeVersionId, 'v1');
  const messages = service.listMessages(project.id);
  assert.equal(messages[1].reasoning, '校核光照');
  assert.deepEqual(messages[1].snapshot, committed.stage);
  service.saveProject(project.id, { stage: { ...stage, speed: 1.3 } });
  service.commitMusicDirectorTurn(input);
  assert.equal(service.getProject(project.id).stage.speed, 1.3);
  assert.equal(service.listMessages(project.id).length, 2);
  const trace = [{ tool: 'set_palette', label: '配色', status: 'applied' }];
  service.updateTrace(project.id, 'v1', trace);
  assert.deepEqual(service.listMessages(project.id)[1].actionTrace, trace);
  service.clearMessages(project.id);
  assert.equal(service.getProject(project.id).activeVersionId, null);
  assert.deepEqual(service.listMessages(project.id), []);
});

it('拒绝无效场景与目录标识，回收失败的资产复制以及未完成的清理', async (t) => {
  const { service, directories, assets } = setup(t);
  assert.throws(() => service.createProject({ id: '../bad', title: 'x', aspectRatio: '16:9' }));
  assert.throws(() => service.createProject({ title: 'x', aspectRatio: '16:9', stage: { ...stage, intensity: NaN } }));
  const project = service.createProject({ title: 'x', aspectRatio: '16:9', stage });
  assets.copy = async (_from, to) => {
    directories.set(to, ['partial']);
    throw new Error('copy failure');
  };
  await assert.rejects(service.saveTemplate(project.id, 'x'), /copy failure/);
  assert.equal(service.listTemplates().length, 0);
  assert.equal(directories.size, 0);
  directories.set(project.id, ['asset']);
  const remove = assets.remove;
  assets.remove = async () => {
    throw new Error('busy');
  };
  await assert.rejects(service.deleteProject(project.id), /busy/);
  assert.equal(service.getProject(project.id), null);
  assert.throws(() => service.createProject({ id: project.id, title: 'x', aspectRatio: '16:9' }), /使用/);
  assets.remove = remove;
  await service.recover();
  assert.equal(directories.size, 0);
});

it('拒绝 Windows 设备名与大小写相同的归属目录，并合并并发删除', async (t) => {
  const { service, assets } = setup(t);
  const input = { id: 'Stage-1', title: '测试', aspectRatio: '16:9' };
  service.createProject(input);
  assert.throws(() => service.createProject({ ...input, id: 'stage-1' }));
  assert.throws(() => service.createProject({ ...input, id: 'LPT2' }), /设备/);
  let unblock;
  let removes = 0;
  assets.remove = () => {
    removes++;
    return new Promise((resolve) => {
      unblock = resolve;
    });
  };
  const first = service.deleteProject(input.id);
  const second = service.deleteProject(input.id);
  assert.equal(removes, 1);
  assert.throws(() => service.createProject({ ...input, id: 'stage-1' }), /使用/);
  unblock();
  await Promise.all([first, second]);
  assert.equal(service.createProject(input).id, input.id);
});

it('灵感说明随工程一次持久化，可清空且不产生任何导演版本', (t) => {
  const { db, service } = setup(t);
  const input = { title: '烟雨江南', aspectRatio: '16:9', stage, inspirationNote: '河面涟漪与暖灯倒影随旋律呼吸。' };
  const project = service.createProject(input);
  assert.equal(project.prompt, '');
  assert.equal(project.activeVersionId, null);
  const [note] = service.listMessages(project.id);
  assert.equal(note.content, input.inspirationNote);
  assert.equal(note.role, 'director');
  assert.equal(note.snapshot, undefined);
  service.clearMessages(project.id);
  assert.deepEqual(service.listMessages(project.id), []);

  db.exec(
    "CREATE TRIGGER reject_note BEFORE INSERT ON music_director_messages BEGIN SELECT RAISE(ABORT,'reject note'); END"
  );
  assert.throws(() => service.createProject({ ...input, id: 'rejected-note' }), /reject note/);
  assert.equal(service.getProject('rejected-note'), null);
});

it('开放声场 audioDsp 随工程与模板完整持久化，并严格拦截未知版本、越界与失效引用', async (t) => {
  const { service } = setup(t);
  const customDsp = applyAudioDspPatch(createAudioDspForRecipe('off'), {
    patch: {
      time: { playbackRate: 1.15 },
      spatial: { mode: 'orbit', algorithm: 'hrtf-dual', periodSec: 10, depth: 0.85 },
      eq: { add: [{ id: 'presence', type: 'peaking', freqHz: 3200, gainDb: 2.5, q: 1.1 }] },
      ambience: { add: [{ id: 'rain', kind: 'rain-window', levelDb: -24 }] },
      modulation: { add: [{ id: 'lfo1', target: 'eq.freq', targetId: 'presence', periodSec: 4, depth: 0.2 }] },
    },
  });

  const project = service.createProject({
    title: '开放声场测试',
    aspectRatio: '16:9',
    stage: { ...stage, audioFxPreset: '8d-orbit', playbackRate: 1.15, audioDsp: customDsp },
  });
  assert.equal(project.stage.audioDsp.time.playbackRate, 1.15);
  assert.equal(project.stage.audioDsp.spatial.periodSec, 10);
  assert.equal(project.stage.audioDsp.eq[0].id, 'presence');
  assert.equal(project.stage.audioDsp.ambience[0].id, 'rain');

  const tpl = await service.saveTemplate(project.id, '开放声场模板');
  const cloned = await service.applyTemplate(tpl.id);
  assert.deepEqual(cloned.stage.audioDsp, project.stage.audioDsp);

  // 拦截未知版本、反馈发散、失效调制引用
  assert.throws(
    () =>
      service.saveProject(project.id, {
        stage: { ...project.stage, audioDsp: { ...customDsp, version: 2 } },
      }),
    /开放声场/
  );
  assert.throws(
    () =>
      service.saveProject(project.id, {
        stage: {
          ...project.stage,
          audioDsp: { ...customDsp, delay: { ...customDsp.delay, enabled: true, feedback: 0.99 } },
        },
      }),
    /开放声场/
  );
  assert.throws(
    () =>
      service.saveProject(project.id, {
        stage: {
          ...project.stage,
          audioDsp: {
            ...customDsp,
            modulation: [
              { id: 'bad', target: 'eq.freq', targetId: 'missing', waveform: 'sine', periodSec: 4, depth: 0.2, phaseRad: 0 },
            ],
          },
        },
      }),
    /开放声场/
  );
});

it('程序化 3D 作品与旧版 JSON 互斥持久化，拦截未知版本并严禁参考图进入纹理槽位', async (t) => {
  const { service } = setup(t);
  const program = validateCustom3DProgram({
    formatVersion: 1,
    runtimeVersion: 'quickjs-three-v1',
    code: 'function build(api){ const g = api.createSphereGeometry({}); const m = api.createStandardMaterial({}); api.addMesh({ geometry: g, material: m }); return {}; }',
    seed: 101,
    parameters: { radius: { type: 'number', value: 1.2, min: 0.5, max: 3 } },
    textureSlots: { cover: 'img-cover-ok' },
    cameraControl: 'host',
  }).program;

  const project = service.createProject({
    title: '程序化 3D 测试',
    aspectRatio: '16:9',
    stage: { ...stage, shaderId: 'custom-3d', custom3dProgram: program },
  });
  assert.equal(project.stage.custom3dProgram.digest, program.digest);

  // 模板复制完整保留程序化 3D 载荷
  const tpl = await service.saveTemplate(project.id, '程序化 3D 模板');
  const cloned = await service.applyTemplate(tpl.id);
  assert.deepEqual(cloned.stage.custom3dProgram, project.stage.custom3dProgram);

  // 拦截 custom3dProgram 与 custom3dScene 同时存在
  assert.throws(
    () =>
      service.saveProject(project.id, {
        stage: {
          ...project.stage,
          custom3dScene: { nodes: [{ kind: 'box', geometry: { size: [1, 1, 1] } }] },
        },
      }),
    /互斥/
  );

  // 拦截未知 formatVersion
  assert.throws(
    () =>
      service.saveProject(project.id, {
        stage: {
          ...project.stage,
          custom3dProgram: { ...program, formatVersion: 99 },
        },
      }),
    /程序化 3D/
  );

  // 写入一条带 reference 角色图片的用户消息后，严禁将其绑定到 textureSlots
  service.appendMessages(project.id, [
    {
      id: 'u-ref',
      role: 'user',
      content: '参考这张色调做 3D',
      imageInputs: [{ assetId: 'img-ref-only', role: 'reference' }],
    },
  ]);
  const badRefProgram = validateCustom3DProgram({
    ...program,
    textureSlots: { cover: 'img-ref-only' },
  }).program;
  assert.throws(
    () => service.saveProject(project.id, { stage: { ...project.stage, custom3dProgram: badRefProgram } }),
    /参考图禁止进入 3D 作品/
  );
});
