/**
 * 工程、模板与导演事务通道清单。
 */
export const MUSIC_PROJECT_CHANNELS = {
  MUSIC_PROJECT_LIST: 'music:project-list',
  MUSIC_PROJECT_GET: 'music:project-get',
  MUSIC_PROJECT_CREATE: 'music:project-create',
  MUSIC_PROJECT_SAVE: 'music:project-save',
  MUSIC_PROJECT_DELETE: 'music:project-delete',
  MUSIC_MESSAGE_LIST: 'music:message-list',
  MUSIC_MESSAGE_APPEND: 'music:message-append',
  MUSIC_MESSAGE_TRACE: 'music:message-trace',
  MUSIC_MESSAGE_CLEAR: 'music:message-clear',
  MUSIC_DIRECTOR_COMMIT: 'music:director-commit',
  MUSIC_TEMPLATE_LIST: 'music:template-list',
  MUSIC_TEMPLATE_SAVE: 'music:template-save',
  MUSIC_TEMPLATE_APPLY: 'music:template-apply',
  MUSIC_TEMPLATE_DELETE: 'music:template-delete',
  MUSIC_THREE_SANDBOX_CONNECT: 'music:three-sandbox-connect',
  MUSIC_THREE_SANDBOX_PORT: 'music:three-sandbox-port',
} as const;

/**
 * 内置灵感说明在工程内的固定消息 ID，独立于用户与模型的对话轮次。
 */
export const MUSIC_INSPIRATION_NOTE_ID = 'inspiration-note';
