import { createAudioDspForRecipe } from '@prismreel/shared';
import type { AudioDspSpatialAlgorithm } from '@prismreel/shared';

import { AudioFxProcessorChain, resolveAudioFxState } from '../../src/engine/audio/audio-fx-graph';
import { encodeAudioBufferToWav, renderOfflineMusicAudioWav } from '../../src/engine/audio/offline-audio-renderer';

interface SampleSpec {
  id: string;
  sampleRate: number;
  channels: number;
  durationSec: number;
}

interface RenderedCase {
  sampleId: string;
  caseId: string;
  sampleRate: number;
  channels: number;
  durationSec: number;
  wavBase64: string;
}

interface AuditRunOutput {
  deviceSampleRate: number;
  cases: RenderedCase[];
}

const bytesToBase64 = (bytes: Uint8Array): string => {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
};

const createDeterministicBuffer = (spec: SampleSpec): AudioBuffer => {
  const length = Math.round(spec.sampleRate * spec.durationSec);
  const ctx = new OfflineAudioContext(spec.channels, length, spec.sampleRate);
  const buffer = ctx.createBuffer(spec.channels, length, spec.sampleRate);
  const left = buffer.getChannelData(0);
  const right = spec.channels > 1 ? buffer.getChannelData(1) : null;

  for (let i = 0; i < length; i += 1) {
    const t = i / spec.sampleRate;
    let l = 0;
    let r = 0;
    if (spec.id.startsWith('master-loud')) {
      // 模拟现代商业流行母带：低频底鼓脉冲 + 居中人声基频 + 立体声分化织体 + 高频空气感，整体高响度
      const beatPhase = (t * 2) % 1;
      const kickEnv = Math.exp(-beatPhase * 12);
      const kick = Math.sin(2 * Math.PI * (52 + 85 * Math.exp(-beatPhase * 28)) * beatPhase) * kickEnv * 0.62;
      const sub = Math.sin(2 * Math.PI * 65 * t) * 0.24;
      const vocal =
        (Math.sin(2 * Math.PI * 330 * t) * 0.28 +
          Math.sin(2 * Math.PI * 660 * t + 0.4) * 0.18 +
          Math.sin(2 * Math.PI * 2400 * t + 1.1) * 0.14) *
        (0.75 + 0.25 * Math.sin(2 * Math.PI * 1.2 * t));
      const padL = Math.sin(2 * Math.PI * 523.25 * t) * 0.22 + Math.sin(2 * Math.PI * 8800 * t) * 0.08;
      const padR = Math.sin(2 * Math.PI * 659.25 * t + 0.7) * 0.22 + Math.sin(2 * Math.PI * 9400 * t) * 0.08;
      // 轻度软限幅塑造成近似商业母带高响度分布（-9 ~ -10 LUFS，峰值 ~ -0.5 dBFS）
      l = Math.tanh((kick + sub + vocal + padL) * 1.45) * 0.94;
      r = Math.tanh((kick + sub + vocal + padR) * 1.45) * 0.94;
    } else if (spec.id === 'quiet-passage-48k') {
      const melody = Math.sin(2 * Math.PI * 293.66 * t) * 0.055 + Math.sin(2 * Math.PI * 587.33 * t) * 0.03;
      const shimmerL = Math.sin(2 * Math.PI * 1760 * t) * 0.018;
      const shimmerR = Math.sin(2 * Math.PI * 1975.5 * t) * 0.018;
      l = melody + shimmerL;
      r = melody + shimmerR;
    } else if (spec.id === 'stereo-sep-48k') {
      const centerBass = Math.sin(2 * Math.PI * 80 * t) * 0.28;
      l = centerBass + Math.sin(2 * Math.PI * 440 * t) * 0.45;
      r = centerBass + Math.sin(2 * Math.PI * 660 * t) * 0.45;
    } else if (spec.id === 'antiphase-48k') {
      const wave = Math.sin(2 * Math.PI * 440 * t) * 0.45;
      l = wave;
      r = -wave;
    } else if (spec.id === 'mono-44k') {
      l = Math.sin(2 * Math.PI * 330 * t) * 0.4 + Math.sin(2 * Math.PI * 110 * t) * 0.25;
      r = l;
    }
    left[i] = l;
    if (right) right[i] = r;
  }
  return buffer;
};

const renderDirectBypass = async (sourceBuffer: AudioBuffer, targetSampleRate: number): Promise<Uint8Array> => {
  const totalSamples = Math.max(1, Math.ceil(sourceBuffer.duration * targetSampleRate));
  const ctx = new OfflineAudioContext(2, totalSamples, targetSampleRate);
  const src = ctx.createBufferSource();
  src.buffer = sourceBuffer;
  src.connect(ctx.destination);
  src.start(0);
  const rendered = await ctx.startRendering();
  return encodeAudioBufferToWav(rendered);
};

const renderChainOff = async (sourceBuffer: AudioBuffer, targetSampleRate: number): Promise<Uint8Array> => {
  const totalSamples = Math.max(1, Math.ceil(sourceBuffer.duration * targetSampleRate));
  const ctx = new OfflineAudioContext(2, totalSamples, targetSampleRate);
  const src = ctx.createBufferSource();
  src.buffer = sourceBuffer;
  const fx = new AudioFxProcessorChain(ctx);
  fx.applyState(resolveAudioFxState({ preset: 'off', intensity: 0 }), false);
  src.connect(fx.inputNode);
  fx.outputNode.connect(ctx.destination);
  src.start(0);
  const rendered = await ctx.startRendering();
  fx.dispose();
  return encodeAudioBufferToWav(rendered);
};

/**
 * 在真实 Chromium Web Audio 环境下，对现行音频处理图和离线渲染管线执行基线采样。
 */
export const runBaseline = async (): Promise<AuditRunOutput> => {
  const liveCtx = new AudioContext();
  const deviceSampleRate = liveCtx.sampleRate;
  await liveCtx.close();

  const specs: SampleSpec[] = [
    { id: 'master-loud-48k', sampleRate: 48_000, channels: 2, durationSec: 6 },
    { id: 'master-loud-44k', sampleRate: 44_100, channels: 2, durationSec: 6 },
    { id: 'quiet-passage-48k', sampleRate: 48_000, channels: 2, durationSec: 6 },
    { id: 'stereo-sep-48k', sampleRate: 48_000, channels: 2, durationSec: 6 },
    { id: 'antiphase-48k', sampleRate: 48_000, channels: 2, durationSec: 4 },
    { id: 'mono-44k', sampleRate: 44_100, channels: 1, durationSec: 4 },
  ];

  const cases: RenderedCase[] = [];
  const push = (
    sample: SampleSpec,
    caseId: string,
    wav: Uint8Array,
    sampleRate = sample.sampleRate,
    durationSec = sample.durationSec
  ) => {
    cases.push({
      sampleId: sample.id,
      caseId,
      sampleRate,
      channels: 2,
      durationSec,
      wavBase64: bytesToBase64(wav),
    });
  };

  for (const spec of specs) {
    const buffer = createDeterministicBuffer(spec);
    push(spec, 'raw-source', encodeAudioBufferToWav(buffer), spec.sampleRate, spec.durationSec);
    push(spec, 'true-bypass-same-sr', await renderDirectBypass(buffer, spec.sampleRate), spec.sampleRate);
    push(spec, 'engine-off-same-sr', await renderChainOff(buffer, spec.sampleRate), spec.sampleRate);

    const noFadeTrim = { startSec: 0, endSec: spec.durationSec, fadeInSec: 0, fadeOutSec: 0 };
    const offExportWav = await renderOfflineMusicAudioWav({
      sourceBuffer: buffer,
      trim: noFadeTrim,
      fxPreset: 'off',
      fxIntensity: 0,
      playbackRate: 1,
    });
    push(spec, 'offline-off-nofade', offExportWav, 48_000, spec.durationSec);

    const orbitExportWav = await renderOfflineMusicAudioWav({
      sourceBuffer: buffer,
      trim: noFadeTrim,
      fxPreset: '8d-orbit',
      fxIntensity: 0.72,
      playbackRate: 1,
    });
    push(spec, 'offline-8d-nofade', orbitExportWav, 48_000, spec.durationSec);

    // 四路 8D 空间算法横向实测（stereo-pan / hrtf-mono / hrtf-dual / parallel-blend）
    if (
      spec.id === 'master-loud-48k' ||
      spec.id === 'stereo-sep-48k' ||
      spec.id === 'antiphase-48k' ||
      spec.id === 'mono-44k'
    ) {
      const algorithms: readonly AudioDspSpatialAlgorithm[] = [
        'stereo-pan',
        'hrtf-mono',
        'hrtf-dual',
        'parallel-blend',
      ];
      for (const algo of algorithms) {
        const dsp = createAudioDspForRecipe('8d-orbit', 0.72, 1);
        dsp.spatial.algorithm = algo;
        const wav = await renderOfflineMusicAudioWav({
          sourceBuffer: buffer,
          trim: noFadeTrim,
          audioDsp: dsp,
        });
        push(spec, `8d-algo-${algo}`, wav, 48_000, spec.durationSec);
      }
    }

    if (spec.id === 'master-loud-48k') {
      const trimFade = { startSec: 1, endSec: 5, fadeInSec: 0.5, fadeOutSec: 0.5 };
      const orbitTrimWav = await renderOfflineMusicAudioWav({
        sourceBuffer: buffer,
        trim: trimFade,
        fxPreset: '8d-orbit',
        fxIntensity: 0.72,
        playbackRate: 1,
      });
      push(spec, 'offline-8d-trim-fade', orbitTrimWav, 48_000, 4);

      const slowedTrimWav = await renderOfflineMusicAudioWav({
        sourceBuffer: buffer,
        trim: trimFade,
        fxPreset: 'slowed-reverb',
        fxIntensity: 0.72,
        playbackRate: 0.86,
      });
      push(spec, 'offline-slowed-trim-fade', slowedTrimWav, 48_000, 4 / 0.86);
    }
  }

  return { deviceSampleRate, cases };
};
