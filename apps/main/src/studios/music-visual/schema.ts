import type { DatabaseSync } from 'node:sqlite';

/**
 * 在通用数据库的迁移事务内初始化音乐工程、模板和对话结构。
 */
export const migrateMusicVisualSchema = (db: DatabaseSync): void => {
  db.exec(`
    CREATE TABLE IF NOT EXISTS music_projects (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, prompt TEXT NOT NULL,
      aspect_ratio TEXT NOT NULL, model_id TEXT, scene_json TEXT,
      active_version_id TEXT, audio_id TEXT, lyrics_json TEXT NOT NULL, trim_json TEXT NOT NULL,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS music_projects_recent ON music_projects(updated_at DESC, id);
    CREATE UNIQUE INDEX IF NOT EXISTS music_project_asset_owner ON music_projects(id COLLATE NOCASE);
    CREATE TABLE IF NOT EXISTS music_templates (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, record_json TEXT NOT NULL, created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS music_director_messages (
      project_id TEXT NOT NULL REFERENCES music_projects(id) ON DELETE CASCADE,
      id TEXT NOT NULL, message_json TEXT NOT NULL, action_trace_json TEXT NOT NULL,
      PRIMARY KEY(project_id,id)
    );
    CREATE TABLE IF NOT EXISTS music_pending_asset_cleanup (owner_id TEXT PRIMARY KEY);
  `);
};
