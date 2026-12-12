import { it, expect } from '@rstest/core';
import { decodeLrcBytes } from '../src';
it('UTF-8、GBK、UTF-16 LE 和 BE 均能还原中文字', () => {
  for (const bytes of [
    new TextEncoder().encode('中文'),
    [0xd6, 0xd0, 0xce, 0xc4],
    [255, 254, 45, 78, 135, 101],
    [254, 255, 78, 45, 101, 135],
  ])
    expect(decodeLrcBytes(Uint8Array.from(bytes))).toBe('中文');
});
