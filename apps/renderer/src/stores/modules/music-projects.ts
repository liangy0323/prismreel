import { MUSIC_INSPIRATION_NOTE_ID } from '@prismreel/shared';
import type {
  CommitMusicDirectorTurnInput,
  CreateMusicProjectInput,
  MusicProjectPatch,
  MusicProjectMessage,
  MusicProjectSummary,
  MusicTemplateSummary,
} from '@prismreel/shared';

import { getElectronApi, toIpcPayload } from '@/utils';
import { toast } from '@/composables';
import { createDefaultStageParams } from '@/data/music-inspirations';
import type { MusicSessionDraft, MusicStageParams, WorkspaceSession } from '@/types';

const bridge = () => getElectronApi()?.musicVisual;
const sessionFrom = (record: MusicProjectSummary): WorkspaceSession => ({
  ...record,
  sourceLabel: '本地工程',
  studioLabel: '音乐视效',
  durationLabel: '',
});

/**
 * 仅保存受控图片的描述和标识。
 */
export const persistentStage = (stage: MusicStageParams): MusicStageParams =>
  toIpcPayload({
    ...stage,
    cover: { ...stage.cover, dataUrl: '' },
    backgroundImage: stage.backgroundImage && { ...stage.backgroundImage, url: '' },
  });

/**
 * 最近工程和个人模板。每个工程的手调保存与导演事务按发起顺序进入同一队列。
 */
export const useMusicProjects = defineStore('music-projects', () => {
  const sessions = shallowRef<WorkspaceSession[]>([]);
  const templates = shallowRef<MusicTemplateSummary[]>([]);
  const writes = new Map<string, Promise<unknown>>();
  const removed = new Set<string>();
  const loaded = ref(false);
  const replace = (id: string, patch: Partial<WorkspaceSession>) => {
    sessions.value = sessions.value.map((item) => (item.id === id ? { ...item, ...patch } : item));
  };
  const queue = <T>(id: string, action: () => Promise<T>): Promise<T> => {
    const next = (writes.get(id) ?? Promise.resolve()).catch(() => {}).then(action);
    writes.set(id, next);
    void next
      .finally(() => {
        if (writes.get(id) === next) writes.delete(id);
      })
      .catch(() => {});
    return next;
  };
  const init = async () => {
    try {
      const api = bridge();
      if (api) {
        const [projects, savedTemplates] = await Promise.all([api.listProjects(), api.listTemplates()]);
        sessions.value = projects.map(sessionFrom);
        templates.value = savedTemplates;
      }
    } finally {
      loaded.value = true;
    }
  };
  const hydrate = async (id: string) => {
    const api = bridge();
    if (!api) return;
    await writes.get(id)?.catch(report);
    const [record, messages] = await Promise.all([api.getProject(id), api.listMessages(id)]);
    if (!record) return;
    const draft: MusicSessionDraft = {
      stage: record.stage ?? createDefaultStageParams(record),
      messages,
      activeVersionId: record.activeVersionId,
      trim: record.trim,
      lyrics: record.lyrics,
    };
    replace(id, { ...sessionFrom(record), audioId: record.audioId, draft });
  };
  const create = async (input: CreateMusicProjectInput, attachments?: WorkspaceSession['attachments']) => {
    const api = bridge();
    const record = api
      ? await api.createProject(toIpcPayload(input))
      : {
          id: crypto.randomUUID(),
          title: input.title,
          aspectRatio: input.aspectRatio,
          prompt: input.prompt ?? '',
          modelId: input.modelId ?? null,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
    const workspace = sessionFrom(record);
    if (input.stage)
      workspace.draft = {
        stage: input.stage,
        activeVersionId: null,
        messages: input.inspirationNote
          ? [{ id: MUSIC_INSPIRATION_NOTE_ID, role: 'director', content: input.inspirationNote }]
          : [],
        lyrics: [],
        trim: { startSec: 0, endSec: 0, fadeInSec: 0, fadeOutSec: 0 },
      };
    sessions.value = [{ ...workspace, attachments }, ...sessions.value];
    return record.id;
  };
  const save = (id: string, patch: MusicProjectPatch) => {
    const api = bridge();
    if (!api || removed.has(id)) return Promise.resolve();
    const clean = toIpcPayload({ ...patch, ...(patch.stage ? { stage: persistentStage(patch.stage) } : {}) });
    return queue(id, async () => {
      const saved = await api.saveProject(id, clean);
      if (clean.title !== undefined && sessions.value.find((item) => item.id === id)?.title !== saved.title)
        replace(id, { title: saved.title });
    });
  };
  const commit = (projectId: string, signal: AbortSignal, prepare: () => CommitMusicDirectorTurnInput) =>
    queue(projectId, async () => {
      signal.throwIfAborted();
      if (removed.has(projectId)) throw new DOMException('工程已删除。', 'AbortError');
      const turn = prepare();
      const input = toIpcPayload({
        ...turn,
        stage: persistentStage(turn.stage),
        messages: turn.messages.map((m) => ({ ...m, snapshot: m.snapshot && persistentStage(m.snapshot) })),
      });
      await bridge()?.commitMusicDirectorTurn(input);
    });
  const append = (projectId: string, messages: MusicProjectMessage[]) =>
    queue(projectId, async () => {
      if (!removed.has(projectId)) await bridge()?.appendMessages(projectId, toIpcPayload(messages));
    });
  const remove = async (id: string) => {
    removed.add(id);
    try {
      await queue(id, async () => bridge()?.deleteProject(id));
      sessions.value = sessions.value.filter((s) => s.id !== id);
    } catch (e) {
      removed.delete(id);
      throw e;
    }
  };
  const refreshTemplates = async () => {
    templates.value = (await bridge()?.listTemplates()) ?? [];
  };
  const saveTemplate = async (id: string, title: string) => {
    await queue(id, async () => bridge()?.saveTemplate(id, title));
    await refreshTemplates();
  };
  const applyTemplate = async (id: string) => {
    const record = await bridge()?.applyTemplate(id);
    if (!record) return;
    sessions.value = [sessionFrom(record), ...sessions.value];
    await hydrate(record.id);
    return record.id;
  };
  const deleteTemplate = async (id: string) => {
    await bridge()?.deleteTemplate(id);
    await refreshTemplates();
  };
  const clearMessages = (id: string) => queue(id, async () => bridge()?.clearMessages(id));
  const report = (error: unknown) => toast.error(error instanceof Error ? error.message : '无法保存本地工程。');
  return {
    sessions,
    templates,
    loaded,
    init,
    hydrate,
    create,
    save,
    commit,
    append,
    remove,
    replace,
    saveTemplate,
    applyTemplate,
    deleteTemplate,
    clearMessages,
    report,
  };
});
