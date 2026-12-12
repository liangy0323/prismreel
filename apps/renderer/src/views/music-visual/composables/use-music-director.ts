import { MUSIC_EDIT_TASK, MUSIC_INSPIRATION_NOTE_ID, MUSIC_VISUAL_STUDIO_ID } from '@prismreel/shared';
import type { AgentChatHistoryTurn, DirectorModelOutput, MusicVisualIntent, StudioTaskResult } from '@prismreel/shared';

import { closeToolSession, requestTask, runAgentTurn } from '@/agent';
import { useModelStore } from '@/stores';

import { toIpcPayload } from '@/utils';

import {
  compileMusicDirection,
  describeImageStage,
  imageBindingChanged,
  recoverImageDirection,
} from '../domain/music-direction';
import { readReferencePalette } from '../domain/music-tool-context';
import { runMusicToolTurn, supportsStageTools } from '../domain/music-tool-turn';
import { changedStageFields, describeControlChanges, describeForeground } from '../domain/music-stage-controls';
import { mergeStageDraft } from '../domain/draft-merge';
import { useMusicProjects } from '@/stores/modules/music-projects';
import { actionLabel, reviewStageActions } from '../domain/action-executor';
import type {
  ComposerSubmitPayload,
  DirectorProgressRow,
  DirectorSetup,
  EditorDirectorMessage,
  MusicStageParams,
  MusicDirectorController,
  MusicImageBinding,
  MusicToolRetry,
  MusicDirection,
} from '@/types';

/**
 * 流式对话与制作台快照。候选产物完成验证和试绘后才创建新版本。
 */
export const useMusicDirector = ({
  stage,
  compile,
  context,
  projectId,
  flushEdits,
  prepareContext,
  original,
  resolveImage,
  useNativeTools,
}: DirectorSetup): MusicDirectorController => {
  const model = useModelStore();
  const projects = useMusicProjects();
  const messages = ref<EditorDirectorMessage[]>([]);
  const activeVersionId = ref<string | null>(null);
  const isGenerating = ref(false);
  const progressSteps = ref<DirectorProgressRow[]>([]);
  const streamingContent = ref('');
  const reasoning = ref('');
  const startedAt = ref(0);
  const generatingTitle = ref('AI 导演');
  let version = 0;
  let stageRevision = 0;
  let stageInstanceId = crypto.randomUUID();
  let toolSessionId: string | undefined;
  let retry: MusicToolRetry | undefined;
  const resetSession = () => {
    if (toolSessionId) closeToolSession(toolSessionId);
    toolSessionId = undefined;
  };
  // 舞台按不可变快照编辑，播放时钟和画布不参与修订。换回相同素材也必须使旧请求失效。
  watch(
    stage,
    (value, previous) => {
      stageRevision++;
      if (
        value.shaderId !== previous.shaderId ||
        value.backgroundImage?.assetId !== previous.backgroundImage?.assetId ||
        value.custom3dScene?.nodes !== previous.custom3dScene?.nodes ||
        (value.shaderId === 'custom' && value.customFragmentShader !== previous.customFragmentShader)
      ) {
        stageInstanceId = crypto.randomUUID();
      }
    },
    { flush: 'sync' }
  );
  let active: AbortController | undefined;

  let pendingUser: EditorDirectorMessage | undefined;
  let submitted = false;
  let pendingWrite: Promise<void> | undefined;
  const waitForCommit = () => pendingWrite?.catch(() => {});
  const finishWithoutStage = (content: string) => {
    if (!pendingUser) return;
    const message: EditorDirectorMessage = { id: crypto.randomUUID(), role: 'director', content };
    messages.value.push(message);
    void projects.append(projectId, [pendingUser, message]).catch(projects.report);
    pendingUser = undefined;
  };

  const cancel = () => {
    if (pendingUser && !submitted) {
      const id = pendingUser.id;
      messages.value = messages.value.filter((message) => message.id !== id);
    }
    pendingUser = undefined;

    active?.abort();
    active = undefined;
    isGenerating.value = false;
    reasoning.value = '';
    progressSteps.value = [];
    streamingContent.value = '';
  };

  const clear = () => {
    cancel();
    resetSession();
    retry = undefined;
    messages.value = [];
    activeVersionId.value = null;
    version = 0;
  };

  const loadHistory = (history: EditorDirectorMessage[], currentVersion: string | null) => {
    clear();
    messages.value = [...history];
    activeVersionId.value = currentVersion;
    version = history.filter((message) => message.snapshot).length;
    // 只恢复最后一次编辑对应的同一底图，不跨版本或手动换图套用历史倍率。
    const recent = [...history].reverse();
    const last = recent.find(({ role }) => role === 'user');
    const baseline = last?.backdropBaseline;
    const current = recent.find(({ snapshot }) => !!snapshot);
    const output = current?.snapshot;
    const image = output?.backgroundImage;
    if (
      last &&
      baseline &&
      current?.id === currentVersion &&
      output?.shaderId === 'image-backdrop' &&
      image?.assetId === baseline.assetId &&
      stage.value.shaderId === 'image-backdrop' &&
      stage.value.backgroundImage?.assetId === baseline.assetId
    ) {
      retry = {
        userId: last.id,
        instance: stageInstanceId,
        input: {
          ...output,
          backgroundImage: { ...image, zoom: baseline.zoom, fitMode: baseline.fitMode ?? image.fitMode },
        },
        output,
      };
    }
  };

  const status = (id: string, label: string) => {
    generatingTitle.value = label;
    if (progressSteps.value.at(-1)?.id === id) return;
    progressSteps.value = [
      ...progressSteps.value.map((row) => ({ ...row, status: 'done' as const })),
      { id, label, icon: 'Sparkles', status: 'active' },
    ];
  };

  const makeContext = (value: MusicStageParams, visualIntent: MusicVisualIntent) => {
    const safe = {
      ...value,
      shaderId: value.shaderId ?? undefined,
      palette: value.shaderId ? value.palette : undefined,
      cover: { ...value.cover, dataUrl: '' },
      backgroundImage: value.backgroundImage && { ...value.backgroundImage, url: '' },
    };
    return toIpcPayload({ ...context(), visualIntent, scene: safe });
  };

  const submit = async (input: ComposerSubmitPayload, regenerate = false) => {
    const prompt = input.prompt.trim();
    if (!prompt || active || pendingWrite) return;
    const lastUser = [...messages.value].reverse().find(({ role }) => role === 'user');
    const history: AgentChatHistoryTurn[] = messages.value
      .filter((message) => message.id !== MUSIC_INSPIRATION_NOTE_ID)
      .map(({ role, content }) => ({
        role: role === 'user' ? 'user' : 'assistant',
        content,
      }));
    const userMessage: EditorDirectorMessage = { id: crypto.randomUUID(), role: 'user', content: prompt };
    pendingUser = userMessage;
    submitted = false;
    messages.value.push(userMessage);
    const controller = new AbortController();
    active = controller;
    isGenerating.value = true;
    startedAt.value = Date.now();
    let combinedTrace: Array<NonNullable<EditorDirectorMessage['actionTrace']>[number]> = [];
    try {
      let selected: string[] | void = [];
      if (prepareContext) {
        status('media', '正在准备舞台素材…');
        selected = await prepareContext(input.attachments);
        controller.signal.throwIfAborted();
      }
      const base = stage.value;
      const visualIntent =
        !base.shaderId || (original && regenerate) ? 'create' : original ? 'edit-original' : 'edit-inspiration';
      const modelId = input.modelId ?? model.activeModel?.id ?? null;
      const attached = input.attachments.filter(({ kind }) => kind === 'image');
      let images: MusicImageBinding[] = (selected ?? []).map((assetId, index) => ({
        assetId,
        name: attached[index]?.name ?? '',
        role: attached[index]?.imageRole ?? 'auto',
      }));
      // 上次未产出画面时，补充说明与重新生成都可以直接引用已入库的附件。
      if (!images.length && lastUser && (regenerate || !base.shaderId)) {
        const assets = context().imageAssets ?? [];
        const inputs = lastUser.imageInputs;
        if (inputs?.length) {
          images = inputs.map(({ assetId, role }) => ({
            assetId,
            role,
            name: assets.find((asset) => asset.assetId === assetId)?.fileName ?? '',
          }));
        } else if (
          regenerate &&
          original &&
          !inputs &&
          !activeVersionId.value &&
          history.filter(({ role }) => role === 'user').length === 1
        ) {
          // 旧工程的首轮没有记录附件。优先采用用户已放上舞台的图，空舞台仅恢复唯一候选。
          const current = base.shaderId === 'image-backdrop' && base.backgroundImage;
          if (current) images = [{ assetId: current.assetId, name: current.fileName, role: 'background' }];
          else if (!base.shaderId && assets.length === 1 && assets[0])
            images = [{ assetId: assets[0].assetId, name: assets[0].fileName ?? '', role: 'auto' }];
        }
      }
      userMessage.imageInputs = images.map(({ assetId, role }) => ({ assetId, role }));
      const previous = messages.value.find(({ id }) => id === activeVersionId.value);
      const lastEdits =
        previous?.actionTrace?.filter(({ status }) => status === 'applied').map(({ tool }) => tool) ?? [];
      const instance = stageInstanceId;
      const revision = stageRevision;
      // 队列实际取得写入权时才读取手调现场，新旧路径每轮共用一次提交。
      const persist = async (
        message: EditorDirectorMessage,
        prepare: (before: MusicStageParams) => MusicStageParams | void
      ) => {
        const commitResult = async () => {
          let before = stage.value;
          const pending: { settings?: MusicStageParams } = {};
          await projects.commit(projectId, controller.signal, () => {
            before = stage.value;
            submitted = true;
            pending.settings = prepare(before) ?? undefined;
            if (message.snapshot) message.versionLabel = 'v' + (version + 1);
            return {
              projectId,
              stage: message.snapshot ?? pending.settings ?? before,
              activeVersionId: message.snapshot ? message.id : activeVersionId.value,
              messages: [userMessage, message],
            };
          });
          if (active !== controller) return;
          if (pending.settings && instance === stageInstanceId)
            stage.value = mergeStageDraft(before, pending.settings, stage.value).value;
          if (message.snapshot) {
            if (instance === stageInstanceId) {
              stage.value = mergeStageDraft(before, message.snapshot, stage.value).value;
              activeVersionId.value = message.id;
            }
            version++;
          }
          messages.value.push(message);
          pendingUser = undefined;
        };
        await flushEdits();
        controller.signal.throwIfAborted();
        const write = commitResult();
        pendingWrite = write;
        try {
          await write;
        } finally {
          if (pendingWrite === write) pendingWrite = undefined;
        }
      };

      const profile = model.modelList.find((item) => item.id === modelId);
      const native =
        useNativeTools ??
        supportsStageTools(
          profile,
          base,
          messages.value.some(({ imageInputs }) => !!imageInputs?.length)
        );
      if (native) {
        const prior = regenerate && retry?.userId === lastUser?.id && retry?.instance === instance ? retry : undefined;
        if (regenerate) resetSession();
        toolSessionId ??= crypto.randomUUID();
        const inputBase = prior?.input ?? base;
        if (inputBase.shaderId === 'image-backdrop' && inputBase.backgroundImage) {
          const { assetId, zoom, fitMode } = inputBase.backgroundImage;
          userMessage.backdropBaseline = { assetId, zoom, fitMode };
        }
        const round = await runMusicToolTurn({
          toolSessionId,
          allowPresets: !images.some(({ role }) => role === 'background'),
          modelId,
          prompt,
          compile,
          resolveImage,
          images,
          status,
          lastEdits,
          base: inputBase,
          history: regenerate && lastUser ? history.slice(0, -2) : history,
          context: context(),
          signal: controller.signal,
        });
        controller.signal.throwIfAborted();
        if (round) {
          round.message.durationMs = Date.now() - startedAt.value;
          await persist(round.message, (before) => {
            if (instance !== stageInstanceId) {
              round.rejectDraft('生成期间更换了舞台，原操作未写入新画面。');
              return;
            }
            return round.prepare(before, prior?.output ?? base, !!prior || revision !== stageRevision);
          });
          if (active !== controller) return;
          const output = round.message.snapshot ?? (instance === stageInstanceId ? prior?.output : undefined);
          retry = output ? { userId: userMessage.id, input: inputBase, output, instance: stageInstanceId } : undefined;
          if (
            !round.message.snapshot &&
            round.message.actionTrace?.some((row) => row.status === 'skipped' && row.tool !== 'inspect_stage')
          )
            resetSession();
          return;
        }
      }
      resetSession();
      retry = undefined;
      let modelUnavailable = false;
      let task: StudioTaskResult | undefined;
      let fallback: MusicDirection | undefined;
      const lyrics = context().lyrics;
      const lines =
        lyrics && typeof lyrics === 'object' && 'lineCount' in lyrics && typeof lyrics.lineCount === 'number'
          ? lyrics.lineCount
          : undefined;
      status('plan', '正在核对素材和编辑目标…');
      try {
        task = await requestTask(
          {
            type: 'studio-task',
            taskType: MUSIC_EDIT_TASK,
            requestId: crypto.randomUUID(),
            studioId: MUSIC_VISUAL_STUDIO_ID,
            modelId,
            options: { maxTokens: 1536 },
            payload: toIpcPayload({
              prompt,
              visualIntent,
              images: images.map(({ name, role }) => ({ name, role })),
              scene: {
                mode: base.shaderId,
                foreground: describeForeground(base, lines),
                aspectRatio: base.aspectRatio,
                hasImage: Boolean(base.backgroundImage),
                hasOverlay: base.shaderId === 'image-backdrop' && !!base.backgroundImage?.overlayOpacity,
                fitMode: base.backgroundImage?.fitMode,
                zoom: base.backgroundImage?.zoom,
              },
              lastEdits,
              history: regenerate
                ? []
                : history
                    .filter(({ role }) => role === 'user')
                    .slice(-3)
                    .map(({ content }) => content),
            }),
          },
          controller.signal,
          () => {}
        );
        controller.signal.throwIfAborted();
      } catch (reason) {
        controller.signal.throwIfAborted();
        fallback = recoverImageDirection(base, images, false, regenerate);
        if (!fallback) throw reason;
        modelUnavailable = true;
      }
      // 规划格式失败仍可用真实附件创作。明确的问答、澄清和冲突计划绝不走降级路径。
      if (task && task.payload == null) fallback = recoverImageDirection(base, images, true, regenerate);
      const priorInputs = [...messages.value]
        .reverse()
        .find((item) => item.role === 'user' && item.imageInputs?.length)?.imageInputs;
      const prior = priorInputs?.length === 1 ? priorInputs[0] : undefined;
      const asset =
        prior && !images.length && !base.backgroundImage
          ? context().imageAssets?.find(({ assetId }) => assetId === prior.assetId)
          : undefined;
      const direction =
        fallback ??
        compileMusicDirection(
          task?.payload,
          base,
          images,
          prior && asset ? { ...prior, name: asset.fileName ?? '' } : undefined
        );
      const referencePalettes = [];
      if (resolveImage && !direction.local && direction.plan.visual !== 'answer') {
        for (const [i, image] of images.entries()) {
          if (direction.plan.photos[i] !== 'reference') continue;
          const palette = await readReferencePalette(resolveImage, image.assetId, controller.signal);
          if (palette) referencePalettes.push({ assetId: image.assetId, palette });
        }
      }
      const directionContext = {
        referencePalettes,
        selectedImageIds: images.map(({ assetId }) => assetId),
        backgroundRequest: direction.background,
        editPlan: direction.plan,
      };
      if (direction.local) status('layout', '正在应用构图…');
      else status('connect', '正在生成本轮内容…');
      let firstReview = true;
      const fulfilled = new Set<string>();
      const check = async (output: DirectorModelOutput, draft: MusicStageParams) => {
        const intent = !firstReview && visualIntent === 'create' ? 'edit-original' : visualIntent;
        firstReview = false;
        const checked = await reviewStageActions(
          output,
          draft,
          compile,
          controller.signal,
          intent,
          modelUnavailable ? { ...direction, plan: { ...direction.plan, visual: 'image', tools: [] } } : direction,
          fulfilled,
          lines
        );
        for (const tool of checked.performed) fulfilled.add(tool);
        combinedTrace = [...combinedTrace, ...checked.trace];
        return checked;
      };
      const localLayout = async () => ({
        first: undefined,
        final: undefined,
        review: await check({ actions: [], replyText: '' }, base),
      });
      const { first, final, review } = direction.local
        ? await localLayout()
        : await runAgentTurn({
            request: {
              type: 'studio-turn',
              requestId: crypto.randomUUID(),
              studioId: MUSIC_VISUAL_STUDIO_ID,
              modelId,
              prompt,
              history: visualIntent === 'create' && regenerate ? [] : history,
              context: {
                ...directionContext,
                ...makeContext(
                  visualIntent === 'create'
                    ? {
                        ...base,
                        shaderId: null,
                        custom3dScene: undefined,
                        customFragmentShader: undefined,
                        camera3dPatch: undefined,
                        storyboard: undefined,
                      }
                    : base,
                  visualIntent
                ),
              },
              options: { maxTokens: 8192 },
            },
            state: base,
            signal: controller.signal,
            onEvent: (event) => {
              if (active !== controller) return;
              if (event.type === 'reasoning-delta') reasoning.value += event.chunk;
              if (event.type === 'text-delta') streamingContent.value += event.chunk;
              if (event.type === 'status') status(event.stage ?? 'thinking', event.message);
            },
            review: check,
            buildRepairContext: (draft) => ({ ...directionContext, ...makeContext(draft, visualIntent) }),
          }).catch((reason: unknown) => {
            controller.signal.throwIfAborted();
            if (!firstReview || !direction.background) throw reason;
            modelUnavailable = true;
            return localLayout();
          });
      if (active !== controller) return;

      const message: EditorDirectorMessage = {
        id: crypto.randomUUID(),
        role: 'director',
        content: final?.output.replyText.trim() || first?.output.replyText.trim() || '',
        modelName: final?.modelName ?? task?.modelName,
        durationMs: Date.now() - startedAt.value,
        actionTrace: combinedTrace,
      };
      await persist(message, (before) => {
        const blockers = review.diagnostics.filter(
          (item) =>
            item.artifactKey ||
            item.kind === 'artifact-compile' ||
            [
              'set_custom_shader',
              'set_custom_3d_scene',
              'set_background_image',
              'set_shader',
              'set_visual_preset',
            ].includes(item.tool ?? '')
        );
        // 图片已验证时，独立光效的失败不应让用户失去指定的背景。
        const imageReady =
          direction.background &&
          review.draft.shaderId === 'image-backdrop' &&
          review.draft.backgroundImage?.assetId === direction.background.assetId &&
          !blockers.some(({ tool }) => tool === 'set_background_image');
        const partial = imageReady && blockers.length > 0;
        if (direction.plan.visual === 'answer') {
          message.content ||= '本轮没有收到有效回答。';
        } else if (imageBindingChanged(base, before, direction)) {
          message.content = '你在生成期间切换了背景或场景，本轮修改未写入新画面。';
          for (const row of combinedTrace)
            if (row.status === 'applied') {
              row.status = 'skipped';
              row.detail = '已保留手动选择的舞台';
            }
        } else if ((!partial && blockers.length) || !review.draft.shaderId) {
          message.content =
            direction.plan.visual === 'preset'
              ? '这次没能选出可用的场景。已保留工程内容，可以重新生成。'
              : !before.shaderId
                ? '这次没有生成可用画面。可以点击「重新生成」重试，或补充主体、构图和镜头要求。'
                : '这次修改没有通过舞台检查，已保留上一版画面。可以调整要求后重试。';
        } else {
          const merged = mergeStageDraft(base, review.draft, before);
          for (const path of merged.conflicts)
            combinedTrace.push({ tool: 'merge', label: path, status: 'skipped', detail: '保留生成期间的手动修改' });
          if (JSON.stringify(before) !== JSON.stringify(merged.value)) {
            message.snapshot = merged.value;
            message.versionTitle = direction.background
              ? '图片背景与构图'
              : final?.output.versionSummary || first?.output.versionSummary || '舞台更新';
            if (direction.local && direction.plan.aspectRatio && !direction.background)
              message.content = '画幅已调整为 ' + merged.value.aspectRatio + '。';
            if (!message.content) message.content = '场景已通过检查并应用。';
          }
          if (
            direction.background ||
            (merged.value.shaderId === 'image-backdrop' &&
              combinedTrace.some(({ tool }) => ['set_custom_shader', 'set_background_image'].includes(tool)))
          ) {
            message.content = (message.snapshot ? '' : '本次没有改变画面。') + describeImageStage(merged.value);
            if (modelUnavailable) message.content += ' 本轮模型请求失败或目标不明确，仅应用已确认的本地构图。';
            else if (partial) message.content += ' 本轮新增光效未通过检查。';
          } else if (!message.snapshot && combinedTrace.length) {
            message.content = '本轮未产生可提交的舞台变更，已保留当前画面。';
          }
          if (message.snapshot && combinedTrace.some(({ tool }) => tool === 'set_foreground_visibility')) {
            const changes = describeControlChanges(changedStageFields(before, message.snapshot), message.snapshot).join(
              ''
            );
            if (changes && direction.plan.visual === 'keep') {
              message.content = changes;
              message.versionTitle = changes.replace(/。$/, '').slice(0, 80);
            } else if (changes) message.content += ' ' + changes;
          }
        }
        if (
          direction.plan.visual !== 'answer' &&
          !blockers.length &&
          review.draft.shaderId &&
          review.diagnostics.length
        ) {
          const skipped = [...new Set(review.diagnostics.map((item) => actionLabel(item.tool ?? '')))];
          message.content =
            (message.snapshot && message.content ? message.content + '\n\n' : '') +
            (message.snapshot ? '画面已应用。' : '已保留当前画面。') +
            '以下操作未通过检查，已跳过「' +
            skipped.join('、') +
            '」。可展开任务查看原因。';
        }
        if (!message.content) message.content = '本轮未产生可提交的舞台变更。';
      });
    } catch (error) {
      if (active === controller) resetSession();
      if (active === controller && !controller.signal.aborted) {
        finishWithoutStage(error instanceof Error ? error.message : '生成失败，请重试。');
      }
    } finally {
      if (active === controller) cancel();
    }
  };

  const stop = () => {
    if (!active || submitted) return;
    finishWithoutStage('已取消本轮生成。');
    cancel();
    resetSession();
  };

  const restore = (message: EditorDirectorMessage) => {
    if (!message.snapshot || active) return;
    resetSession();
    retry = undefined;
    stageInstanceId = crypto.randomUUID();
    stage.value = message.snapshot;
    activeVersionId.value = message.id;
  };

  onBeforeUnmount(() => {
    cancel();
    resetSession();
  });
  return {
    messages,
    activeVersionId,
    isGenerating,
    progressSteps,
    streamingContent,
    reasoning,
    startedAt,
    generatingTitle,
    waitForCommit,
    submit,
    stop,
    restore,
    loadHistory,
    clear,
  };
};
