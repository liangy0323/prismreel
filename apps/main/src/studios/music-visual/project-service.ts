import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { DEFAULT_AUDIO_TRIM_RANGE, MUSIC_INSPIRATION_NOTE_ID } from '@prismreel/shared';
import type {
  CommitMusicDirectorTurnInput,
  CreateMusicProjectInput,
  DirectorActionTraceItem,
  MusicProjectMessage,
  MusicProjectPatch,
  MusicProjectRecord,
  MusicProjectSummary,
  MusicStageParams,
  MusicTemplateSummary,
} from '@prismreel/shared';

import {
  checkAspect,
  checkId,
  checkLyrics,
  checkMessage,
  checkStage,
  checkText,
  checkTrace,
  checkTrim,
  restoreStagePostFx,
} from './project-validator';
import type {
  AssetOwners,
  MusicDirectorMessageRow,
  MusicProjectRow,
  MusicProjectSummaryRow,
  MusicTemplateRow,
} from '@/types';

/**
 * 历史版本展示与重复写入校验使用相同的场景参数，避免旧后期字段造成对话编号冲突。
 */
const readMessageBody = (json: string): MusicProjectMessage => {
  const message: MusicProjectMessage = JSON.parse(json);
  if (message.snapshot) message.snapshot = restoreStagePostFx(message.snapshot);
  return message;
};

const summary = (row: MusicProjectSummaryRow): MusicProjectSummary => ({
  id: row.id,
  title: row.title,
  prompt: row.prompt,
  aspectRatio: row.aspect_ratio,
  modelId: row.model_id,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

/**
 * 单用户本地音乐工程数据库。事务中只执行同步 SQL，文件副本在事务开始前准备。
 */
export class MusicProjectService {
  private readonly copying = new Set<string>();
  private readonly cleaning = new Map<string, Promise<void>>();
  constructor(
    private readonly database: DatabaseSync | (() => DatabaseSync),
    private readonly assets: AssetOwners
  ) {}

  private get db(): DatabaseSync {
    return typeof this.database === 'function' ? this.database() : this.database;
  }

  private transaction<T>(operation: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const value = operation();
      this.db.exec('COMMIT');
      return value;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  listProjects(): MusicProjectSummary[] {
    const rows = this.db
      .prepare(
        'SELECT id,title,prompt,aspect_ratio,model_id,created_at,updated_at FROM music_projects ORDER BY updated_at DESC, id'
      )
      .all();
    return (rows as unknown as MusicProjectSummaryRow[]).map(summary);
  }

  hasProject(id: string): boolean {
    return Boolean(this.db.prepare('SELECT 1 FROM music_projects WHERE id=?').get(checkId(id)));
  }

  getProject(id: string): MusicProjectRecord | null {
    const row = this.db.prepare('SELECT * FROM music_projects WHERE id=?').get(checkId(id)) as unknown as
      | MusicProjectRow
      | undefined;
    if (!row) return null;
    return {
      ...summary(row),
      stage: row.scene_json ? restoreStagePostFx(JSON.parse(row.scene_json)) : null,
      activeVersionId: row.active_version_id,
      audioId: row.audio_id,
      lyrics: JSON.parse(row.lyrics_json),
      trim: JSON.parse(row.trim_json),
    };
  }

  private requireProject(id: string): MusicProjectRecord {
    const row = this.getProject(id);
    if (!row) throw new Error('工程不存在。');
    return row;
  }

  createProject(input: CreateMusicProjectInput): MusicProjectRecord {
    if (input.inspirationNote === undefined) return this.insertProject(input);
    const content = checkText(input.inspirationNote, 4096);
    return this.transaction(() => {
      const project = this.insertProject(input);
      this.writeMessages(project.id, [{ id: MUSIC_INSPIRATION_NOTE_ID, role: 'director', content }]);
      return project;
    });
  }

  private insertProject(input: CreateMusicProjectInput): MusicProjectRecord {
    const id = checkId(input.id ?? randomUUID());
    if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(id)) throw new Error('工程编号不能使用系统设备名称。');
    if (
      this.db
        .prepare(
          'SELECT 1 FROM music_pending_asset_cleanup WHERE owner_id=? COLLATE NOCASE UNION ALL SELECT 1 FROM music_templates WHERE id=? COLLATE NOCASE'
        )
        .get(id, id)
    )
      throw new Error('工程标识已使用。');
    const timestamp = Date.now();
    const stage = input.stage ? checkStage(input.stage) : null;
    this.db
      .prepare(
        `INSERT INTO music_projects(id,title,prompt,aspect_ratio,model_id,scene_json,lyrics_json,trim_json,created_at,updated_at)
      VALUES(?,?,?,?,?,?,'[]',?,?,?)`
      )
      .run(
        id,
        checkText(input.title, 512),
        checkText(input.prompt ?? '', 65536, true),
        stage?.aspectRatio ?? checkAspect(input.aspectRatio),
        input.modelId == null ? null : checkId(input.modelId),
        stage ? JSON.stringify(stage) : null,
        JSON.stringify(DEFAULT_AUDIO_TRIM_RANGE),
        timestamp,
        timestamp
      );
    return this.requireProject(id);
  }

  private assertTextureSlotsAllowed(
    projectId: string,
    stage: MusicStageParams | null,
    extraMessages?: readonly MusicProjectMessage[]
  ): void {
    const slots = stage?.custom3dProgram?.textureSlots;
    if (!slots || !Object.keys(slots).length) return;
    const referenceAssets = new Set<string>();
    const collect = (messages: readonly MusicProjectMessage[]) => {
      for (const msg of messages) {
        if (!msg.imageInputs) continue;
        for (const item of msg.imageInputs) {
          if (item.role === 'reference') referenceAssets.add(item.assetId);
        }
      }
    };
    collect(this.listMessages(projectId));
    if (extraMessages?.length) collect(extraMessages);
    for (const [slot, assetId] of Object.entries(slots)) {
      if (referenceAssets.has(assetId)) {
        throw new Error(`纹理槽位「${slot}」引用了仅作参考的图片（${assetId}），参考图禁止进入 3D 作品。`);
      }
    }
  }

  saveProject(id: string, patch: MusicProjectPatch): MusicProjectRecord {
    const current = this.requireProject(id);
    const stage = patch.stage === undefined ? current.stage : patch.stage === null ? null : checkStage(patch.stage);
    this.assertTextureSlotsAllowed(id, stage);
    const version = patch.activeVersionId === undefined ? current.activeVersionId : patch.activeVersionId;
    if (
      version !== null &&
      !this.db.prepare('SELECT 1 FROM music_director_messages WHERE project_id=? AND id=?').get(id, checkId(version))
    )
      throw new Error('所选版本不属于此工程。');
    this.db
      .prepare(
        `UPDATE music_projects SET title=?,scene_json=?,aspect_ratio=?,audio_id=?,lyrics_json=?,trim_json=?,active_version_id=?,updated_at=? WHERE id=?`
      )
      .run(
        checkText(patch.title ?? current.title, 512),
        stage ? JSON.stringify(stage) : null,
        stage?.aspectRatio ?? current.aspectRatio,
        patch.audioId === undefined ? current.audioId : patch.audioId === null ? null : checkId(patch.audioId),
        JSON.stringify(patch.lyrics === undefined ? current.lyrics : checkLyrics(patch.lyrics)),
        JSON.stringify(patch.trim === undefined ? current.trim : checkTrim(patch.trim)),
        version,
        Date.now(),
        id
      );
    return this.requireProject(id);
  }

  listMessages(projectId: string): MusicProjectMessage[] {
    const rows = this.db
      .prepare('SELECT message_json,action_trace_json FROM music_director_messages WHERE project_id=? ORDER BY rowid')
      .all(checkId(projectId)) as unknown as MusicDirectorMessageRow[];
    return rows.map((row) => ({
      ...readMessageBody(row.message_json),
      actionTrace: JSON.parse(row.action_trace_json) ?? undefined,
    }));
  }

  private writeMessages(id: string, messages: MusicProjectMessage[]): number {
    if (!Array.isArray(messages) || !messages.length || messages.length > 64)
      throw new Error('每次写入的对话数量无效。');
    const insert = this.db.prepare(
      'INSERT INTO music_director_messages(project_id,id,message_json,action_trace_json) VALUES(?,?,?,?)'
    );
    const lookup = this.db.prepare(
      'SELECT message_json,action_trace_json FROM music_director_messages WHERE project_id=? AND id=?'
    );
    let count = 0;
    for (const raw of messages) {
      const { actionTrace, ...message } = checkMessage(raw);
      const body = JSON.stringify(message);
      const trace = JSON.stringify(actionTrace ?? null);
      const existing = lookup.get(id, message.id) as MusicDirectorMessageRow | undefined;
      if (existing) {
        const sameBody =
          existing.message_json === body || JSON.stringify(readMessageBody(existing.message_json)) === body;
        if (!sameBody || existing.action_trace_json !== trace) throw new Error('对话编号冲突。');
        continue;
      }
      insert.run(id, message.id, body, trace);
      count++;
    }
    return count;
  }

  appendMessages(projectId: string, messages: MusicProjectMessage[]): void {
    this.transaction(() => {
      this.requireProject(projectId);
      this.writeMessages(projectId, messages);
    });
  }

  commitMusicDirectorTurn(input: CommitMusicDirectorTurnInput): void {
    this.transaction(() => {
      this.requireProject(input.projectId);
      const stage = checkStage(input.stage);
      this.assertTextureSlotsAllowed(input.projectId, stage, input.messages);
      if (!this.writeMessages(input.projectId, input.messages)) return;
      this.saveProject(input.projectId, { stage, activeVersionId: input.activeVersionId });
    });
  }

  updateTrace(projectId: string, messageId: string, trace: readonly DirectorActionTraceItem[]): void {
    const changed = this.db
      .prepare('UPDATE music_director_messages SET action_trace_json=? WHERE project_id=? AND id=?')
      .run(JSON.stringify(checkTrace(trace)), checkId(projectId), checkId(messageId));
    if (!changed.changes) throw new Error('对话不存在。');
  }

  clearMessages(id: string): void {
    this.transaction(() => {
      this.requireProject(id);
      this.db.prepare('DELETE FROM music_director_messages WHERE project_id=?').run(id);
      this.db.prepare('UPDATE music_projects SET active_version_id=NULL WHERE id=?').run(id);
    });
  }

  listTemplates(): MusicTemplateSummary[] {
    return this.db
      .prepare('SELECT id,title,created_at AS createdAt FROM music_templates ORDER BY created_at DESC,id')
      .all() as unknown as MusicTemplateSummary[];
  }

  async saveTemplate(projectId: string, title: string): Promise<MusicTemplateSummary> {
    const record = this.requireProject(projectId);
    if (!record.stage?.shaderId) throw new Error('请先生成画面或手动选择舞台。');
    const template = { id: 'tpl-' + randomUUID(), title: checkText(title, 512), createdAt: Date.now() };
    await this.withAssetCopy(projectId, template.id, () => {
      this.db
        .prepare('INSERT INTO music_templates(id,title,record_json,created_at) VALUES(?,?,?,?)')
        .run(template.id, template.title, JSON.stringify({ ...record, activeVersionId: null }), template.createdAt);
    });
    return template;
  }

  async applyTemplate(templateId: string, title?: string): Promise<MusicProjectRecord> {
    const template = this.db.prepare('SELECT * FROM music_templates WHERE id=?').get(checkId(templateId)) as unknown as
      | MusicTemplateRow
      | undefined;
    if (!template) throw new Error('模板不存在。');
    const record = JSON.parse(template.record_json) as MusicProjectRecord;
    const id = randomUUID();
    return this.withAssetCopy(template.id, id, () => {
      this.createProject({
        id,
        title: title ?? template.title,
        prompt: record.prompt,
        aspectRatio: record.aspectRatio,
        modelId: record.modelId,
      });
      return this.saveProject(id, {
        stage: record.stage,
        trim: record.trim,
        lyrics: record.lyrics,
        audioId: record.audioId,
      });
    });
  }

  /**
   * 复制开始前登记回收意图。若程序崩溃，下次启动自动回收未提交的归属目录。
   */
  private async withAssetCopy<T>(from: string, to: string, commit: () => T): Promise<T> {
    this.queueCleanup(to);
    this.copying.add(to);
    try {
      await this.assets.copy(from, to);
      return this.transaction(() => {
        this.db.prepare('DELETE FROM music_pending_asset_cleanup WHERE owner_id=?').run(to);
        return commit();
      });
    } catch (error) {
      await this.cleanup(to);
      throw error;
    } finally {
      this.copying.delete(to);
    }
  }

  async deleteProject(id: string): Promise<void> {
    this.transaction(() => {
      if (this.db.prepare('DELETE FROM music_projects WHERE id=?').run(checkId(id)).changes) this.queueCleanup(id);
    });
    if (this.hasPending(id)) await this.cleanup(id);
  }

  async deleteTemplate(id: string): Promise<void> {
    this.transaction(() => {
      if (this.db.prepare('DELETE FROM music_templates WHERE id=?').run(checkId(id)).changes) this.queueCleanup(id);
    });
    if (this.hasPending(id)) await this.cleanup(id);
  }

  private hasPending(id: string): boolean {
    return (
      !this.copying.has(id) && !!this.db.prepare('SELECT 1 FROM music_pending_asset_cleanup WHERE owner_id=?').get(id)
    );
  }

  private queueCleanup(id: string): void {
    this.db.prepare('INSERT OR IGNORE INTO music_pending_asset_cleanup VALUES(?)').run(id);
  }

  private async cleanup(id: string): Promise<void> {
    const existing = this.cleaning.get(id);
    if (existing) return existing;
    const job = this.assets.remove(id).then(() => {
      this.db.prepare('DELETE FROM music_pending_asset_cleanup WHERE owner_id=?').run(id);
    });
    this.cleaning.set(id, job);
    try {
      await job;
    } finally {
      this.cleaning.delete(id);
    }
  }

  /**
   * 恢复上次进程结束时未完成的磁盘清理。
   */
  async recover(): Promise<void> {
    for (const row of this.db.prepare('SELECT owner_id FROM music_pending_asset_cleanup').all()) {
      await this.cleanup(checkId(String(row.owner_id)));
    }
  }
}
