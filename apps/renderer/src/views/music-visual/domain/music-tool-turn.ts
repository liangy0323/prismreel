import { MUSIC_VISUAL_STUDIO_ID } from '@prismreel/shared';
import type { ModelProfile, StudioTurnResult } from '@prismreel/shared';
import { requestTurn, UnsupportedToolsError } from '@/agent';
import type { EditorDirectorMessage, MusicStageParams, MusicToolRound, MusicToolTurn } from '@/types';
import { toIpcPayload } from '@/utils';
import { mergeStageDraft } from './draft-merge';
import { describeImageStage } from './music-direction';
import { changedStageFields, describeControlChanges } from './music-stage-controls';
import { createMusicToolExecutor } from './music-tool-executor';

/**
 * 已有舞台共用一套对象工具。无图片、无舞台的首次原创继续使用专用创作流程。
 */
export const supportsStageTools = (
  profile: ModelProfile | undefined,
  stage: MusicStageParams,
  hasImageInput: boolean
): boolean => {
  if (
    !profile ||
    profile.provider === 'anthropic' ||
    profile.provider === 'ollama' ||
    /\/responses\/?$/.test(profile.baseUrl)
  )
    return false;
  return !!stage.shaderId || hasImageInput;
};

/**
 * 将候选回复与实际草稿分开。仅在网关明确拒绝原生协议且工具尚未执行时，允许旧链路接管。
 */
export const runMusicToolTurn = async (input: MusicToolTurn): Promise<MusicToolRound | undefined> => {
  const { toolSessionId, modelId, prompt, history, status, signal, lastEdits } = input;
  const controller = new AbortController();
  const tools = createMusicToolExecutor({ ...input, signal: AbortSignal.any([signal, controller.signal]) });
  let response: StudioTurnResult | undefined;
  let interrupted = '';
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
        context: toIpcPayload({ ...tools.context, lastEdits }),
        options: { maxTokens: 8192 },
      },
      signal,
      (event) => {
        if (event.type === 'status') status(event.stage ?? 'thinking', event.message);
      },
      async (calls) => {
        const readOnly = calls.every((call) => call.tool === 'inspect_stage');
        status('executing', readOnly ? '正在读取舞台与素材…' : '正在应用舞台调整…');
        const results = await tools.execute(calls);
        if (!signal.aborted) status('validating', readOnly ? '已读取舞台，正在分析…' : '正在核对调整结果…');
        return results;
      }
    );
  } catch (error) {
    signal.throwIfAborted();
    if (!tools.trace.length && error instanceof UnsupportedToolsError) return;
    if (!tools.canCommit) throw error;
    interrupted = error instanceof Error ? error.message : '模型连接中断。';
  } finally {
    // 超时后仍在解码的素材不能再写入已经结束的草稿。
    canCommit = tools.canCommit;
    controller.abort();
  }
  const draft = tools.draft;
  const trace = tools.trace;
  const reply = response?.output.replyText.trim() ?? '';
  const message: EditorDirectorMessage = {
    id: crypto.randomUUID(),
    role: 'director',
    modelName: response?.modelName,
    content: '',
    actionTrace: trace,
  };
  const failures = [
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
      } else if (failures.length) {
        message.content = failures.join('、') + '未完成，已保留原画面。可展开任务查看原因。';
      } else if (trace.some((row) => row.tool !== 'inspect_stage')) {
        message.content = '参数与当前画面相同，未新增版本。';
      } else {
        const pinned = input.images.find(({ role }) => role === 'background');
        if (pinned && before.backgroundImage?.assetId !== pinned.assetId)
          message.content = '本轮没有应用手选的背景图片，原图已保留，可直接重新生成。';
        else if (input.images.length && !before.shaderId)
          message.content = '本轮没有生成画面。图片已在工程中，可以直接重新生成或说明图片用途。';
        else {
          const state = before.shaderId === 'image-backdrop' ? describeImageStage(before) : '';
          message.content = ['本轮未修改画面。' + state, reply && '**模型答复**\n\n' + reply]
            .filter(Boolean)
            .join('\n\n');
        }
      }
      return;
    }
    const merged = changed ? mergeStageDraft(baseline, draft, before) : { value: draft, conflicts: [] };
    // 主体替换涉及一组相互依赖的字段。不可把新主体的一部分拼接到旧素材。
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
    for (const path of merged.conflicts)
      trace.push({ tool: 'merge', label: path, status: 'skipped', detail: '保留手动修改' });
    const fields = changedStageFields(before, value);
    if (!fields.length) {
      rejectDraft(merged.conflicts.length ? '已保留手动修改，未新增版本。' : '本轮与当前画面相同，未新增版本。');
      return;
    }
    if (!value.shaderId) {
      message.content = '已保存舞台设置，生成画面后生效。' + describeControlChanges(fields, value).join('');
      return value;
    }
    if (reply && !failures.length && !interrupted && !merged.conflicts.length)
      message.designNote = reply.slice(0, 2000);
    message.snapshot = value;
    const details = describeControlChanges(fields, value);
    if (before.storyboard?.enabled && value.storyboard?.enabled === false && before.shaderId !== value.shaderId)
      details.push('原分镜会覆盖新舞台，已暂停并保留。');
    const visual = fields.some(
      (key) => key === 'shaderId' || key === 'customFragmentShader' || key.startsWith('backgroundImage.')
    );
    if (visual) {
      if (value.shaderId === 'image-backdrop') {
        if (fields.includes('customFragmentShader') && value.customFragmentShader) details.push('已更新叠加光效。');
        details.push(describeImageStage(value));
      } else if (value.shaderId === 'custom-3d') details.push('已更新三维舞台。');
      else if (value.shaderId === 'custom') details.push('已更新全屏视效。');
      else details.push('已切换内置舞台。');
    }
    const summary = details.join('');
    message.versionTitle = visual
      ? [...new Set(trace.filter((row) => row.status === 'applied').map((row) => row.label))].join('、').slice(0, 80)
      : summary.replace(/。$/, '').slice(0, 80);
    const remaining = failures.length ? failures.join('、') + '未完成。' : '';
    // 模型只能看到工具草稿。写入后的回执只描述实际结果，避免把候选说明误报为已生效操作。
    message.content = [summary, merged.conflicts.length ? '冲突的参数已保留手动值。' : '', remaining, interrupted]
      .filter(Boolean)
      .join('\n\n');
  };

  return { message, prepare, rejectDraft };
};
