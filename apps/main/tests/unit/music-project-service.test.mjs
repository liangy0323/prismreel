import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { it } from 'node:test';

const require = createRequire(import.meta.url);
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
  postFx: { preset: 'clean', bloom: 0, grain: 0, chromaticOnBeat: 0, cameraPunch: 0 },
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
