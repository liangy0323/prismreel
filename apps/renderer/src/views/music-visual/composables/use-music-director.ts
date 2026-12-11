import type { Ref } from 'vue';
import { MUSIC_VISUAL_STUDIO_ID } from '@prismreel/shared';
import type { AgentChatHistoryTurn } from '@prismreel/shared';

import { runAgentTurn } from '@/agent';
import { useModelStore } from '@/stores';
import type {
  ComposerSubmitPayload,
  DirectorProgressRow,
  EditorDirectorMessage,
  MusicStageParams,
  ShaderCompileResult,
} from '@/types';
import { toIpcPayload } from '@/utils';

import { reviewStageActions } from '../domain/action-executor';

interface DirectorSetup {
  stage: Ref<MusicStageParams>;
  compile: {
    shader: (source: string) => ShaderCompileResult;
    scene: (value: MusicStageParams) => Promise<ShaderCompileResult>;
  };
  context: () => Record<string, unknown>;
}

/**
 * 流式对话与制作台快照。候选产物完成验证和试绘后才创建新版本。
 */
export const useMusicDirector = ({ stage, compile, context }: DirectorSetup) => {
  const model = useModelStore();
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

  const cancel = () => {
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

  const makeContext = (value: MusicStageParams) => {
    const safe = {
      ...value,
      cover: { ...value.cover, dataUrl: '' },
      backgroundImage: value.backgroundImage && { ...value.backgroundImage, url: '' },
    };
    return toIpcPayload({ ...context(), scene: safe });
  };

  const submit = async (input: ComposerSubmitPayload) => {
    const prompt = input.prompt.trim();
    if (!prompt || active) return;
    const history: AgentChatHistoryTurn[] = messages.value.map(({ role, content }) => ({
      role: role === 'user' ? 'user' : 'assistant',
      content,
    }));
    messages.value.push({ id: crypto.randomUUID(), role: 'user', content: prompt });
    const controller = new AbortController();
    active = controller;
    isGenerating.value = true;
    startedAt.value = Date.now();
    status('connect', '正在连接 AI 导演…');
    const base = stage.value;
    let combinedTrace: NonNullable<EditorDirectorMessage['actionTrace']> = [];
    try {
      const { first, final, review } = await runAgentTurn({
        request: {
          type: 'studio-turn',
          requestId: crypto.randomUUID(),
          studioId: MUSIC_VISUAL_STUDIO_ID,
          modelId: input.modelId ?? model.activeModel?.id ?? null,
          prompt,
          history,
          context: makeContext(base),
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
          const checked = await reviewStageActions(output, draft, compile, controller.signal);
          combinedTrace = [...combinedTrace, ...checked.trace];
          return checked;
        },
        buildRepairContext: makeContext,
      });
      if (active !== controller) return;

      const message: EditorDirectorMessage = {
        id: crypto.randomUUID(),
        role: 'director',
        content: first.output.replyText.trim() || final.output.replyText.trim(),
        modelName: final.modelName,
        reasoning: reasoning.value,
        durationMs: Date.now() - startedAt.value,
        actionTrace: combinedTrace,
      };
      if (review.diagnostics.length) {
        message.content =
          '本轮产物未通过检查，当前舞台已保留。\n\n' +
          review.diagnostics.map(({ message: detail }) => '- ' + detail).join('\n');
      } else if (JSON.stringify(base) !== JSON.stringify(review.draft)) {
        // 生成期间发生的独立精调保留，只有本轮明确修改的键会被提交。
        const patch = Object.fromEntries(
          Object.entries(review.draft).filter(
            ([key, value]) => JSON.stringify(base[key as keyof MusicStageParams]) !== JSON.stringify(value)
          )
        );
        stage.value = { ...stage.value, ...patch };
        message.snapshot = stage.value;
        message.versionLabel = 'v' + ++version;
        message.versionTitle = final.output.versionSummary || first.output.versionSummary || '舞台更新';
        activeVersionId.value = message.id;
        if (!message.content) message.content = '场景已通过检查并应用。';
      } else if (!message.content) {
        message.content = '本轮未产生可提交的舞台变更。';
      }
      messages.value.push(message);
    } catch (error) {
      if (active === controller && !controller.signal.aborted) {
        messages.value.push({
          id: crypto.randomUUID(),
          role: 'director',
          content: error instanceof Error ? error.message : '生成失败，请重试。',
        });
      }
    } finally {
      if (active === controller) cancel();
    }
  };

  const stop = () => {
    if (!active) return;
    cancel();
    messages.value.push({ id: crypto.randomUUID(), role: 'director', content: '已取消本轮生成。' });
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
    submit,
    stop,
    restore,
    loadHistory,
    clear,
  };
};
