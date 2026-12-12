import { expect, it } from '@rstest/core';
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
