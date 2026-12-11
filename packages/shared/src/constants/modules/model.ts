import type { ModelProviderId, ModelProviderPreset } from '../../types/modules/model';

/**
 * 允许写入本地 SQLite 的合法模型提供商列表，供主进程与渲染端共用校验
 */
export const MODEL_PROVIDER_IDS: readonly ModelProviderId[] = [
  'deepseek',
  'qwen',
  'kimi',
  'glm',
  'minimax',
  'openai',
  'gemini',
  'anthropic',
  'ollama',
  'openai-compatible',
] as const;

/**
 * 内置主流模型厂商预设清单，用于设置页一键填充端点与默认模型 ID
 */
export const MODEL_PROVIDER_PRESETS: readonly ModelProviderPreset[] = [
  {
    id: 'deepseek',
    requiresApiKey: true,
    name: 'DeepSeek',
    defaultBaseUrl: 'https://api.deepseek.com/v1',
    defaultModelId: 'deepseek-chat',
    placeholderApiKey: 'sk-...',
    description: '高性价比国产主力，擅长中文场景策划与结构化动效参数编排。',
  },
  {
    id: 'qwen',
    requiresApiKey: true,
    name: '通义千问',
    defaultBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModelId: 'qwen-plus',
    placeholderApiKey: 'sk-...',
    description: '阿里云百炼 OpenAI 兼容接口，中文语境与多模态理解稳定。',
  },
  {
    id: 'kimi',
    requiresApiKey: true,
    name: 'Kimi',
    defaultBaseUrl: 'https://api.moonshot.cn/v1',
    defaultModelId: 'kimi-k2-0905-preview',
    placeholderApiKey: 'sk-...',
    description: '月之暗面开放平台，超长上下文与复杂导演分镜规划能力出色。',
  },
  {
    id: 'glm',
    requiresApiKey: true,
    name: '智谱 GLM',
    defaultBaseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModelId: 'glm-4.5',
    placeholderApiKey: '填写智谱 API Key',
    description: '智谱开放平台主力模型，中文指令遵循与工具调用响应迅速。',
  },
  {
    id: 'minimax',
    requiresApiKey: true,
    name: 'MiniMax',
    defaultBaseUrl: 'https://api.minimax.chat/v1',
    defaultModelId: 'MiniMax-M1',
    placeholderApiKey: '填写 MiniMax API Key',
    description: 'MiniMax 开放平台，长文本推理与创意叙事风格细腻自然。',
  },
  {
    id: 'openai',
    requiresApiKey: true,
    name: 'OpenAI (GPT)',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModelId: 'gpt-5',
    placeholderApiKey: 'sk-...',
    description: '海外三剑客之一，综合推理与复杂视觉参数拆解精准稳健。',
  },
  {
    id: 'gemini',
    requiresApiKey: true,
    name: 'Google Gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModelId: 'gemini-2.5-pro',
    placeholderApiKey: 'AIza...',
    description: '海外三剑客之一，超长上下文与多模态视觉审美能力出众。',
  },
  {
    id: 'anthropic',
    requiresApiKey: true,
    name: 'Claude (Opus)',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    defaultModelId: 'claude-opus-4-20250514',
    placeholderApiKey: 'sk-ant-...',
    description: '海外三剑客之一，GLSL 着色器与代码级精细编排能力顶尖。',
  },
  {
    id: 'ollama',
    requiresApiKey: false,
    name: 'Ollama 本地模型',
    defaultBaseUrl: 'http://127.0.0.1:11434/v1',
    defaultModelId: 'qwen3:14b',
    placeholderApiKey: '本地运行可留空',
    description: '100% 离线本机推理，无需 API Key，保护隐私零费用。',
  },
  {
    id: 'openai-compatible',
    requiresApiKey: true,
    name: '自定义 OpenAI 兼容',
    defaultBaseUrl: '',
    defaultModelId: '',
    placeholderApiKey: '填写对应网关 API Key',
    description: '接入任意 OpenAI 协议兼容的私有网关或中转服务。',
  },
];
