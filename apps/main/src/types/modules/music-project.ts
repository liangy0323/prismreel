/**
 * 最近工程查询返回的 SQLite 字段。
 */
export interface MusicProjectSummaryRow {
  id: string;
  title: string;
  prompt: string;
  aspect_ratio: '16:9' | '9:16' | '1:1';
  model_id: string | null;
  created_at: number;
  updated_at: number;
}

/**
 * 音乐工程完整查询结果。
 */
export interface MusicProjectRow extends MusicProjectSummaryRow {
  scene_json: string | null;
  active_version_id: string | null;
  audio_id: string | null;
  lyrics_json: string;
  trim_json: string;
}

/**
 * 个人模板的独立工程快照行。
 */
export interface MusicTemplateRow {
  id: string;
  title: string;
  record_json: string;
  created_at: number;
}

/**
 * 对话正文与动作轨迹独立编码，轨迹更新不会改写版本快照。
 */
export interface MusicDirectorMessageRow {
  message_json: string;
  action_trace_json: string;
}
