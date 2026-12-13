import { describe, expect, it } from '@rstest/core';

import { resolveWebCodecsBitrate, resolveWebCodecsCodecCandidates } from '../../src/engine/export/webcodecs-session';

describe('WebCodecs H.264 编码参数与等级探测规则', () => {
  it('按实际宏块速率动态选择 H.264 等级：1080p30 走 Level 4.0，1080p60 优先 Level 4.2，4K60 升至 Level 5.1+', () => {
    const hd30 = resolveWebCodecsCodecCandidates(1920, 1080, 30);
    expect(hd30[0]).toBe('avc1.640028');

    const hd60 = resolveWebCodecsCodecCandidates(1920, 1080, 60);
    expect(hd60[0]).toBe('avc1.64002a');
    expect(hd60).not.toContain('avc1.640028');

    const uhd60 = resolveWebCodecsCodecCandidates(3840, 2160, 60);
    expect(uhd60[0]).toBe('avc1.640033');
  });

  it('三档画质码率与 2 秒 GOP 间隔与主进程 FFmpeg 保持一致', () => {
    expect(resolveWebCodecsBitrate('standard', 30)).toEqual({ bitrate: 4_500_000, gopFrames: 60 });
    expect(resolveWebCodecsBitrate('high', 60)).toEqual({ bitrate: 11_000_000, gopFrames: 120 });
    expect(resolveWebCodecsBitrate('master', 60)).toEqual({ bitrate: 18_000_000, gopFrames: 120 });
  });
});
