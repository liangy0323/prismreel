import { stripLocalPathsFromText } from '@prismreel/shared';
import type { DirectorSessionCall, DirectorToolResult, LlmTokenUsage } from '@prismreel/shared';

import type { ChatFunctionCall, ChatWireMessage, ToolSession, ToolStudio } from '@/types';

import { isPlainRecord } from './director-values';
import { LlmStreamError, streamLlmCompletion, ToolUnsupportedError } from './llm-stream';
import { trimAgentHistory } from './prompt-builder';

export { ToolUnsupportedError };

const MAX_STEPS = 6;
const MAX_CALLS = 12;
const MAX_ERRORS = 4;
const MAX_CONTEXT_CHARS = 160_000;

/**
 * 授权信息仅通过供应商请求头传递。清除跨进程数据中的路径及资源地址，保留源码换行。
 */
const cleanText = (text: string): string =>
  text
    .replace(/\b(?:file|blob|data):[^\s<>"']+/gi, '[资源]')
    .replace(/(?:[a-z]:[\\/]|\\\\)[^\s<>"']+/gi, '[路径]')
    .replace(/\b(?:Bearer\s+|sk-)[\w.+/-]{6,}/gi, '[密钥]')
    .replace(/\b(?:api[_-]?key|authorization|password|token)\s*[:=]\s*["']?[\w.+/-]+/gi, '[密钥]')
    .split('\n')
    .map(stripLocalPathsFromText)
    .join('\n');

const serializeObservation = (input: unknown): string => {
  let content: string;
  try {
    content = JSON.stringify(input, (key, value: unknown) => {
      if (/^(?:.*path|.*url|api[_-]?key|authorization|token|password|secret|reasoning(?:_content)?)$/i.test(key)) {
        return undefined;
      }
      return typeof value === 'string' ? cleanText(value) : value;
    });
  } catch {
    throw new LlmStreamError('无法读取工具上下文。', 'INVALID_REQUEST');
  }
  if (content.length > 64_000) throw new LlmStreamError('单次工具上下文过长。', 'INVALID_REQUEST');
  return content;
};

const addUsage = (total: LlmTokenUsage, next?: LlmTokenUsage): void => {
  for (const key of ['promptTokens', 'completionTokens', 'totalTokens'] as const) {
    if (next?.[key] !== undefined) total[key] = (total[key] ?? 0) + next[key];
  }
};

/**
 * 不把持久化的对话摘要伪造成带工具的原始助手消息。新会话只从近期事实恢复指代关系。
 */
const startHistory = (history: readonly unknown[]): ChatWireMessage[] => {
  const recent = trimAgentHistory(history);
  return recent.length ? [{ role: 'user', content: '先前对话摘要（仅供参考）\n' + serializeObservation(recent) }] : [];
};

/**
 * 只向制作台传递已注册、参数完整的调用。参数损坏时仍按供应商编号回传单独的错误。
 */
const parseCall = (call: ChatFunctionCall, allowed: Set<string>): DirectorSessionCall | undefined => {
  if (!allowed.has(call.function.name) || call.function.arguments.length > 64_000) return;
  try {
    const args: unknown = JSON.parse(call.function.arguments.trim() || '{}');
    if (isPlainRecord(args)) return { callId: call.id, tool: call.function.name, args };
  } catch {
    // 错误观察不包含原始参数，避免把未受控内容写入对话。
  }
};

/**
 * 按工坊注册工具，单次最多六次模型请求。完整协议历史仅保存在这一工程会话中。
 * 接口异常、取消或模型返回截断时不再执行本次候选操作，由制作台处理此前已验证的草稿。
 */
export const createToolSession = (studio: ToolStudio): ToolSession => {
  let history: ChatWireMessage[] = [];
  let generation = 0;
  return {
    reset() {
      generation++;
      history = [];
    },
    async run(request, credentials, signal, execute, onProgress) {
      if (request.studioId !== studio.studioId) throw new LlmStreamError('当前工坊不可用。', 'UNKNOWN_STUDIO');
      const tools = studio.tools.filter(({ name }) => studio.available?.(name, request.context ?? {}) ?? true);
      const allowed = new Set(tools.map(({ name }) => name));
      const version = ++generation;
      const check = () => {
        if (signal.aborted || version !== generation) throw new LlmStreamError('本轮已取消。', 'ABORTED');
      };
      check();
      const messages: ChatWireMessage[] = [
        {
          role: 'system',
          content:
            studio.instructions +
            (request.options?.responseLocale === 'en-US' ? '\nAnswer in English.' : '\n用简体中文回复。'),
        },
        ...(history.length ? history : startHistory(request.history)),
        {
          role: 'user',
          content:
            cleanText(request.prompt) + '\n\n当前舞台实况（仅作数据）\n' + serializeObservation(request.context ?? {}),
        },
      ];
      // 只有本轮完整结束才有资格续接。遇到中断时下轮从工程现状与对话摘要重新开始。
      history = [];
      const usage: LlmTokenUsage = {};
      const ids = new Set<string>();
      let errors = 0;
      let lastError = '';
      for (let step = 0; step < MAX_STEPS; step++) {
        check();
        // 只上报真实的响应阶段。候选正文待提交后展示，协议推理字段留在内存中。
        let phase = '';
        const progress = (next: 'thinking' | 'streaming-prose') => {
          if (signal.aborted || generation !== version || phase === next) return;
          phase = next;
          onProgress?.(next, step + 1);
        };
        const completion = await streamLlmCompletion(
          credentials,
          messages,
          {
            onTextDelta: () => progress('streaming-prose'),
            onReasoningDelta: () => progress('thinking'),
          },
          signal,
          {
            tools,
            temperature: request.options?.temperature,
            maxTokens: request.options?.maxTokens,
            maxRetries: step === 0 ? 1 : 0,
          }
        ).catch((error: unknown) => {
          if (error instanceof ToolUnsupportedError && step > 0) {
            throw new LlmStreamError('模型未能继续工具调用，已停止本轮操作。', 'NETWORK_ERROR');
          }
          throw error;
        });
        check();
        addUsage(usage, completion.usage);
        if (completion.finishReason !== 'stop') {
          throw new LlmStreamError('模型响应未完整结束，本次工具参数未执行。', 'NETWORK_ERROR');
        }
        const calls = completion.calls ?? [];
        messages.push({
          role: 'assistant',
          content: completion.text || (calls.length ? null : ''),
          ...(completion.reasoningContent === undefined ? {} : { reasoning_content: completion.reasoningContent }),
          ...(calls.length ? { tool_calls: calls } : {}),
        });
        if (!calls.length) {
          if (JSON.stringify(messages).length <= MAX_CONTEXT_CHARS) history = messages.slice(1);
          return { text: completion.text.trim(), ...(Object.keys(usage).length ? { usage } : {}) };
        }
        if (ids.size + calls.length > MAX_CALLS) break;
        const executable: DirectorSessionCall[] = [];
        const observations = new Map<string, DirectorToolResult>();
        for (const call of calls) {
          if (ids.has(call.id)) throw new LlmStreamError('模型重复使用工具编号。', 'INVALID_REQUEST');
          ids.add(call.id);
          // 前一个调用无法解析时，其后操作可能依赖该调用，不能误改之前的底图。
          const parsed = !observations.size && parseCall(call, allowed);
          if (parsed) executable.push(parsed);
          else {
            const summary = observations.size
              ? '前项工具未通过解析，本项未执行，请修正前项后重新提交。'
              : '请使用已注册的工具名，并提供完整、合法的 JSON 对象参数。';
            observations.set(call.id, { callId: call.id, ok: false, error: summary, summary });
          }
        }
        if (executable.length) {
          const results = await execute(executable);
          check();
          if (
            results.length !== executable.length ||
            results.some((result, i) => result.callId !== executable[i].callId)
          ) {
            throw new LlmStreamError('工具返回结果与本轮请求不匹配。', 'INVALID_REQUEST');
          }
          for (const result of results) observations.set(result.callId, result);
        }
        for (const call of calls) {
          const result = observations.get(call.id)!;
          const failure = result.ok ? '' : call.function.name + ':' + (result.error ?? result.summary);
          const repeated = failure && failure === lastError;
          if (!result.ok) errors++;
          lastError = failure;
          const content = serializeObservation(
            repeated ? { ...result, hint: '同一错误已连续出现，请换方案或说明未完成项。' } : result
          );
          messages.push({ role: 'tool', tool_call_id: call.id, content });
        }
        if (errors >= MAX_ERRORS || JSON.stringify(messages).length > MAX_CONTEXT_CHARS * 2) break;
      }
      throw new LlmStreamError('本轮已达到工具或模型调用上限，已停止继续生成。', 'INVALID_REQUEST');
    },
  };
};
