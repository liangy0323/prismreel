import type { Ref } from 'vue';
import { MUSIC_INSPIRATION_NOTE_ID, MUSIC_VISUAL_STUDIO_ID } from '@prismreel/shared';
import type { AgentChatHistoryTurn, MusicVisualIntent } from '@prismreel/shared';

import { runAgentTurn } from '@/agent';
import { useModelStore } from '@/stores';
import type { ComposerSubmitPayload, DirectorProgressRow, EditorDirectorMessage, MusicStageParams } from '@/types';
import { toIpcPayload } from '@/utils';

import { mergeDirectorDraft } from '../domain/draft-merge';
import { useMusicProjects } from '@/stores/modules/music-projects';
import { actionLabel, reviewStageActions, type StageCompile } from '../domain/action-executor';

interface DirectorSetup {
  projectId: string;
  original?: boolean;
  flushEdits: () => Promise<void>;
  prepareContext?: (attachments: ComposerSubmitPayload['attachments']) => Promise<void>;
  stage: Ref<MusicStageParams>;
  compile: StageCompile;
  context: () => Record<string, unknown>;
}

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
}: DirectorSetup) => {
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
    messages.value = [];
    activeVersionId.value = null;
    version = 0;
  };

  const loadHistory = (history: EditorDirectorMessage[], currentVersion: string | null) => {
    clear();
    messages.value = [...history];
    activeVersionId.value = currentVersion;
    version = history.filter((message) => message.snapshot).length;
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
      if (prepareContext) {
        status('media', '正在准备舞台素材…');
        await prepareContext(input.attachments);
        controller.signal.throwIfAborted();
      }
      status('connect', '正在连接 AI 导演…');
      const base = stage.value;
      const visualIntent =
        !base.shaderId || (original && regenerate) ? 'create' : original ? 'edit-original' : 'edit-inspiration';
      let firstReview = true;
      const { first, final, review } = await runAgentTurn({
        request: {
          type: 'studio-turn',
          requestId: crypto.randomUUID(),
          studioId: MUSIC_VISUAL_STUDIO_ID,
          modelId: input.modelId ?? model.activeModel?.id ?? null,
          prompt,
          history: visualIntent === 'create' && regenerate ? [] : history,
          context: makeContext(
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
        review: async (output, draft) => {
          const intent = !firstReview && visualIntent === 'create' ? 'edit-original' : visualIntent;
          firstReview = false;
          const checked = await reviewStageActions(output, draft, compile, controller.signal, intent);
          combinedTrace = [...combinedTrace, ...checked.trace];
          return checked;
        },
        buildRepairContext: (draft) => makeContext(draft, visualIntent),
      });
      if (active !== controller) return;

      const message: EditorDirectorMessage = {
        id: crypto.randomUUID(),
        role: 'director',
        content: final.output.replyText.trim() || first.output.replyText.trim(),
        modelName: final.modelName,
        reasoning: reasoning.value,
        durationMs: Date.now() - startedAt.value,
        actionTrace: combinedTrace,
      };
      const commitResult = async () => {
        let before = stage.value;
        await projects.commit(projectId, controller.signal, () => {
          before = stage.value;
          submitted = true;
          const blockers = review.diagnostics.filter(
            (item) =>
              item.artifactKey ||
              item.kind === 'artifact-compile' ||
              ['set_custom_shader', 'set_custom_3d_scene', 'set_background_image'].includes(item.tool ?? '')
          );
          if (blockers.length || !review.draft.shaderId) {
            message.content = !before.shaderId
              ? '这次没有生成可用画面。可以点击「重新生成」重试，或补充主体、构图和镜头要求。'
              : '这次修改没有通过舞台检查，已保留上一版画面。可以调整要求后重试。';
          } else {
            const merged = mergeDirectorDraft(base, review.draft, before);
            for (const path of merged.conflicts)
              combinedTrace.push({ tool: 'merge', label: path, status: 'skipped', detail: '保留生成期间的手动修改' });
            if (JSON.stringify(before) !== JSON.stringify(merged.value)) {
              message.snapshot = merged.value;
              message.versionLabel = 'v' + (version + 1);
              message.versionTitle = final.output.versionSummary || first.output.versionSummary || '舞台更新';
              if (!message.content) message.content = '场景已通过检查并应用。';
            }
          }
          if (!blockers.length && review.draft.shaderId && review.diagnostics.length) {
            const skipped = [...new Set(review.diagnostics.map((item) => actionLabel(item.tool ?? '')))];
            message.content =
              (message.snapshot && message.content ? message.content + '\n\n' : '') +
              (message.snapshot ? '画面已应用。' : '已保留当前画面。') +
              '以下操作未通过检查，已跳过「' +
              skipped.join('、') +
              '」。可展开任务查看原因。';
          }
          if (!message.content) message.content = '本轮未产生可提交的舞台变更。';
          return {
            projectId,
            stage: message.snapshot ?? before,
            activeVersionId: message.snapshot ? message.id : activeVersionId.value,
            messages: [userMessage, message],
          };
        });
        if (message.snapshot) {
          stage.value = mergeDirectorDraft(before, message.snapshot, stage.value).value;
          version++;
          activeVersionId.value = message.id;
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
    } catch (error) {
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
  };

  const restore = (message: EditorDirectorMessage) => {
    if (!message.snapshot || active) return;
    stage.value = message.snapshot;
    activeVersionId.value = message.id;
  };

  onBeforeUnmount(cancel);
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
