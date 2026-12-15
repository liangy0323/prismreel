import {
  AUDIO_DSP_AMBIENCE_KINDS,
  AUDIO_DSP_EQ_FILTER_TYPES,
  AUDIO_DSP_LIMITS,
  AUDIO_DSP_MODULATION_TARGETS,
  AUDIO_DSP_SPATIAL_ALGORITHMS,
  AUDIO_DSP_SPATIAL_MODES,
  AUDIO_DSP_SPEC_VERSION,
  createAudioDspForRecipe,
  createNeutralAudioDsp,
} from '../../constants/modules/audio-dsp';
import { MUSIC_AUDIO_FX_PRESET_IDS } from '../../constants/modules/music-visual';
import type {
  AudioDspAmbienceItem,
  AudioDspCollectionPatch,
  AudioDspEqBand,
  AudioDspModulationItem,
  AudioDspMutationInput,
  AudioDspPatch,
  AudioDspSpec,
  AudioDspValidationIssue,
  AudioTimingSummary,
} from '../../types/modules/audio-dsp';
import type { MusicAudioFxPreset } from '../../types/modules/music-visual';

const STABLE_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,39}$/;

const isRecord = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const isFiniteNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isInRange = (v: unknown, min: number, max: number): v is number => isFiniteNum(v) && v >= min && v <= max;

const checkRange = (
  issues: AudioDspValidationIssue[],
  field: string,
  value: unknown,
  min: number,
  max: number
): void => {
  if (!isInRange(value, min, max)) {
    issues.push({ field, message: `数值应在 ${min} 到 ${max} 之间（收到 ${String(value)}）。` });
  }
};

const checkOneOf = <T extends string>(
  issues: AudioDspValidationIssue[],
  field: string,
  value: unknown,
  allowed: readonly T[]
): void => {
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) {
    issues.push({ field, message: `取值仅支持 ${allowed.join('、')}。` });
  }
};

const checkId = (issues: AudioDspValidationIssue[], field: string, value: unknown): void => {
  if (typeof value !== 'string' || !STABLE_ID_RE.test(value)) {
    issues.push({ field, message: 'ID 须为 1~40 位字母、数字、短横线或下划线，且以字母或数字开头。' });
  }
};

/**
 * 严格校验完整或待持久化的 `AudioDspSpec` 对象，返回所有字段级错误，绝不静默吞掉未知版本或非法范围。
 */
export const validateAudioDsp = (raw: unknown): AudioDspValidationIssue[] => {
  const issues: AudioDspValidationIssue[] = [];
  if (!isRecord(raw)) {
    return [{ field: 'audioDsp', message: '声场配置必须为对象。' }];
  }
  if (raw.version !== AUDIO_DSP_SPEC_VERSION) {
    return [
      {
        field: 'version',
        message: `不支持的声场配置版本（仅支持版本 ${AUDIO_DSP_SPEC_VERSION}，收到 ${String(raw.version)}）。`,
      },
    ];
  }

  const recipe = raw.recipe;
  if (
    recipe !== 'custom' &&
    (typeof recipe !== 'string' || !(MUSIC_AUDIO_FX_PRESET_IDS as readonly string[]).includes(recipe))
  ) {
    issues.push({ field: 'recipe', message: '起始配方标识无效。' });
  }
  checkRange(issues, 'intensity', raw.intensity, 0, 1);
  if (raw.customized !== undefined && typeof raw.customized !== 'boolean') {
    issues.push({ field: 'customized', message: 'customized 必须为布尔值。' });
  }

  // time
  if (!isRecord(raw.time)) {
    issues.push({ field: 'time', message: '缺少 time 配置。' });
  } else {
    checkRange(
      issues,
      'time.playbackRate',
      raw.time.playbackRate,
      AUDIO_DSP_LIMITS.minPlaybackRate,
      AUDIO_DSP_LIMITS.maxPlaybackRate
    );
  }

  // eq
  const eqIds = new Set<string>();
  if (!Array.isArray(raw.eq)) {
    issues.push({ field: 'eq', message: 'eq 必须为数组。' });
  } else {
    if (raw.eq.length > AUDIO_DSP_LIMITS.maxEqBands) {
      issues.push({ field: 'eq', message: `EQ 频段数量不能超过 ${AUDIO_DSP_LIMITS.maxEqBands} 段。` });
    }
    raw.eq.forEach((item, index) => {
      const prefix = `eq[${index}]`;
      if (!isRecord(item)) {
        issues.push({ field: prefix, message: 'EQ 频段必须为对象。' });
        return;
      }
      checkId(issues, `${prefix}.id`, item.id);
      if (typeof item.id === 'string') {
        if (eqIds.has(item.id)) issues.push({ field: `${prefix}.id`, message: `EQ 频段 ID 重复：${item.id}` });
        eqIds.add(item.id);
      }
      checkOneOf(issues, `${prefix}.type`, item.type, AUDIO_DSP_EQ_FILTER_TYPES);
      checkRange(issues, `${prefix}.freqHz`, item.freqHz, AUDIO_DSP_LIMITS.minFreqHz, AUDIO_DSP_LIMITS.maxFreqHz);
      checkRange(issues, `${prefix}.gainDb`, item.gainDb, AUDIO_DSP_LIMITS.minEqGainDb, AUDIO_DSP_LIMITS.maxEqGainDb);
      checkRange(issues, `${prefix}.q`, item.q, AUDIO_DSP_LIMITS.minEqQ, AUDIO_DSP_LIMITS.maxEqQ);
      if (item.enabled !== undefined && typeof item.enabled !== 'boolean') {
        issues.push({ field: `${prefix}.enabled`, message: 'enabled 必须为布尔值。' });
      }
    });
  }

  // spatial
  if (!isRecord(raw.spatial)) {
    issues.push({ field: 'spatial', message: '缺少 spatial 配置。' });
  } else {
    checkOneOf(issues, 'spatial.mode', raw.spatial.mode, AUDIO_DSP_SPATIAL_MODES);
    checkOneOf(issues, 'spatial.algorithm', raw.spatial.algorithm, AUDIO_DSP_SPATIAL_ALGORITHMS);
    checkRange(
      issues,
      'spatial.periodSec',
      raw.spatial.periodSec,
      AUDIO_DSP_LIMITS.minSpatialPeriodSec,
      AUDIO_DSP_LIMITS.maxSpatialPeriodSec
    );
    checkRange(issues, 'spatial.phaseRad', raw.spatial.phaseRad, -Math.PI * 2, Math.PI * 2);
    checkRange(issues, 'spatial.azimuthDeg', raw.spatial.azimuthDeg, -180, 180);
    checkRange(issues, 'spatial.elevationDeg', raw.spatial.elevationDeg, -60, 60);
    checkRange(issues, 'spatial.radiusX', raw.spatial.radiusX, 0.3, 3.0);
    checkRange(issues, 'spatial.radiusZ', raw.spatial.radiusZ, 0.3, 3.0);
    checkRange(issues, 'spatial.spreadDeg', raw.spatial.spreadDeg, 0, 90);
    checkRange(issues, 'spatial.depth', raw.spatial.depth, 0, 1);
    checkRange(issues, 'spatial.dryBlend', raw.spatial.dryBlend, 0, 1);
    if (raw.spatial.subAnchorHz !== 0) {
      checkRange(issues, 'spatial.subAnchorHz', raw.spatial.subAnchorHz, 60, 250);
    }
    checkRange(issues, 'spatial.rolloff', raw.spatial.rolloff, 0, 1.2);
  }

  // reverb
  if (!isRecord(raw.reverb)) {
    issues.push({ field: 'reverb', message: '缺少 reverb 配置。' });
  } else {
    if (typeof raw.reverb.enabled !== 'boolean') {
      issues.push({ field: 'reverb.enabled', message: 'reverb.enabled 必须为布尔值。' });
    }
    checkRange(issues, 'reverb.wetMix', raw.reverb.wetMix, 0, AUDIO_DSP_LIMITS.maxReverbWetMix);
    checkRange(issues, 'reverb.dryGain', raw.reverb.dryGain, 0, 1.2);
    checkRange(
      issues,
      'reverb.decaySec',
      raw.reverb.decaySec,
      AUDIO_DSP_LIMITS.minReverbDecaySec,
      AUDIO_DSP_LIMITS.maxReverbDecaySec
    );
    checkRange(issues, 'reverb.preDelayMs', raw.reverb.preDelayMs, 0, AUDIO_DSP_LIMITS.maxReverbPreDelayMs);
    checkRange(issues, 'reverb.roomSize', raw.reverb.roomSize, 0.1, 1);
    checkRange(issues, 'reverb.earlyLevel', raw.reverb.earlyLevel, 0, 1);
    checkRange(issues, 'reverb.damping', raw.reverb.damping, 0, 1);
    checkRange(issues, 'reverb.lowCutHz', raw.reverb.lowCutHz, 40, 800);
    checkRange(issues, 'reverb.seed', raw.reverb.seed, 1, 2_147_483_646);
  }

  // delay
  if (!isRecord(raw.delay)) {
    issues.push({ field: 'delay', message: '缺少 delay 配置。' });
  } else {
    if (typeof raw.delay.enabled !== 'boolean') {
      issues.push({ field: 'delay.enabled', message: 'delay.enabled 必须为布尔值。' });
    }
    checkOneOf(issues, 'delay.mode', raw.delay.mode, ['stereo', 'ping-pong'] as const);
    checkRange(
      issues,
      'delay.timeSec',
      raw.delay.timeSec,
      AUDIO_DSP_LIMITS.minDelayTimeSec,
      AUDIO_DSP_LIMITS.maxDelayTimeSec
    );
    checkRange(issues, 'delay.feedback', raw.delay.feedback, 0, AUDIO_DSP_LIMITS.maxDelayFeedback);
    checkRange(issues, 'delay.filterHz', raw.delay.filterHz, 400, 16_000);
    checkRange(issues, 'delay.wetMix', raw.delay.wetMix, 0, AUDIO_DSP_LIMITS.maxDelayWetMix);
  }

  // color
  if (!isRecord(raw.color)) {
    issues.push({ field: 'color', message: '缺少 color 配置。' });
  } else {
    checkRange(issues, 'color.stereoWidth', raw.color.stereoWidth, 0, 2);
    checkRange(issues, 'color.saturation', raw.color.saturation, 0, 1);
    checkRange(
      issues,
      'color.outputGainDb',
      raw.color.outputGainDb,
      AUDIO_DSP_LIMITS.minOutputGainDb,
      AUDIO_DSP_LIMITS.maxOutputGainDb
    );
    if (typeof raw.color.autoMakeup !== 'boolean') {
      issues.push({ field: 'color.autoMakeup', message: 'color.autoMakeup 必须为布尔值。' });
    }
  }

  // dynamics
  if (!isRecord(raw.dynamics)) {
    issues.push({ field: 'dynamics', message: '缺少 dynamics 配置。' });
  } else {
    if (typeof raw.dynamics.enabled !== 'boolean') {
      issues.push({ field: 'dynamics.enabled', message: 'dynamics.enabled 必须为布尔值。' });
    }
    checkRange(issues, 'dynamics.thresholdDb', raw.dynamics.thresholdDb, -36, -2);
    checkRange(issues, 'dynamics.ratio', raw.dynamics.ratio, 1, 12);
    checkRange(issues, 'dynamics.attackMs', raw.dynamics.attackMs, 1, 100);
    checkRange(issues, 'dynamics.releaseMs', raw.dynamics.releaseMs, 30, 500);
  }

  // modulation
  const modIds = new Set<string>();
  if (!Array.isArray(raw.modulation)) {
    issues.push({ field: 'modulation', message: 'modulation 必须为数组。' });
  } else {
    if (raw.modulation.length > AUDIO_DSP_LIMITS.maxModulations) {
      issues.push({ field: 'modulation', message: `调制器数量不能超过 ${AUDIO_DSP_LIMITS.maxModulations} 路。` });
    }
    raw.modulation.forEach((item, index) => {
      const prefix = `modulation[${index}]`;
      if (!isRecord(item)) {
        issues.push({ field: prefix, message: '调制器必须为对象。' });
        return;
      }
      checkId(issues, `${prefix}.id`, item.id);
      if (typeof item.id === 'string') {
        if (modIds.has(item.id)) issues.push({ field: `${prefix}.id`, message: `调制器 ID 重复：${item.id}` });
        modIds.add(item.id);
      }
      checkOneOf(issues, `${prefix}.target`, item.target, AUDIO_DSP_MODULATION_TARGETS);
      if (item.target === 'eq.freq') {
        if (typeof item.targetId !== 'string' || !eqIds.has(item.targetId)) {
          issues.push({
            field: `${prefix}.targetId`,
            message: `调制目标 EQ 频段不存在：${String(item.targetId ?? '')}`,
          });
        }
      }
      checkOneOf(issues, `${prefix}.waveform`, item.waveform, ['sine', 'triangle'] as const);
      checkRange(issues, `${prefix}.periodSec`, item.periodSec, 0.15, 60);
      checkRange(issues, `${prefix}.depth`, item.depth, 0, 1);
      checkRange(issues, `${prefix}.phaseRad`, item.phaseRad, -Math.PI * 2, Math.PI * 2);
      if (item.enabled !== undefined && typeof item.enabled !== 'boolean') {
        issues.push({ field: `${prefix}.enabled`, message: 'enabled 必须为布尔值。' });
      }
    });
  }

  // ambience
  const ambIds = new Set<string>();
  if (!Array.isArray(raw.ambience)) {
    issues.push({ field: 'ambience', message: 'ambience 必须为数组。' });
  } else {
    if (raw.ambience.length > AUDIO_DSP_LIMITS.maxAmbienceLayers) {
      issues.push({ field: 'ambience', message: `环境声层数量不能超过 ${AUDIO_DSP_LIMITS.maxAmbienceLayers} 路。` });
    }
    raw.ambience.forEach((item, index) => {
      const prefix = `ambience[${index}]`;
      if (!isRecord(item)) {
        issues.push({ field: prefix, message: '环境声层必须为对象。' });
        return;
      }
      checkId(issues, `${prefix}.id`, item.id);
      if (typeof item.id === 'string') {
        if (ambIds.has(item.id)) issues.push({ field: `${prefix}.id`, message: `环境声层 ID 重复：${item.id}` });
        ambIds.add(item.id);
      }
      checkOneOf(issues, `${prefix}.kind`, item.kind, AUDIO_DSP_AMBIENCE_KINDS);
      checkRange(
        issues,
        `${prefix}.levelDb`,
        item.levelDb,
        AUDIO_DSP_LIMITS.minAmbienceLevelDb,
        AUDIO_DSP_LIMITS.maxAmbienceLevelDb
      );
      checkRange(issues, `${prefix}.lowCutHz`, item.lowCutHz, 20, 4_000);
      checkRange(issues, `${prefix}.highCutHz`, item.highCutHz, 400, 20_000);
      if (isFiniteNum(item.lowCutHz) && isFiniteNum(item.highCutHz) && item.lowCutHz >= item.highCutHz) {
        issues.push({ field: `${prefix}.lowCutHz`, message: 'lowCutHz 必须小于 highCutHz。' });
      }
      checkRange(issues, `${prefix}.stereoWidth`, item.stereoWidth, 0, 1.5);
      checkRange(issues, `${prefix}.seed`, item.seed, 1, 2_147_483_646);
      if (item.enabled !== undefined && typeof item.enabled !== 'boolean') {
        issues.push({ field: `${prefix}.enabled`, message: 'enabled 必须为布尔值。' });
      }
    });
  }

  return issues;
};

/**
 * 深拷贝并补齐可选默认布尔值，确保返回干净不可共享引用的 `AudioDspSpec`。
 */
export const normalizeAudioDsp = (spec: AudioDspSpec): AudioDspSpec => ({
  version: AUDIO_DSP_SPEC_VERSION,
  recipe: spec.recipe,
  intensity: spec.intensity,
  customized: Boolean(spec.customized),
  time: { playbackRate: spec.time.playbackRate },
  eq: spec.eq.map((band) => ({ ...band, enabled: band.enabled !== false })),
  spatial: { ...spec.spatial },
  reverb: { ...spec.reverb },
  delay: { ...spec.delay },
  color: { ...spec.color },
  dynamics: { ...spec.dynamics },
  modulation: spec.modulation.map((mod) => ({ ...mod, enabled: mod.enabled !== false })),
  ambience: spec.ambience.map((amb) => ({ ...amb, enabled: amb.enabled !== false })),
});

/**
 * 从工程舞台或旧版平铺字段解析当前唯一生效的 `AudioDspSpec`。
 *
 * - 若存在 `audioDsp`，直接校验并作为唯一执行来源（不重新套配方）；
 * - 历史工程缺少 `audioDsp` 时，按旧字段 `audioFxPreset / audioFxIntensity / playbackRate` 无损展开，
 *   仅在缺少旧预设时回退 `enable8D`，绝不改写原始快照。
 */
export const resolveEffectiveAudioDsp = (input?: {
  audioDsp?: AudioDspSpec;
  audioFxPreset?: MusicAudioFxPreset;
  audioFxIntensity?: number;
  playbackRate?: number;
  enable8D?: boolean;
}): AudioDspSpec => {
  if (input?.audioDsp) {
    const issues = validateAudioDsp(input.audioDsp);
    if (issues.length === 0) return normalizeAudioDsp(input.audioDsp);
    throw new Error(`声场配置无效（${issues[0]!.field}）：${issues[0]!.message}`);
  }
  const preset: MusicAudioFxPreset = input?.audioFxPreset ?? (input?.enable8D ? '8d-orbit' : 'off');
  const rate =
    typeof input?.playbackRate === 'number' && Number.isFinite(input.playbackRate)
      ? input.playbackRate
      : preset === 'slowed-reverb'
        ? 0.86
        : 1;
  return createAudioDspForRecipe(preset, input?.audioFxIntensity, rate);
};

const applyCollectionPatch = <T extends { id: string }>(
  label: string,
  current: readonly T[],
  patch: AudioDspCollectionPatch<T>,
  normalizeNew: (item: T) => T
): T[] => {
  if (patch.replace !== undefined) {
    if (patch.add || patch.update || patch.remove || patch.order) {
      throw new Error(`${label} 的 replace 不能与 add / update / remove / order 同时使用。`);
    }
    return patch.replace.map((item) => normalizeNew(item));
  }

  let next = current.map((item) => ({ ...item }));

  if (patch.remove?.length) {
    for (const id of patch.remove) {
      const idx = next.findIndex((item) => item.id === id);
      if (idx < 0) {
        const available = next.map((item) => item.id).join('、') || '无';
        throw new Error(`${label} 中不存在 ID「${id}」（当前可用：${available}）。`);
      }
      next.splice(idx, 1);
    }
  }

  if (patch.update?.length) {
    for (const upd of patch.update) {
      const idx = next.findIndex((item) => item.id === upd.id);
      if (idx < 0) {
        const available = next.map((item) => item.id).join('、') || '无';
        throw new Error(`${label} 中不存在 ID「${upd.id}」（当前可用：${available}），不能隐式新增。`);
      }
      next[idx] = { ...next[idx]!, ...upd };
    }
  }

  if (patch.add?.length) {
    for (const added of patch.add) {
      if (next.some((item) => item.id === added.id)) {
        throw new Error(`${label} 已存在重复 ID「${added.id}」，修改已有项请使用 update。`);
      }
      next.push(normalizeNew(added));
    }
  }

  if (patch.order !== undefined) {
    if (patch.order.length !== next.length || new Set(patch.order).size !== next.length) {
      throw new Error(`${label}.order 必须完整包含且仅包含当前全部 ID。`);
    }
    const byId = new Map(next.map((item) => [item.id, item]));
    next = patch.order.map((id) => {
      const found = byId.get(id);
      if (!found) throw new Error(`${label}.order 包含未知 ID「${id}」。`);
      return found;
    });
  }

  return next;
};

/**
 * 在当前生效 `AudioDspSpec` 基础上按严格顺序应用变更：
 * 1. `reset` 与 `preset` 互斥（同时指定抛出歧义错误）；
 * 2. 若指定 `reset` 或 `preset`，先重建基线，再叠加 `playbackRate` 与 `patch`；
 * 3. 若仅调整配方 `intensity` 且未传 `patch`，在已自定义状态下仅缩放 `recipe-*` 项与配方空间/混响参数，不抹掉用户或导演追加的独立模块；
 * 4. 变更后统一做严格 `validateAudioDsp` 校验，任何非法输入整体拒绝。
 */
export const applyAudioDspPatch = (current: AudioDspSpec, input: AudioDspMutationInput): AudioDspSpec => {
  if (input.reset && input.preset !== undefined) {
    throw new Error('reset 与 preset 互斥，请仅指定其中一个。');
  }

  let base: AudioDspSpec;
  let touchedCustom = Boolean(current.customized);

  if (input.reset) {
    base = createNeutralAudioDsp();
    touchedCustom = false;
  } else if (input.preset !== undefined) {
    base = createAudioDspForRecipe(input.preset, input.intensity, input.playbackRate);
    touchedCustom = false;
  } else if (input.intensity !== undefined && !input.patch && input.playbackRate === undefined) {
    if (current.recipe === 'off' || current.recipe === 'custom') {
      base = { ...normalizeAudioDsp(current), intensity: input.intensity };
    } else if (!current.customized) {
      base = createAudioDspForRecipe(current.recipe, input.intensity, current.time.playbackRate);
    } else {
      // 已自定义时拖动快捷强度仅重算 recipe-* 项，保留导演或用户额外追加的 EQ / 调制 / 氛围层与自由倍速。
      const scaled = createAudioDspForRecipe(current.recipe, input.intensity, current.time.playbackRate);
      const customEq = current.eq.filter((item) => !item.id.startsWith('recipe-'));
      const customAmb = current.ambience.filter((item) => !item.id.startsWith('recipe-'));
      base = {
        ...normalizeAudioDsp(current),
        intensity: input.intensity,
        eq: [...scaled.eq, ...customEq].slice(0, AUDIO_DSP_LIMITS.maxEqBands),
        ambience: [...scaled.ambience, ...customAmb].slice(0, AUDIO_DSP_LIMITS.maxAmbienceLayers),
        spatial:
          current.spatial.mode === scaled.spatial.mode
            ? {
                ...current.spatial,
                depth: scaled.spatial.depth,
                radiusX: scaled.spatial.radiusX,
                radiusZ: scaled.spatial.radiusZ,
              }
            : { ...current.spatial },
        reverb:
          current.reverb.enabled && scaled.reverb.enabled
            ? { ...current.reverb, wetMix: scaled.reverb.wetMix, dryGain: scaled.reverb.dryGain }
            : { ...current.reverb },
      };
    }
  } else {
    base = normalizeAudioDsp(current);
  }

  const next = normalizeAudioDsp(base);

  if (input.playbackRate !== undefined && input.preset === undefined) {
    next.time.playbackRate = input.playbackRate;
    if (next.recipe !== 'slowed-reverb' || Math.abs(input.playbackRate - 0.86) > 0.09) {
      touchedCustom = true;
    }
  }

  const patch: AudioDspPatch | undefined = input.patch;
  if (patch) {
    touchedCustom = true;
    if (patch.time) next.time = { ...next.time, ...patch.time };
    if (patch.eq) {
      next.eq = applyCollectionPatch<AudioDspEqBand>('eq', next.eq, patch.eq, (item) => ({
        ...item,
        gainDb: item.gainDb ?? 0,
        q: item.q ?? 1,
        enabled: item.enabled ?? true,
      }));
    }
    if (patch.spatial) {
      next.spatial = { ...next.spatial, ...patch.spatial };
      if (
        patch.spatial.mode &&
        patch.spatial.mode !== 'off' &&
        patch.spatial.depth === undefined &&
        next.spatial.depth <= 0.001
      ) {
        next.spatial.depth = 0.82;
      }
      if (patch.spatial.mode === 'off' && patch.spatial.depth === undefined) {
        next.spatial.depth = 0;
      }
    }
    if (patch.reverb) {
      next.reverb = { ...next.reverb, ...patch.reverb };
      if (patch.reverb.wetMix !== undefined && patch.reverb.wetMix > 0 && patch.reverb.enabled === undefined) {
        next.reverb.enabled = true;
      }
    }
    if (patch.delay) {
      next.delay = { ...next.delay, ...patch.delay };
      if (patch.delay.wetMix !== undefined && patch.delay.wetMix > 0 && patch.delay.enabled === undefined) {
        next.delay.enabled = true;
      }
    }
    if (patch.color) next.color = { ...next.color, ...patch.color };
    if (patch.dynamics) next.dynamics = { ...next.dynamics, ...patch.dynamics };
    if (patch.modulation) {
      next.modulation = applyCollectionPatch<AudioDspModulationItem>(
        'modulation',
        next.modulation,
        patch.modulation,
        (item) => ({
          ...item,
          waveform: item.waveform ?? 'sine',
          phaseRad: item.phaseRad ?? 0,
          enabled: item.enabled ?? true,
        })
      );
    }
    if (patch.ambience) {
      next.ambience = applyCollectionPatch<AudioDspAmbienceItem>('ambience', next.ambience, patch.ambience, (item) => ({
        ...item,
        lowCutHz: item.lowCutHz ?? 120,
        highCutHz: item.highCutHz ?? 10_000,
        stereoWidth: item.stereoWidth ?? 0.8,
        seed: item.seed ?? 7001,
        enabled: item.enabled ?? true,
      }));
    }
  }

  next.customized = touchedCustom;
  if (touchedCustom && next.recipe === 'off') {
    next.recipe = 'custom';
  }

  const issues = validateAudioDsp(next);
  if (issues.length > 0) {
    throw new Error(`声场参数无效（${issues[0]!.field}）：${issues[0]!.message}`);
  }
  return next;
};

/**
 * 列出当前 `AudioDspSpec` 中实际激活的非中性模块，供摘要、UI 与导演回执共用。
 */
export const summarizeActiveAudioModules = (spec: AudioDspSpec): string[] => {
  const active: string[] = [];
  if (Math.abs(spec.time.playbackRate - 1) > 1e-4) {
    active.push(`变速 ${spec.time.playbackRate.toFixed(2)}x`);
  }
  const activeEq = spec.eq.filter(
    (b) =>
      b.enabled !== false &&
      (b.type === 'lowpass' || b.type === 'highpass' || b.type === 'bandpass' || b.type === 'notch'
        ? true
        : Math.abs(b.gainDb) > 0.05)
  );
  if (activeEq.length > 0) active.push(`EQ(${activeEq.length}段)`);
  if (spec.spatial.mode !== 'off' && (spec.spatial.mode === 'static' || spec.spatial.depth > 0.001)) {
    active.push(`空间化(${spec.spatial.algorithm}/${spec.spatial.mode}, ${spec.spatial.periodSec}s)`);
  }
  if (spec.reverb.enabled && spec.reverb.wetMix > 0.001) {
    active.push(`混响(${spec.reverb.decaySec}s, ${Math.round(spec.reverb.wetMix * 100)}%)`);
  }
  if (spec.delay.enabled && spec.delay.wetMix > 0.001) {
    active.push(`延迟(${spec.delay.mode}, ${Math.round(spec.delay.timeSec * 1000)}ms)`);
  }
  if (Math.abs(spec.color.stereoWidth - 1) > 0.01) active.push(`声场宽度(${spec.color.stereoWidth.toFixed(2)})`);
  if (spec.color.saturation > 0.005) active.push(`模拟饱和(${Math.round(spec.color.saturation * 100)}%)`);
  if (Math.abs(spec.color.outputGainDb) > 0.05)
    active.push(`输出增益(${spec.color.outputGainDb > 0 ? '+' : ''}${spec.color.outputGainDb}dB)`);
  if (spec.dynamics.enabled) active.push(`动态压缩(${spec.dynamics.thresholdDb}dB/${spec.dynamics.ratio}:1)`);
  const activeMods = spec.modulation.filter((m) => m.enabled !== false && m.depth > 0.001);
  if (activeMods.length > 0) active.push(`调制(${activeMods.length}路)`);
  const activeAmb = spec.ambience.filter((a) => a.enabled !== false);
  if (activeAmb.length > 0) active.push(`环境声(${activeAmb.map((a) => a.kind).join('+')})`);
  return active;
};

/**
 * 双时钟统一换算：由裁剪区间与恒定倍速计算源跨度与成片墙钟时长。
 */
export const resolveAudioTiming = (trimStartSec: number, trimEndSec: number, playbackRate = 1): AudioTimingSummary => {
  const safeStart = Math.max(0, Number.isFinite(trimStartSec) ? trimStartSec : 0);
  const safeEnd = Math.max(safeStart, Number.isFinite(trimEndSec) ? trimEndSec : safeStart);
  const safeRate =
    Number.isFinite(playbackRate) && playbackRate > 0
      ? Math.min(AUDIO_DSP_LIMITS.maxPlaybackRate, Math.max(AUDIO_DSP_LIMITS.minPlaybackRate, playbackRate))
      : 1;
  const sourceSpanSec = safeEnd - safeStart;
  return {
    trimStartSec: safeStart,
    trimEndSec: safeEnd,
    sourceSpanSec,
    playbackRate: safeRate,
    outputDurationSec: sourceSpanSec / safeRate,
  };
};

/**
 * 将源音频时间（歌词、分镜、鼓点）换算为成片墙钟时间（秒）。
 */
export const sourceTimeToOutputTime = (sourceTimeSec: number, trimStartSec: number, playbackRate = 1): number =>
  Math.max(0, (sourceTimeSec - trimStartSec) / Math.max(AUDIO_DSP_LIMITS.minPlaybackRate, playbackRate));

/**
 * 将成片墙钟时间（空间周期、LFO、环境声、淡入淡出）换算为源音频时间（秒）。
 */
export const outputTimeToSourceTime = (outputTimeSec: number, trimStartSec: number, playbackRate = 1): number =>
  trimStartSec + Math.max(0, outputTimeSec) * Math.max(AUDIO_DSP_LIMITS.minPlaybackRate, playbackRate);
