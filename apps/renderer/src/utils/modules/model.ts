import { MODEL_PROVIDER_PRESETS } from '@prismreel/shared';
import type { ModelProfile } from '@prismreel/shared';

/**
 * 旧配置与新增表单采用同一地址校验，避免把凭证写入明文保存的接口地址。
 */
export const getModelBaseUrlError = (value: unknown): string => {
  if (typeof value !== 'string' || !/^https?:\/\/[^/\\\s]/i.test(value) || !URL.canParse(value)) {
    return '请填写 HTTP 或 HTTPS 接口地址';
  }
  const url = new URL(value);
  if (url.username || url.password || url.search || url.hash) {
    return '接口地址中不能包含凭证、查询参数或片段';
  }
  return '';
};

/**
 * 校验模型元数据是否满足进入创作的最低要求（免密钥服务或已加密保存 API Key）。
 */
export const isCreativeModelReady = (model: ModelProfile | null | undefined): model is ModelProfile => {
  if (typeof model?.id !== 'string' || !model.id.trim()) return false;
  if (typeof model.modelId !== 'string' || !model.modelId.trim() || getModelBaseUrlError(model.baseUrl)) return false;
  const provider = MODEL_PROVIDER_PRESETS.find((item) => item.id === model.provider);
  return Boolean(provider && (!provider.requiresApiKey || model.hasApiKey === true));
};
