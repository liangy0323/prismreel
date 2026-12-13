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

const MAX_CALL_CHARS = 512_000;
const MAX_BATCH_CALLS = 24;

const record = (value: unknown): Record<string, unknown> => (isPlainRecord(value) ? value : {});
const string = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined);
const tokens = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;

const parseToolArgumentsObject = (raw: string): Record<string, unknown> => {
  try {
    const parsed: unknown = JSON.parse(raw.trim() || '{}');
    return isPlainRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

const toOpenAiMessages = (messages: readonly ChatWireMessage[]): Record<string, unknown>[] =>
  messages.map((message) => {
    if (message.role === 'tool') {
      return { role: 'tool', tool_call_id: message.tool_call_id, content: message.content };
    }
    if (message.role === 'assistant') {
      const payload: Record<string, unknown> = { role: 'assistant', content: message.content };
      if ('reasoning_content' in message && message.reasoning_content !== undefined) {
        payload.reasoning_content = message.reasoning_content;
      }
      if ('tool_calls' in message && message.tool_calls?.length) {
        payload.tool_calls = message.tool_calls;
      }
      return payload;
    }
    return { role: message.role, content: message.content };
  });

const toAnthropicPayload = (
  messages: readonly ChatWireMessage[]
): { system?: string; messages: Record<string, unknown>[] } => {
  const systemParts: string[] = [];
  const encoded: Record<string, unknown>[] = [];
  for (const message of messages) {
    if (message.role === 'system') {
      if (message.content) systemParts.push(message.content);
      continue;
    }
    if (message.role === 'tool') {
      const block: Record<string, unknown> = {
        type: 'tool_result',
        tool_use_id: message.tool_call_id,
        content: message.content,
        ...(message.isError ? { is_error: true } : {}),
      };
      const prev = encoded.at(-1);
      if (prev && prev.role === 'user' && Array.isArray(prev.content)) {
        (prev.content as Record<string, unknown>[]).push(block);
      } else {
        encoded.push({ role: 'user', content: [block] });
      }
      continue;
    }
    if (message.role === 'assistant' && 'tool_calls' in message && message.tool_calls?.length) {
      const content: Record<string, unknown>[] = [];
      if (message.content) content.push({ type: 'text', text: message.content });
      for (const call of message.tool_calls) {
        content.push({
          type: 'tool_use',
          id: call.id,
          name: call.function.name,
          input: parseToolArgumentsObject(call.function.arguments),
        });
      }
      encoded.push({ role: 'assistant', content });
      continue;
    }
    if (message.role === 'user') {
      const prev = encoded.at(-1);
      if (prev && prev.role === 'user' && Array.isArray(prev.content)) {
        (prev.content as Record<string, unknown>[]).push({ type: 'text', text: message.content });
      } else {
        encoded.push({ role: 'user', content: message.content });
      }
      continue;
    }
    encoded.push({ role: 'assistant', content: message.content ?? '' });
  }
  const system = systemParts.join('\n\n');
  return { ...(system ? { system } : {}), messages: encoded };
};

const toResponsesPayload = (
  messages: readonly ChatWireMessage[]
): { instructions?: string; input: Record<string, unknown>[] } => {
  const instructionsParts: string[] = [];
  const input: Record<string, unknown>[] = [];
  for (const message of messages) {
    if (message.role === 'system') {
      if (message.content) instructionsParts.push(message.content);
      continue;
    }
    if (message.role === 'tool') {
      input.push({
        type: 'function_call_output',
        call_id: message.tool_call_id,
        output: message.content,
      });
      continue;
    }
    if (message.role === 'assistant') {
      if (message.content) input.push({ role: 'assistant', content: message.content });
      if ('tool_calls' in message && message.tool_calls?.length) {
        for (const call of message.tool_calls) {
          input.push({
            type: 'function_call',
            call_id: call.id,
            name: call.function.name,
            arguments: call.function.arguments,
          });
        }
      }
      continue;
    }
    input.push({ role: 'user', content: message.content });
  }
  const instructions = instructionsParts.join('\n\n');
  return { ...(instructions ? { instructions } : {}), input };
};

const toOllamaMessages = (messages: readonly ChatWireMessage[]): Record<string, unknown>[] =>
  messages.map((message) => {
    if (message.role === 'tool') {
      return {
        role: 'tool',
        content: message.content,
        ...(message.name ? { tool_name: message.name } : {}),
      };
    }
    if (message.role === 'assistant') {
      const payload: Record<string, unknown> = { role: 'assistant', content: message.content ?? '' };
      if ('tool_calls' in message && message.tool_calls?.length) {
        payload.tool_calls = message.tool_calls.map((call) => ({
          function: {
            name: call.function.name,
            arguments: parseToolArgumentsObject(call.function.arguments),
          },
        }));
      }
      return payload;
    }
    return { role: message.role, content: message.content };
  });

/**
 * 以模型配置选取请求格式。四种协议均支持标准流式 Tool Calling。
 * Ollama 根地址和 /api 路径使用原生协议，v1 端点使用 OpenAI 兼容协议。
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
    const { instructions, input } = toResponsesPayload(messages);
    return {
      protocol: 'responses',
      endpoint,
      headers,
      body: {
        model: credentials.modelId,
        stream: true,
        store: false,
        ...(instructions ? { instructions } : {}),
        input,
        ...(options.tools?.length
          ? {
              tools: options.tools.map(({ name, description, parameters }) => ({
                type: 'function',
                name,
                description,
                parameters,
              })),
            }
          : {}),
        ...(options.maxTokens === undefined ? {} : { max_output_tokens: options.maxTokens }),
        ...(options.temperature === undefined ? {} : { temperature: options.temperature }),
      },
    };
  }
  const protocol: WireProtocol =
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
  const body: Record<string, unknown> = { model: credentials.modelId, stream: true };
  if (protocol === 'anthropic') {
    headers['x-api-key'] = credentials.apiKey;
    headers['anthropic-version'] = '2023-06-01';
    const { system, messages: encoded } = toAnthropicPayload(messages);
    if (system) body.system = system;
    body.messages = encoded;
    if (options.tools?.length) {
      body.tools = options.tools.map(({ name, description, parameters }) => ({
        name,
        description,
        input_schema: parameters,
      }));
    }
    body.max_tokens = options.maxTokens ?? 4096;
    if (options.temperature !== undefined) body.temperature = options.temperature;
  } else if (protocol === 'ollama') {
    if (credentials.apiKey) headers.Authorization = 'Bearer ' + credentials.apiKey;
    body.messages = toOllamaMessages(messages);
    if (options.tools?.length) {
      body.tools = options.tools.map((definition) => ({ type: 'function', function: definition }));
    }
    if (options.temperature !== undefined || options.maxTokens !== undefined) {
      body.options = { temperature: options.temperature, num_predict: options.maxTokens };
    }
  } else {
    if (credentials.apiKey) headers.Authorization = 'Bearer ' + credentials.apiKey;
    body.messages = toOpenAiMessages(messages);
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
  return { protocol, endpoint, headers, body };
};

const validateOrderedCalls = (ordered: ChatFunctionCall[]): ChatFunctionCall[] => {
  const ids = new Set<string>();
  for (const call of ordered) {
    if (!call.id.trim() || ids.has(call.id) || call.id.length > 256 || !call.function.name.trim()) {
      throw new SyntaxError('工具编号或名称无效。');
    }
    ids.add(call.id);
  }
  return ordered;
};

/**
 * 按工具索引收集 OpenAI Chat Completions 分片。在完成帧之前不解析 JSON 参数或触发宿主操作。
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
    if (size > MAX_CALL_CHARS) throw new SyntaxError('工具响应超限。');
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
        if (index === undefined || index >= MAX_BATCH_CALLS || (fragment.type && fragment.type !== 'function')) {
          throw new SyntaxError('工具调用类型或索引无效。');
        }
        const fn = record(fragment.function);
        const call: ChatFunctionCall = calls.get(index) ?? {
          id: '',
          type: 'function',
          function: { name: '', arguments: '' },
        };
        const id = append(fragment.id);
        const name = append(fn.name);
        if (id && id !== call.id) call.id += id;
        if (name && name !== call.function.name) call.function.name += name;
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
      for (const index of [...calls.keys()].sort((a, b) => a - b)) {
        const call = calls.get(index);
        if (call) ordered.push(call);
      }
      return { calls: validateOrderedCalls(ordered), reasoningContent };
    },
  };
};

const createAnthropicCallReader = (): ChatCallReader => {
  const blocks = new Map<number, { call: ChatFunctionCall; initialInput?: Record<string, unknown> }>();
  let size = 0;
  let seq = 0;
  const track = (text: string): string => {
    size += text.length;
    if (size > MAX_CALL_CHARS) throw new SyntaxError('工具响应超限。');
    return text;
  };
  return {
    push(raw: unknown): boolean {
      const event = record(raw);
      if (event.type === 'content_block_start') {
        const block = record(event.content_block);
        if (block.type !== 'tool_use') return false;
        const index = tokens(event.index ?? seq++) ?? seq;
        if (blocks.size >= MAX_BATCH_CALLS) throw new SyntaxError('单步工具调用数量超限。');
        const id = string(block.id) ?? '';
        const name = string(block.name) ?? '';
        track(id + name);
        blocks.set(index, {
          call: { id, type: 'function', function: { name, arguments: '' } },
          initialInput: isPlainRecord(block.input) && Object.keys(block.input).length ? block.input : undefined,
        });
        return true;
      }
      if (event.type === 'content_block_delta') {
        const delta = record(event.delta);
        if (delta.type !== 'input_json_delta') return false;
        const index = tokens(event.index);
        const entry = index !== undefined ? blocks.get(index) : undefined;
        if (!entry) throw new SyntaxError('收到未知工具块的参数分片。');
        if (typeof delta.partial_json === 'string') {
          entry.call.function.arguments += track(delta.partial_json);
        }
        return true;
      }
      // 非流式单包 JSON 响应
      if (Array.isArray(event.content)) {
        let found = false;
        for (const item of event.content) {
          const block = record(item);
          if (block.type !== 'tool_use') continue;
          if (blocks.size >= MAX_BATCH_CALLS) throw new SyntaxError('单步工具调用数量超限。');
          const id = string(block.id) ?? '';
          const name = string(block.name) ?? '';
          const args = JSON.stringify(isPlainRecord(block.input) ? block.input : {});
          track(id + name + args);
          blocks.set(seq++, {
            call: { id, type: 'function', function: { name, arguments: args } },
          });
          found = true;
        }
        return found;
      }
      return false;
    },
    finish() {
      const ordered: ChatFunctionCall[] = [];
      for (const index of [...blocks.keys()].sort((a, b) => a - b)) {
        const entry = blocks.get(index);
        if (!entry) continue;
        if (!entry.call.function.arguments) {
          entry.call.function.arguments = JSON.stringify(entry.initialInput ?? {});
        }
        ordered.push(entry.call);
      }
      return { calls: validateOrderedCalls(ordered) };
    },
  };
};

const createResponsesCallReader = (): ChatCallReader => {
  const order: string[] = [];
  const calls = new Map<string, ChatFunctionCall>();
  const indexToKey = new Map<number, string>();
  let size = 0;
  let seq = 0;
  const track = (text: string): string => {
    size += text.length;
    if (size > MAX_CALL_CHARS) throw new SyntaxError('工具响应超限。');
    return text;
  };
  const ensure = (key: string, outputIndex?: number): ChatFunctionCall => {
    let call = calls.get(key);
    if (!call) {
      if (calls.size >= MAX_BATCH_CALLS) throw new SyntaxError('单步工具调用数量超限。');
      call = { id: '', type: 'function', function: { name: '', arguments: '' } };
      calls.set(key, call);
      order.push(key);
    }
    if (outputIndex !== undefined) indexToKey.set(outputIndex, key);
    return call;
  };
  const ingestItem = (item: Record<string, unknown>, outputIndex?: number, overwriteArgs = false): boolean => {
    if (item.type !== 'function_call') return false;
    const key =
      string(item.id) ??
      string(item.call_id) ??
      (outputIndex !== undefined ? (indexToKey.get(outputIndex) ?? 'idx-' + outputIndex) : 'seq-' + ++seq);
    const call = ensure(key, outputIndex);
    const callId = string(item.call_id) ?? string(item.id);
    if (callId) call.id = callId;
    const name = string(item.name);
    if (name) call.function.name = name;
    if (typeof item.arguments === 'string' && (overwriteArgs || !call.function.arguments)) {
      call.function.arguments = track(item.arguments);
    }
    return true;
  };
  return {
    push(raw: unknown): boolean {
      const event = record(raw);
      const outputIndex = tokens(event.output_index);
      if (event.type === 'response.output_item.added') {
        return ingestItem(record(event.item), outputIndex, false);
      }
      if (event.type === 'response.function_call_arguments.delta') {
        const key = string(event.item_id) ?? (outputIndex !== undefined ? indexToKey.get(outputIndex) : undefined);
        if (!key) throw new SyntaxError('收到未关联的函数参数增量。');
        const call = ensure(key, outputIndex);
        if (typeof event.delta === 'string') call.function.arguments += track(event.delta);
        return true;
      }
      if (event.type === 'response.function_call_arguments.done') {
        const key = string(event.item_id) ?? (outputIndex !== undefined ? indexToKey.get(outputIndex) : undefined);
        if (!key) return false;
        const call = ensure(key, outputIndex);
        if (typeof event.arguments === 'string') call.function.arguments = track(event.arguments);
        return true;
      }
      if (event.type === 'response.output_item.done') {
        return ingestItem(record(event.item), outputIndex, true);
      }
      if (event.object === 'response' && Array.isArray(event.output)) {
        let found = false;
        for (const [idx, row] of event.output.entries()) {
          if (ingestItem(record(row), idx, true)) found = true;
        }
        return found;
      }
      return false;
    },
    finish() {
      const ordered = order.map((key) => calls.get(key)!).filter(Boolean);
      return { calls: validateOrderedCalls(ordered) };
    },
  };
};

const createOllamaCallReader = (): ChatCallReader => {
  const ordered: ChatFunctionCall[] = [];
  let size = 0;
  let seq = 0;
  const track = (text: string): string => {
    size += text.length;
    if (size > MAX_CALL_CHARS) throw new SyntaxError('工具响应超限。');
    return text;
  };
  return {
    push(raw: unknown): boolean {
      const message = record(record(raw).message);
      const list = message.tool_calls;
      if (!Array.isArray(list) || !list.length) return false;
      for (const item of list) {
        if (ordered.length >= MAX_BATCH_CALLS) throw new SyntaxError('单步工具调用数量超限。');
        const fragment = record(item);
        const fn = record(fragment.function);
        const name = string(fn.name) ?? '';
        const rawArgs = fn.arguments;
        const args = typeof rawArgs === 'string' ? rawArgs : isPlainRecord(rawArgs) ? JSON.stringify(rawArgs) : '{}';
        const id = string(fragment.id) ?? 'ollama-call-' + ++seq;
        track(id + name + args);
        ordered.push({ id, type: 'function', function: { name, arguments: args } });
      }
      return true;
    },
    finish() {
      return { calls: validateOrderedCalls(ordered) };
    },
  };
};

/**
 * 按协议创建对应的原生工具调用流式读取器。
 */
export const createProtocolCallReader = (protocol: WireProtocol): ChatCallReader => {
  switch (protocol) {
    case 'anthropic':
      return createAnthropicCallReader();
    case 'responses':
      return createResponsesCallReader();
    case 'ollama':
      return createOllamaCallReader();
    default:
      return createChatCallReader();
  }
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
    const done = raw.done === true;
    return {
      text: string(message.content),
      reasoning: string(message.thinking),
      usage: usage(raw.prompt_eval_count, raw.eval_count),
      finishReason: normalizeFinish(raw.done_reason) ?? (done ? 'stop' : undefined),
      terminal: done,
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
