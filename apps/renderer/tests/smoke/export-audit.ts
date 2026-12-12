import { DEFAULT_MUSIC_VISUAL_SCENE } from '@prismreel/shared';
import type { MusicVisualScene } from '@prismreel/shared';
import { OffscreenMusicCompositor } from '../../src/engine/export/offscreen-compositor';
import { runMp4Export, ExportCanceledError } from '../../src/engine/export/mp4-session';
import { encodePcmChannelsToWav } from '../../src/engine/audio/offline-audio-renderer';
import type { ExportTaskHandle } from '../../src/types';

const scene: MusicVisualScene = {
  ...DEFAULT_MUSIC_VISUAL_SCENE,
  shaderId: 'custom',
  foregroundMode: 'minimal-cinema',
  lyricStyle: 'hidden',
  postFx: { preset: 'clean', bloom: 0, grain: 0, chromaticOnBeat: 0, cameraPunch: 0 },
  vignette: 36,
  customFragmentShader: `#version 300 es
precision highp float;
uniform vec2 uRes;
out vec4 color;
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  color = vec4(uv.y > 0.5 ? (uv.x < 0.5 ? vec3(1,0,0) : vec3(0,1,0)) : (uv.x < 0.5 ? vec3(0,0,1) : vec3(1)), 1.0);
}`,
};

/** 通过生产预加载、离屏合成器、帧端口与主进程编码一个带已知色块和音轨的短片。 */
export const run = async (size: number, cancel: boolean) => {
  const compositor = new OffscreenMusicCompositor();
  try {
    const dims = { width: size, height: size, logicalWidth: size, logicalHeight: size, pixelRatio: 1 };
    const format = compositor.resolvePixelFormat(dims);
    const expected = size % 8 === 0 ? 'yuv420p' : 'rgba';
    if (format !== expected) throw new Error('实际像素格式 ' + format + '，期望 ' + expected);
    const overlay = { trackTitle: '', artist: '', channelWatermark: '', enable8D: false, lyrics: [] };
    const audio = {
      bass: 0,
      mid: 0,
      high: 0,
      beat: 0,
      pan: 0,
      spectrum: [],
      durationSec: 0.2,
      trimStartSec: 0,
      trimEndSec: 0.2,
    };
    const pcm = Float32Array.from({ length: 8820 }, (_, i) => 0.3 * Math.sin((i * 2 * Math.PI * 440) / 44100));
    const task: ExportTaskHandle = runMp4Export({
      start: {
        width: size,
        height: size,
        fps: 30,
        durationSec: 0.2,
        preferHardwareEncoder: false,
        pixelFormat: format,
        suggestedFileName: 'audit-' + format,
      },
      prepareAudio: async () => {
        await compositor.prepareScene(scene);
        return { mode: 'rendered-wav', wavBytes: encodePcmChannelsToWav(pcm, pcm, 44100) };
      },
      produceFrame: async (seq, t) => {
        if (cancel && seq === 2) await task.cancel();
        return format === 'rgba'
          ? compositor.renderRgbaFrame(t, audio, scene, overlay, dims)
          : compositor.renderYuvFrame(t, audio, scene, overlay, dims);
      },
      onProgress: () => {},
    });
    try {
      return (await task.promise).outputPath;
    } catch (error) {
      if (cancel && error instanceof ExportCanceledError) return null;
      throw error;
    }
  } finally {
    compositor.dispose();
  }
};
