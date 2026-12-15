import { MUSIC_INSPIRATION_NOTE_ID } from '@prismreel/shared';
import type { AgentChatHistoryTurn } from '@prismreel/shared';

import { closeToolSession } from '@/agent';
import { useModelStore, useMusicProjects } from '@/stores';
import type {
  ComposerSubmitPayload,
  DirectorProgressRow,
  DirectorSetup,
  EditorDirectorMessage,
  MusicDirectorController,
  MusicImageBinding,
  MusicStageParams,
  MusicToolRetry,
} from '@/types';

import { mergeStageDraft } from '../domain/draft-merge';
import { formatHistoryTurnWithImages } from '../domain/music-tool-context';
import { runMusicToolTurn } from '../domain/music-tool-turn';

/**
 * 音乐视效制作台单轨原生工具导演控制器：
 * 流式推进思考与工具轨迹，仅在回合完整通过校验后经三方合并单事务提交新版本。
 */
export const useMusicDirector = ({
  stage,
  compile,
  context,
  projectId,
  flushEdits,
  prepareContext,
  resolveImage,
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
  let active: AbortController | undefined;
  let pendingUser: EditorDirectorMessage | undefined;
  let submitted = false;
  let pendingWrite: Promise<void> | undefined;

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
        value.custom3dProgram?.digest !== previous.custom3dProgram?.digest ||
        (value.shaderId === 'custom' && value.customFragmentShader !== previous.customFragmentShader)
      ) {
        stageInstanceId = crypto.randomUUID();
      }
    },
    { flush: 'sync' }
  );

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
    const last = progressSteps.value.at(-1);
    if (last?.id === id) {
      if (last.label !== label) {
        progressSteps.value = [...progressSteps.value.slice(0, -1), { ...last, label }];
      }
      return;
    }
    progressSteps.value = [
      ...progressSteps.value.map((row) => ({ ...row, status: 'done' as const })),
      { id, label, icon: 'Sparkles', status: 'active' },
    ];
  };

  const submit = async (input: ComposerSubmitPayload, regenerate = false) => {
    const prompt = input.prompt.trim();
    if (!prompt || active || pendingWrite) return;

    const lastUser = [...messages.value].reverse().find(({ role }) => role === 'user');
    const snapshotAssets = context().imageAssets ?? [];
    const history: AgentChatHistoryTurn[] = messages.value
      .filter((message) => message.id !== MUSIC_INSPIRATION_NOTE_ID)
      .map((message) => formatHistoryTurnWithImages(message, snapshotAssets));

    const userMessage: EditorDirectorMessage = { id: crypto.randomUUID(), role: 'user', content: prompt };
    pendingUser = userMessage;
    submitted = false;
    messages.value.push(userMessage);

    const controller = new AbortController();
    active = controller;
    isGenerating.value = true;
    startedAt.value = Date.now();

    try {
      let selected: string[] | void = [];
      if (prepareContext) {
        status('media', '正在准备舞台素材…');
        selected = await prepareContext(input.attachments);
        controller.signal.throwIfAborted();
      }
      const base = stage.value;
      const modelId = input.modelId ?? model.activeModel?.id ?? null;
      const attached = input.attachments.filter(({ kind }) => kind === 'image');
      const liveContext = context();
      const assets = liveContext.imageAssets ?? [];

      let images: MusicImageBinding[] = (selected ?? []).map((assetId, index) => ({
        assetId,
        name: attached[index]?.name ?? assets.find((asset) => asset.assetId === assetId)?.fileName ?? '',
        role: attached[index]?.imageRole ?? 'auto',
      }));

      // 重新生成或首轮尚未产出画面时，自动沿用上一条用户消息的有序图片附件。
      if (!images.length && lastUser && (regenerate || !base.shaderId)) {
        const inputs = lastUser.imageInputs;
        if (inputs?.length) {
          images = inputs.map(({ assetId, role }) => ({
            assetId,
            role,
            name: assets.find((asset) => asset.assetId === assetId)?.fileName ?? '',
          }));
        } else if (
          regenerate &&
          !inputs &&
          !activeVersionId.value &&
          history.filter(({ role }) => role === 'user').length === 1
        ) {
          const current = base.shaderId === 'image-backdrop' && base.backgroundImage;
          if (current) images = [{ assetId: current.assetId, name: current.fileName, role: 'background' }];
          else if (!base.shaderId && assets.length === 1 && assets[0]) {
            images = [{ assetId: assets[0].assetId, name: assets[0].fileName ?? '', role: 'auto' }];
          }
        }
      }
      userMessage.imageInputs = images.map(({ assetId, role }) => ({ assetId, role }));

      const instance = stageInstanceId;
      const revision = stageRevision;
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
        modelId,
        prompt,
        compile,
        resolveImage,
        images,
        status,
        onReasoning: (chunk) => {
          if (active === controller) reasoning.value += chunk;
        },
        base: inputBase,
        history: regenerate && lastUser ? history.slice(0, -2) : history,
        context: liveContext,
        signal: controller.signal,
      });
      controller.signal.throwIfAborted();
      round.message.durationMs = Date.now() - startedAt.value;

      const commitResult = async () => {
        let before = stage.value;
        const pending: { settings?: MusicStageParams } = {};
        await projects.commit(projectId, controller.signal, () => {
          before = stage.value;
          submitted = true;
          if (instance !== stageInstanceId) {
            round.rejectDraft('生成期间更换了舞台，原操作未写入新画面。');
          } else {
            pending.settings = round.prepare(before, prior?.output ?? base, !!prior || revision !== stageRevision);
          }
          if (round.message.snapshot) round.message.versionLabel = 'v' + (version + 1);
          return {
            projectId,
            stage: round.message.snapshot ?? pending.settings ?? before,
            activeVersionId: round.message.snapshot ? round.message.id : activeVersionId.value,
            messages: [userMessage, round.message],
          };
        });
        if (active !== controller) return;
        if (pending.settings && instance === stageInstanceId) {
          stage.value = mergeStageDraft(before, pending.settings, stage.value).value;
        }
        if (round.message.snapshot) {
          if (instance === stageInstanceId) {
            stage.value = mergeStageDraft(before, round.message.snapshot, stage.value).value;
            activeVersionId.value = round.message.id;
          }
          version++;
        }
        messages.value.push(round.message);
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

      if (active !== controller) return;
      const output = round.message.snapshot ?? (instance === stageInstanceId ? prior?.output : undefined);
      retry = output ? { userId: userMessage.id, input: inputBase, output, instance: stageInstanceId } : undefined;
      if (
        !round.message.snapshot &&
        round.message.actionTrace?.some((row) => row.status === 'skipped' && row.tool !== 'inspect_stage')
      ) {
        resetSession();
      }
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
