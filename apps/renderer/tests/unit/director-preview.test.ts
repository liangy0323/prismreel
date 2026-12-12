import { expect, it } from '@rstest/core';

import {
  alignSurrogateBoundary,
  directorMarkdown,
  preprocessMarkdown,
} from '../../src/components/business/director-message-markdown/markdown';
import {
  detectLocalImagePathsInText,
  removeDetectedPathFromText,
} from '../../src/components/business/prompt-composer/utils/local-path-detector';
import {
  findLoudestWindow,
  formatPreciseTimecode,
  formatTimecode,
  parseDurationLabel,
  resolvePromptAspectRatio,
} from '../../src/views/music-visual/data/preview';
import { measureWaveformPeaks } from '../../src/views/music-visual/data/waveform';
import { findLyricIndex, parseLrc } from '../../src/views/music-visual/data/lyrics';

it('在流式片段中补齐围栏、行内代码和加粗，完整消息保留原文', () => {
  const tick = String.fromCharCode(96);
  const fence = tick.repeat(3);
  const code = fence + 'ts\nconst value = 2;';
  expect(preprocessMarkdown(code, true)).toBe(code + '\n' + fence);
  expect(preprocessMarkdown(code, false)).toBe(code);
  expect(preprocessMarkdown('**量化参数', true)).toBe('**量化参数**');
  expect(preprocessMarkdown(tick + '当前值', true)).toBe(tick + '当前值' + tick);
  expect(alignSurrogateBoundary('A🎬B', 2)).toBe(3);
});

it('Markdown 只允许复制 HTTPS 链接，拒绝危险协议、原始 HTML 与外链图片', () => {
  const format = (target: string): string => directorMarkdown.render('[原文](' + target + ')');
  const allowed = format('https://example.com/a?b=c&d=e');
  expect(allowed).toContain('data-copy-url="https://example.com/a?b=c&amp;d=e"');
  expect(allowed).not.toContain(' href=');

  for (const target of [
    'javascript:alert%281%29',
    'jav&#x61;script:alert%281%29',
    'data:text/html,abc',
    'file:///D:/test.jpg',
    'http://example.com',
    '//example.com',
  ]) {
    expect(format(target)).not.toContain('<a');
  }

  expect(directorMarkdown.render('<img src=x onerror=alert(1)>')).toContain('&lt;img');
  expect(directorMarkdown.render('![图片](https://example.com/example.jpg)')).not.toContain('<img');
});

it('只提示本地图片绝对路径，去重且仅在显式确认后从提示词删除', () => {
  const quoted = '"D:\\我的素材\\封 面.PNG"';
  const text = [
    '导入这张图',
    quoted,
    '/tmp/cover.webp /tmp/cover.webp',
    'https://example.com/remote.jpg D:\\music.mp3',
  ].join('\n');
  const paths = detectLocalImagePathsInText(text);
  expect(paths.map((path) => path.fileName)).toEqual(['封 面.PNG', 'cover.webp']);
  expect(paths[0]?.rawMatch).toBe(quoted);
  expect(removeDetectedPathFromText(text, quoted)).toBe(text.replace(quoted + '\n', ''));
  expect(detectLocalImagePathsInText('封面.jpg')).toEqual([]);
});

it('从波形查找最大能量窗口，处理空波形和无效时间码', () => {
  expect(formatTimecode(65.75)).toBe('01:05');
  expect(formatPreciseTimecode(65.75)).toBe('01:05.75');
  expect(formatTimecode(Number.NaN)).toBe('00:00');
  expect(parseDurationLabel('03:30')).toBe(210);
  expect(parseDurationLabel('无时长')).toBe(180);
  expect(findLoudestWindow([0, 0, 1, 1, 0, 0], 12, 4)).toEqual({ startSec: 4, endSec: 8 });
  expect(findLoudestWindow([], 5, 10)).toEqual({ startSec: 0, endSec: 5 });
});

it('按原始 LRC 精度匹配播放位置，忽略元数据和无时间戳歌词', () => {
  const lines = parseLrc('[ti:曲名]\n[offset:100]\n[00:03.456][00:01.20]同一句\n只有文字\n[00:05.0]');
  expect(lines).toEqual([
    { timeSec: 1.1, text: '同一句' },
    { timeSec: 3.356, text: '同一句' },
  ]);
  expect(findLyricIndex(lines, 0)).toBe(-1);
  expect(findLyricIndex(lines, 1.1)).toBe(0);
  expect(findLyricIndex(lines, 4.9)).toBe(1);
});

it('从多声道 PCM 得到静音和强弱不同的波形峰值', () => {
  const left = new Float32Array([0, 0, 0.25, -0.1, 0.5, 0]);
  const right = new Float32Array([0, 0, -0.12, 0, -1, 0.25]);
  expect(measureWaveformPeaks([left, right], 3)).toEqual([0, 0.25, 1]);
  expect(measureWaveformPeaks([new Float32Array(6)], 3)).toEqual([0, 0, 0]);
  expect(measureWaveformPeaks([], 3)).toEqual([]);
});

it('立项时只采纳无冲突的明确画幅', () => {
  expect(resolvePromptAspectRatio('适配 9：16 竖屏')).toBe('9:16');
  expect(resolvePromptAspectRatio('同时支持 9:16 和 16:9')).toBeUndefined();
});

it('同一毫秒出现的原文与译文在同一字幕提示中保存，空行不会覆盖原文', () => {
  expect(parseLrc('[00:00.123]雨落\n[00:00.123]Rain falls\n[00:00.123]\n[00:01.001]')).toEqual([
    { timeSec: 0.123, text: '雨落', translation: 'Rain falls' },
  ]);
});

it('统一解析增强逐字、偏移、翻译和纯文本，前奏没有当前句', () => {
  const lines = parseLrc('[offset:250]\n[00:02.00]<00:02.00>江<00:02.50>南<00:03.00>\n[00:02.00]South');
  expect(lines).toHaveLength(1);
  expect(lines[0]).toMatchObject({ timeSec: 1.75, text: '江南', translation: 'South' });
  expect(lines[0]?.words?.[0]?.startSec).toBe(1.75);
  expect(findLyricIndex(lines, 1)).toBe(-1);
  expect(findLyricIndex(lines, 1.75)).toBe(0);
  expect(parseLrc('灯火\n小桥').map((x) => x.text)).toEqual(['灯火', '小桥']);
});
