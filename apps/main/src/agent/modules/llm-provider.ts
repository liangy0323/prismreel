import type { LlmFinishReason, LlmTokenUsage } from '@prismreel/shared';

import { isPlainRecord } from './director-values';
import type {
  ChatCallReader,
  ChatFunctionCall,
  ChatStreamOptions,
  ChatWireMessage,
  ModelEvent,
  ModelRequest,
  ResolvedModelCredentials,
  WireProtocol,
} from '@/types';

/**
 * 以模型配置选取请求格式。Ollama 根地址和 /api 路径使用原生协议，v1 端点使用兼容协议。
 */
export const buildLlmRequest = (
  credentials: ResolvedModelCredentials,
  messages: readonly ChatWireMessage[],
  options: ChatStreamOptions
): ModelRequest => {
  const endpoint = new URL(credentials.baseUrl);
  if ((endpoint.protocol !== 'http:' && endpoint.protocol !== 'https:') || endpoint.username || endpoint.password) {
    throw new TypeError('模型接口地址必须使用 HTTP 或 HTTPS，凭据通过请求头传递。');
  }
  const basePath = endpoint.pathname.replace(/\/+$/, '');
  if (
    (credentials.provider === 'openai' || credentials.provider === 'openai-compatible') &&
    basePath.endsWith('/responses')
  ) {
    endpoint.pathname = basePath;
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream, application/json',
    };
    if (credentials.apiKey) headers.Authorization = 'Bearer ' + credentials.apiKey;
    return {
      protocol: 'responses',
      endpoint,
      headers,
      body: {
        model: credentials.modelId,
        stream: true,
        store: false,
        input: messages,
        ...(options.maxTokens === undefined ? {} : { max_output_tokens: options.maxTokens }),
        ...(options.temperature === undefined ? {} : { temperature: options.temperature }),
      },
    };
  }
  const protocol =
    credentials.provider === 'anthropic'
      ? 'anthropic'
      : credentials.provider === 'ollama' && (!basePath || /\/api(?:\/chat)?$/.test(basePath))
        ? 'ollama'
        : 'openai';
  const suffix = protocol === 'anthropic' ? '/messages' : protocol === 'ollama' ? '/chat' : '/chat/completions';
  const path = protocol === 'ollama' && !basePath ? '/api' : basePath;
  endpoint.pathname = path.endsWith(suffix) ? path : path + suffix;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: protocol === 'ollama' ? 'application/x-ndjson, application/json' : 'text/event-stream, application/json',
  };
  const body: Record<string, unknown> = { model: credentials.modelId, stream: true, messages };
  if (protocol === 'anthropic') {
    headers['x-api-key'] = credentials.apiKey;
    headers['anthropic-version'] = '2023-06-01';
    const system = messages
      .filter(({ role }) => role === 'system')
      .map(({ content }) => content)
      .join('\n\n');
    if (system) body.system = system;
    body.messages = messages.filter(({ role }) => role !== 'system');
    body.max_tokens = options.maxTokens ?? 4096;
    if (options.temperature !== undefined) body.temperature = options.temperature;
  } else {
    if (credentials.apiKey) headers.Authorization = 'Bearer ' + credentials.apiKey;
    if (protocol === 'ollama') {
      if (options.temperature !== undefined || options.maxTokens !== undefined) {
        body.options = { temperature: options.temperature, num_predict: options.maxTokens };
      }
    } else {
      if (options.tools?.length) {
        body.tools = options.tools.map((definition) => ({ type: 'function', function: definition }));
      }
      const isOfficialOpenAi = credentials.provider === 'openai' && endpoint.origin === 'https://api.openai.com';
      if (options.temperature !== undefined) body.temperature = options.temperature;
      if (options.maxTokens !== undefined) {
        body[isOfficialOpenAi ? 'max_completion_tokens' : 'max_tokens'] = options.maxTokens;
      }
      if (isOfficialOpenAi) {
        body.stream_options = { include_usage: true };
      }
    }
  }
  return { protocol, endpoint, headers, body };
};

const record = (value: unknown): Record<string, unknown> => (isPlainRecord(value) ? value : {});
const string = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined);
const tokens = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;

/**
 * 按工具索引收集交错的 Chat 分片。只请求一个候选，拒绝混入别的候选和无编号的调用。
 * 在完成帧之前不解析 JSON 参数或触发宿主操作。
 */
export const createChatCallReader = (): ChatCallReader => {
  const calls = new Map<number, ChatFunctionCall>();
  let reasoningContent: string | undefined;
  let size = 0;
  let ended = false;
  const append = (value: unknown): string => {
    if (value === undefined || value === null) return '';
    if (typeof value !== 'string') throw new SyntaxError('工具分片必须是文本。');
    size += value.length;
    if (size > 256_000) throw new SyntaxError('工具响应超限。');
    return value;
  };
  return {
    push(raw: unknown): boolean {
      const choices = record(raw).choices;
      if (!Array.isArray(choices) || !choices.length) return false;
      const choice = record(choices[0]);
      if (choices.length > 1 || (choice.index ?? 0) !== 0) throw new SyntaxError('模型返回了多个候选。');
      const message = record(choice.delta ?? choice.message);
      if (typeof message.content === 'string') append(message.content);
      if (typeof message.reasoning_content === 'string') {
        reasoningContent = (reasoningContent ?? '') + append(message.reasoning_content);
      }
      const parts = message.tool_calls ?? [];
      if (!Array.isArray(parts) || (ended && parts.length)) throw new SyntaxError('工具响应顺序无效。');
      for (const [position, part] of parts.entries()) {
        const fragment = record(part);
        const index = tokens(fragment.index ?? position);
        if (index === undefined || index >= 12 || (fragment.type && fragment.type !== 'function')) {
          throw new SyntaxError('工具调用类型或索引无效。');
        }
        const fn = record(fragment.function);
        const call: ChatFunctionCall = calls.get(index) ?? {
          id: '',
          type: 'function',
          function: { name: '', arguments: '' },
        };
        // 某些兼容网关在参数增量上重复携带完整编号与名称，参数本身始终按原样追加。
        const id = append(fragment.id);
        const name = append(fn.name);
        if (id !== call.id) call.id += id;
        if (name !== call.function.name) call.function.name += name;
        call.function.arguments += append(fn.arguments);
        calls.set(index, call);
      }
      if (choice.finish_reason) {
        ended = true;
        if (choice.finish_reason === 'tool_calls' && !calls.size) throw new SyntaxError('模型未提供工具调用。');
      }
      return parts.length > 0;
    },
    finish() {
      const ordered: ChatFunctionCall[] = [];
      const ids = new Set<string>();
      for (let index = 0; index < calls.size; index++) {
        const call = calls.get(index);
        if (!call?.id.trim() || ids.has(call.id) || call.id.length > 256 || !call.function.name.trim()) {
          throw new SyntaxError('工具编号或名称无效。');
        }
        ordered.push(call);
        ids.add(call.id);
      }
      return { calls: ordered, reasoningContent };
    },
  };
};

const usage = (prompt: unknown, completion: unknown, total?: unknown): LlmTokenUsage | undefined => {
  const promptTokens = tokens(prompt);
  const completionTokens = tokens(completion);
  const totalTokens = tokens(total);
  if (promptTokens === undefined && completionTokens === undefined && totalTokens === undefined) return undefined;
  return {
    ...(promptTokens === undefined ? {} : { promptTokens }),
    ...(completionTokens === undefined ? {} : { completionTokens }),
    ...(totalTokens === undefined ? {} : { totalTokens }),
  };
};

const normalizeFinish = (value: unknown): LlmFinishReason | undefined => {
  if (!string(value)) return undefined;
  switch (value) {
    case 'stop':
    case 'stop_sequence':
    case 'end_turn':
    case 'tool_use':
    case 'tool_calls':
      return 'stop';
    case 'max_tokens':
    case 'length':
    case 'model_context_window_exceeded':
      return 'length';
    case 'content_filter':
    case 'refusal':
      return 'content-filter';
    case 'aborted':
    case 'cancelled':
      return 'aborted';
    default:
      return 'unknown';
  }
};

const errorStatus = (error: unknown): number => {
  const item = record(error);
  if (typeof item.status === 'number' && item.status >= 400 && item.status <= 599) return item.status;
  switch (item.type ?? item.code) {
    case 'authentication_error':
    case 'invalid_api_key':
    case 'permission_error':
      return 401;
    case 'rate_limit_error':
    case 'rate_limit_exceeded':
      return 429;
    case 'overloaded_error':
    case 'api_error':
    case 'server_error':
      return 503;
    default:
      return 400;
  }
};

/**
 * 将 SSE、NDJSON 或单包 JSON 的供应商字段统一为内部增量和完成元数据。
 */
export const normalizeModelEvent = (protocol: WireProtocol, raw: unknown): ModelEvent => {
  if (!isPlainRecord(raw)) throw new SyntaxError('模型事件必须是对象。');
  if (raw.error || raw.type === 'error') return { errorStatus: errorStatus(raw.error) };

  if (protocol === 'anthropic') {
    const initial = record(raw.message);
    const reported = record(raw.usage ?? initial.usage);
    const delta = record(raw.delta);
    const block = record(raw.content_block);
    const parts = Array.isArray(raw.content) ? raw.content.map(record) : [];
    const text =
      delta.type === 'text_delta'
        ? string(delta.text)
        : block.type === 'text'
          ? string(block.text)
          : parts
              .filter(({ type }) => type === 'text')
              .map(({ text }) => string(text) ?? '')
              .join('');
    const reasoning =
      delta.type === 'thinking_delta'
        ? string(delta.thinking)
        : block.type === 'thinking'
          ? string(block.thinking)
          : parts
              .filter(({ type }) => type === 'thinking')
              .map(({ thinking }) => string(thinking) ?? '')
              .join('');
    return {
      text: text || undefined,
      reasoning: reasoning || undefined,
      usage: usage(reported.input_tokens, reported.output_tokens),
      finishReason: normalizeFinish(delta.stop_reason ?? raw.stop_reason),
      terminal: raw.type === 'message_stop',
    };
  }

  if (protocol === 'responses') {
    if (raw.type === 'response.output_text.delta' || raw.type === 'response.refusal.delta')
      return { text: string(raw.delta) };
    if (raw.type === 'response.reasoning_summary_text.delta') return { reasoning: string(raw.delta) };
    const single = raw.object === 'response';
    if (!single && !['response.failed', 'response.completed', 'response.incomplete'].includes(String(raw.type)))
      return {};
    const response = single ? raw : record(raw.response);
    if (raw.type === 'response.failed' || response.status === 'failed')
      return { errorStatus: errorStatus(response.error) };
    const reported = record(response.usage);
    const reason = record(response.incomplete_details).reason;
    // 流的完成帧会重复全文，仅在一次性 JSON 回复中提取全文。
    const parts =
      single && Array.isArray(response.output)
        ? response.output.map(record).flatMap((item) => (Array.isArray(item.content) ? item.content.map(record) : []))
        : [];
    return {
      text:
        parts
          .filter((part) => part.type === 'output_text' || part.type === 'refusal')
          .map((part) => part.text ?? part.refusal)
          .join('') || undefined,
      usage: usage(reported.input_tokens, reported.output_tokens, reported.total_tokens),
      finishReason:
        reason === 'max_output_tokens'
          ? 'length'
          : reason === 'content_filter'
            ? 'content-filter'
            : raw.type === 'response.incomplete' || response.status === 'incomplete'
              ? 'unknown'
              : 'stop',
      terminal: true,
    };
  }

  if (protocol === 'ollama') {
    const message = record(raw.message);
    return {
      text: string(message.content),
      reasoning: string(message.thinking),
      usage: usage(raw.prompt_eval_count, raw.eval_count),
      finishReason: normalizeFinish(raw.done_reason),
      terminal: raw.done === true,
    };
  }

  const choice = record(Array.isArray(raw.choices) ? raw.choices[0] : undefined);
  const message = record(choice.delta ?? choice.message);
  const reported = record(raw.usage);
  return {
    text: string(message.content),
    reasoning: string(message.reasoning_content ?? message.reasoning),
    usage: usage(reported.prompt_tokens, reported.completion_tokens, reported.total_tokens),
    finishReason: normalizeFinish(choice.finish_reason),
  };
};
