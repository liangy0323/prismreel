import { expect, it } from '@rstest/core';
import { createAudioDspForRecipe } from '@prismreel/shared';
import { mergeDirectorDraft } from '../../src/views/music-visual/domain/draft-merge';

it('保留并发手调与字段冲突，合入其余导演改动', () => {
  const base = { palette: { bg: 'a', c1: 'b' }, speed: 1 };
  const draft = { palette: { bg: 'x', c1: 'y' }, speed: 1 };
  const live = { palette: { bg: 'manual', c1: 'b' }, speed: 2 };
  expect(mergeDirectorDraft(base, draft, live)).toEqual({
    value: { palette: { bg: 'manual', c1: 'y' }, speed: 2 },
    conflicts: ['palette.bg'],
  });
});

it('audioDsp.eq 集合按稳定 ID 三向合并：AI 调高频且用户并发手调低频时双方改动共存', () => {
  const baseDsp = createAudioDspForRecipe('8d-orbit', 0.72);
  const draftDsp = structuredClone(baseDsp);
  const liveDsp = structuredClone(baseDsp);

  // 导演提亮高频并新增一条人声频段
  draftDsp.eq.find((b) => b.id === 'recipe-air')!.gainDb = 3.2;
  draftDsp.eq.push({ id: 'vocal-focus', type: 'peaking', freqHz: 3000, gainDb: 1.5, q: 1.1, enabled: true });

  // 用户并发调高了低频
  liveDsp.eq.find((b) => b.id === 'recipe-sub')!.gainDb = 4.5;

  const merged = mergeDirectorDraft({ audioDsp: baseDsp }, { audioDsp: draftDsp }, { audioDsp: liveDsp });
  expect(merged.conflicts).toEqual([]);
  expect(merged.value.audioDsp.eq.find((b) => b.id === 'recipe-sub')?.gainDb).toBe(4.5);
  expect(merged.value.audioDsp.eq.find((b) => b.id === 'recipe-air')?.gainDb).toBe(3.2);
  expect(merged.value.audioDsp.eq.find((b) => b.id === 'vocal-focus')?.freqHz).toBe(3000);
});

it('audioDsp.eq 同频段同字段冲突时保留手调并上报冲突路径', () => {
  const baseDsp = createAudioDspForRecipe('8d-orbit', 0.72);
  const draftDsp = structuredClone(baseDsp);
  const liveDsp = structuredClone(baseDsp);

  draftDsp.eq.find((b) => b.id === 'recipe-air')!.gainDb = 2.5;
  liveDsp.eq.find((b) => b.id === 'recipe-air')!.gainDb = -1.0;

  const merged = mergeDirectorDraft({ audioDsp: baseDsp }, { audioDsp: draftDsp }, { audioDsp: liveDsp });
  expect(merged.value.audioDsp.eq.find((b) => b.id === 'recipe-air')?.gainDb).toBe(-1.0);
  expect(merged.conflicts).toContain('audioDsp.eq.recipe-air.gainDb');
});

it('custom3dProgram 作为原子版本主体合并：并发修改时保留现场版本，独立调色改动共存', () => {
  const baseProg = {
    formatVersion: 1,
    runtimeVersion: 'quickjs-three-v1',
    code: 'function build(){}',
    seed: 1,
    parameters: { len: { type: 'number', value: 1 } },
    textureSlots: {},
    cameraControl: 'host',
    digest: 'rev-base',
  };
  const draftProg = { ...baseProg, code: 'function build(){ /* ai */ }', digest: 'rev-ai' };
  const liveProg = { ...baseProg, code: 'function build(){ /* manual */ }', digest: 'rev-live' };

  const merged = mergeDirectorDraft(
    { palette: { bg: '#000' }, custom3dProgram: baseProg },
    { palette: { bg: '#112233' }, custom3dProgram: draftProg },
    { palette: { bg: '#000' }, custom3dProgram: liveProg }
  );
  expect(merged.value.palette.bg).toBe('#112233');
  expect(merged.value.custom3dProgram.digest).toBe('rev-live');
  expect(merged.conflicts).toEqual(['custom3dProgram']);
});
