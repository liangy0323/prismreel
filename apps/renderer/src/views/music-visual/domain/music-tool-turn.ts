import { MUSIC_VISUAL_STUDIO_ID } from '@prismreel/shared';
import type { DirectorActionTraceItem, StudioTurnResult } from '@prismreel/shared';

import { requestTurn } from '@/agent';
import type { EditorDirectorMessage, MusicStageParams, MusicToolRound, MusicToolTurn } from '@/types';
import { toIpcPayload } from '@/utils';

import { mergeStageDraft } from './draft-merge';
import {
  builtinStageLabel,
  changedStageFields,
  describeControlChanges,
  describeImageStage,
} from './music-stage-controls';
import { createMusicToolExecutor } from './music-tool-executor';

const READ_ONLY_TOOLS = new Set(['inspect_stage', 'web_search']);

/**
 * 单轨原生工具会话回合：
 * - 全协议统一经 Tool Loop 驱动；
 * - 遇到断连、触顶（BUDGET_EXCEEDED）、不支持工具（TOOLS_UNSUPPORTED）或取消时直接抛错，绝不提交半成品假版本；
 * - 正常完成后按实际落地差异与三方手调合并结果生成诚实回执。
 */
export const runMusicToolTurn = async (input: MusicToolTurn): Promise<MusicToolRound> => {
  const { toolSessionId, modelId, prompt, history, status, onReasoning, signal } = input;
  const controller = new AbortController();
  const tools = createMusicToolExecutor({ ...input, signal: AbortSignal.any([signal, controller.signal]) });
  const builtInTraceIndex = new Map<string, number>();
  let response: StudioTurnResult;
  let canCommit = false;
  status('thinking', '正在构思舞台…');
  try {
    response = await requestTurn(
      {
        type: 'studio-turn',
        studioId: MUSIC_VISUAL_STUDIO_ID,
        toolSessionId,
        requestId: crypto.randomUUID(),
        modelId,
        prompt,
        history,
        context: toIpcPayload(tools.context),
        options: { maxTokens: 8192 },
      },
      signal,
      (event) => {
        if (event.type === 'status') status(event.stage ?? 'thinking', event.message);
        if (event.type === 'reasoning-delta') onReasoning?.(event.chunk);
        if (event.type === 'tool-trace') {
          const entry: DirectorActionTraceItem = {
            tool: event.tool,
            label: event.label,
            status: event.status,
            ...(event.detail ? { detail: event.detail } : {}),
          };
          const existing = builtInTraceIndex.get(event.callId);
          if (existing !== undefined) {
            tools.trace[existing] = entry;
          } else {
            builtInTraceIndex.set(event.callId, tools.trace.length);
            tools.trace.push(entry);
          }
        }
      },
      async (calls) => {
        const readOnly = calls.every((call) => call.tool === 'inspect_stage');
        const onlyLyrics =
          readOnly &&
          calls.every(
            (call) =>
              Array.isArray(call.args.parts) &&
              call.args.parts.length === 1 &&
              call.args.parts[0] === 'lyrics' &&
              call.args.assetId === undefined
          );
        status('executing', onlyLyrics ? '正在读取同步歌词…' : readOnly ? '正在读取舞台与素材…' : '正在应用舞台调整…');
        const results = await tools.execute(calls);
        if (!signal.aborted) {
          status(
            'validating',
            onlyLyrics ? '已读取歌词，正在分析…' : readOnly ? '已读取舞台，正在分析…' : '正在核对调整结果…'
          );
        }
        return results;
      }
    );
    // 必须在 abort 挂起异步控制器前读取 canCommit，否则 AbortSignal.any 会使其变为 false。
    canCommit = tools.canCommit;
  } finally {
    // 终止后不再允许挂起中的异步素材写入已结束的草稿。
    controller.abort();
  }

  const draft = tools.draft;
  const trace = tools.trace;
  const reply = response.output.replyText.trim();
  const message: EditorDirectorMessage = {
    id: crypto.randomUUID(),
    role: 'director',
    modelName: response.modelName,
    content: '',
    actionTrace: trace,
  };

  const unresolvedFailures = [
    ...new Set(
      trace
        .filter((row) => row.status === 'rejected' || row.status === 'failed')
        .filter(
          (row) =>
            !trace.slice(trace.indexOf(row) + 1).some((next) => next.tool === row.tool && next.status === 'applied')
        )
        .map((row) => row.label)
    ),
  ];

  const rejectDraft = (reason: string) => {
    message.content = reason;
    for (const row of trace) {
      if (row.status !== 'applied') continue;
      row.status = 'skipped';
      row.detail = reason;
    }
  };

  const prepare = (before: MusicStageParams, baseline: MusicStageParams, changed: boolean) => {
    if (!canCommit) {
      if (trace.some((row) => row.status === 'applied')) {
        rejectDraft('本轮没有可独立应用的舞台变化，已保留原画面。');
      } else if (unresolvedFailures.length) {
        message.content = reply || unresolvedFailures.join('、') + '未通过校验，已保留原画面。可展开任务查看原因。';
      } else if (trace.some((row) => !READ_ONLY_TOOLS.has(row.tool))) {
        message.content = reply || '参数与当前画面相同，未新增版本。';
      } else {
        // 纯咨询、联网调研、创意探讨或模型选择不改舞台：自然呈现模型回复。
        message.content = reply || '本轮未修改舞台。';
      }
      return;
    }

    const merged = changed ? mergeStageDraft(baseline, draft, before) : { value: draft, conflicts: [] };
    const value = merged.value;
    if (
      value.shaderId !== draft.shaderId ||
      value.backgroundImage?.assetId !== draft.backgroundImage?.assetId ||
      (merged.conflicts.length &&
        (draft.shaderId !== baseline.shaderId || draft.backgroundImage?.assetId !== baseline.backgroundImage?.assetId))
    ) {
      rejectDraft('生成期间舞台主体有变化，已保留手动修改。');
      return;
    }
    for (const path of merged.conflicts) {
      trace.push({ tool: 'merge', label: path, status: 'skipped', detail: '保留手动修改' });
    }

    const fields = changedStageFields(before, value);
    if (!fields.length) {
      rejectDraft(merged.conflicts.length ? '已保留手动修改，未新增版本。' : '本轮与当前画面相同，未新增版本。');
      return;
    }
    if (!value.shaderId) {
      message.content = '已保存舞台设置，生成画面后生效。' + describeControlChanges(fields, value).join('');
      return value;
    }

    if (reply && !unresolvedFailures.length && !merged.conflicts.length) {
      message.designNote = reply.slice(0, 2000);
    }
    message.snapshot = value;

    const details = describeControlChanges(fields, value);
    if (before.storyboard?.enabled && value.storyboard?.enabled === false && before.shaderId !== value.shaderId) {
      details.push('原分镜会覆盖新舞台，已暂停并保留。');
    }

    const visual = fields.some(
      (key) => key === 'shaderId' || key === 'customFragmentShader' || key.startsWith('backgroundImage.')
    );
    const hasStoryboardUpdate = fields.includes('storyboard') && value.storyboard?.enabled;
    if (visual && !hasStoryboardUpdate) {
      if (value.shaderId === 'image-backdrop') {
        if (fields.includes('customFragmentShader') && value.customFragmentShader) details.push('已更新叠加光效。');
        details.push(describeImageStage(value));
      } else if (value.shaderId === 'custom-3d') {
        details.push('已更新三维舞台。');
      } else if (value.shaderId === 'custom') {
        details.push('已更新自定义 2D 视效。');
      } else {
        details.push('已切换为「' + builtinStageLabel(value.shaderId) + '」。');
      }
    } else if (hasStoryboardUpdate && before.shaderId) {
      if (fields.includes('customFragmentShader') || fields.includes('backgroundImage.overlayOpacity')) {
        const opacity =
          value.backgroundImage?.overlayOpacity ?? value.storyboard?.imageAssets?.[0]?.overlayOpacity ?? 0;
        details.push(opacity > 0 ? `已调整叠加光效（${Math.round(opacity * 100)}%）。` : '已关闭叠加光效。');
      }
      if (fields.some((key) => key.startsWith('backgroundImage.') && key !== 'backgroundImage.overlayOpacity')) {
        details.push('已同步更新背景构图与动效。');
      }
    }

    const summary = details.join('');
    message.versionTitle =
      hasStoryboardUpdate || visual
        ? [...new Set(trace.filter((row) => row.status === 'applied').map((row) => row.label))].join('、').slice(0, 80)
        : summary.replace(/。$/, '').slice(0, 80);

    const remaining = unresolvedFailures.length ? unresolvedFailures.join('、') + '未完成。' : '';
    message.content = [summary, merged.conflicts.length ? '冲突的参数已保留手动值。' : '', remaining]
      .filter(Boolean)
      .join('\n\n');
  };

  return { message, prepare, rejectDraft };
};
