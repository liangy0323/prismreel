/**
 * 最近工程查询返回的 SQLite 字段。
 */
export interface MusicProjectSummaryRow {
  /**
   * 工程主键，关联消息和本地素材
   */
  id: string;
  /**
   * 最近作品中展示的名称
   */
  title: string;
  /**
   * 新建工程时的创作指令
   */
  prompt: string;
  /**
   * 持久化的画幅比例
   */
  aspect_ratio: '16:9' | '9:16' | '1:1';
  /**
   * 工程绑定的模型配置标识，可为空
   */
  model_id: string | null;
  /**
   * 创建工程的毫秒时间戳
   */
  created_at: number;
  /**
   * 最近一次修改的毫秒时间戳，用于最近作品排序
   */
  updated_at: number;
}

/**
 * 音乐工程完整查询结果。
 */
export interface MusicProjectRow extends MusicProjectSummaryRow {
  /**
   * 可编辑舞台的序列化快照，无画面时可为空
   */
  scene_json: string | null;
  /**
   * 当前采用的导演消息版本，手动编辑后可为空
   */
  active_version_id: string | null;
  /**
   * 归属于当前工程的本地音轨标识
   */
  audio_id: string | null;
  /**
   * 按时间排序的歌词行数据
   */
  lyrics_json: string;
  /**
   * 裁剪范围及淡入淡出参数
   */
  trim_json: string;
}

/**
 * 个人模板的独立工程快照行。
 */
export interface MusicTemplateRow {
  /**
   * 独立模板的主键
   */
  id: string;
  /**
   * 模板在创作大厅的显示名称
   */
  title: string;
  /**
   * 与原工程分离的可复用快照
   */
  record_json: string;
  /**
   * 保存模板的毫秒时间戳
   */
  created_at: number;
}

/**
 * 对话正文与动作轨迹独立编码，轨迹更新不会改写版本快照。
 */
export interface MusicDirectorMessageRow {
  /**
   * 导演或用户消息正文与版本快照
   */
  message_json: string;
  /**
   * 可独立更新的工具执行记录
   */
  action_trace_json: string;
}

/**
 * 复制和删除工程或模板时使用的受控图片资产操作。
 */
export interface AssetOwners {
  /**
   * 将源工程或模板的素材复制给新归属方
   */
  copy: (from: string, to: string) => Promise<void>;
  /**
   * 删除指定工程或模板独占的图片副本
   */
  remove: (id: string) => Promise<void>;
}
