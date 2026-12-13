import {
  DIRECTOR_DEFAULT_MAX_HISTORY_CHARS,
  DIRECTOR_DEFAULT_MAX_HISTORY_TURNS,
  DIRECTOR_MAX_WEB_SEARCH_CALLS,
  stripLocalPathsFromText,
} from '@prismreel/shared';
import type {
  AgentChatHistoryTurn,
  DirectorSessionCall,
  DirectorToolResult,
  LlmTokenUsage,
  WebSearchScope,
} from '@prismreel/shared';

import type { ChatFunction, ChatFunctionCall, ChatWireMessage, StreamChatLlm, ToolSession, ToolStudio } from '@/types';

import { isPlainRecord } from './director-values';
import { LlmStreamError, streamLlmCompletion, ToolUnsupportedError } from './llm-stream';

export { ToolUnsupportedError };

const MAX_STEPS = 8;
const MAX_CALLS = 20;
const MAX_ERRORS = 6;
const MAX_CONTEXT_CHARS = 180_000;
const WEB_SEARCH_TOOL_NAME = 'web_search';
const WEB_SEARCH_LABEL = '联网检索参考资料';

/**
 * 导演底座内置只读联网检索工具（仅在用户开启联网开关时动态注入，所有工坊自动共享）。
 */
const WEB_SEARCH_TOOL: ChatFunction = {
  name: WEB_SEARCH_TOOL_NAME,
  description:
    '只读联网检索公开资料（歌曲曲风、专辑概念、MV 视觉美学、艺人风格、艺术流派或参考意象）。仅发送简短查询关键词，绝不包含本地路径。单轮最多调用 3 次。',
  parameters: {
    type: 'object',
    properties: {
      query: {
        type: 'string',
        minLength: 1,
        maxLength: 200,
        description:
          '简短精准的检索关键词（推荐 2～4 个核心词，避免堆砌修饰词）：查歌曲直接用「歌手 歌名」（如「aespa LEMONADE」），查风格意象用核心概念词（如「烟雨江南 配色」或「液态金属 视觉」）。',
      },
      scope: {
        type: 'string',
        enum: ['general', 'music'],
        description:
          '查询歌曲、歌手、曲风或专辑背景时填 music（会同步聚合音乐数据库曲风元数据）；通用视觉与文化资料填 general。',
      },
    },
    required: ['query'],
    additionalProperties: false,
  },
};

/**
 * 授权信息仅通过供应商请求头传递。清除跨进程数据中的路径、资源地址与凭据字样，保留源码换行。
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
    throw new LlmStreamError('无法序列化工具上下文。', 'INVALID_REQUEST');
  }
  if (content.length > 96_000) throw new LlmStreamError('单次工具上下文过长。', 'INVALID_REQUEST');
  return content;
};

const addUsage = (total: LlmTokenUsage, next?: LlmTokenUsage): void => {
  for (const key of ['promptTokens', 'completionTokens', 'totalTokens'] as const) {
    if (next?.[key] !== undefined) total[key] = (total[key] ?? 0) + next[key];
  }
};

/**
 * 截断持久化对话历史，控制回合数与字符预算，同时保留完整的用户与助手消息内容（含附件顺序标签）。
 */
export const trimAgentHistory = (history: readonly unknown[]): AgentChatHistoryTurn[] => {
  const valid: AgentChatHistoryTurn[] = [];
  for (const item of history) {
    if (
      isPlainRecord(item) &&
      (item.role === 'user' || item.role === 'assistant') &&
      typeof item.content === 'string' &&
      item.content.trim()
    ) {
      valid.push({ role: item.role, content: cleanText(item.content.trim()) });
    }
  }
  const picked: AgentChatHistoryTurn[] = [];
  let chars = 0;
  for (let i = valid.length - 1; i >= 0 && picked.length < DIRECTOR_DEFAULT_MAX_HISTORY_TURNS; i -= 1) {
    const turn = valid[i]!;
    if (chars + turn.content.length > DIRECTOR_DEFAULT_MAX_HISTORY_CHARS && picked.length > 0) break;
    picked.push(turn);
    chars += turn.content.length;
  }
  return picked.reverse();
};

/**
 * 新建或重开工程会话时，将持久化的近期对话按真实角色还原为上下文，保留跨轮素材指代能力。
 */
const restoreHistory = (history: readonly unknown[]): ChatWireMessage[] =>
  trimAgentHistory(history).map(({ role, content }) => ({ role, content }));

/**
 * 仅向制作台传递已注册且参数为合法 JSON 对象的调用。
 */
const parseCall = (call: ChatFunctionCall, allowed: Set<string>): DirectorSessionCall | undefined => {
  if (!allowed.has(call.function.name) || call.function.arguments.length > 96_000) return;
  try {
    const args: unknown = JSON.parse(call.function.arguments.trim() || '{}');
    if (isPlainRecord(args)) return { callId: call.id, tool: call.function.name, args };
  } catch {
    // 参数解析失败时由外层返回客观格式错误，不透传未受控文本。
  }
};

/**
 * 规范化调用签名，用于精确识别“同工具+同参数”连续报错的死循环，不误伤不同参数尝试。
 */
const callSignature = (call: ChatFunctionCall): string => {
  try {
    const parsed: unknown = JSON.parse(call.function.arguments.trim() || '{}');
    if (isPlainRecord(parsed)) {
      const sorted = Object.fromEntries(Object.entries(parsed).sort(([a], [b]) => a.localeCompare(b)));
      return call.function.name + ':' + JSON.stringify(sorted);
    }
  } catch {
    // 忽略
  }
  return call.function.name + ':' + call.function.arguments.trim();
};

/**
 * 单轨原生 Tool Session Loop：按工坊注册工具循环调用模型，全协议统一闭环。
 * 接口异常、取消、截断或触顶时绝不返回成功完成态，由制作台保留原舞台。
 */
export const createToolSession = (studio: ToolStudio, streamLlm: StreamChatLlm = streamLlmCompletion): ToolSession => {
  let history: ChatWireMessage[] = [];
  let generation = 0;
  return {
    reset() {
      generation++;
      history = [];
    },
    async run(request, credentials, signal, execute, callbacks) {
      if (request.studioId !== studio.studioId) throw new LlmStreamError('当前工坊不可用。', 'UNKNOWN_STUDIO');
      const studioTools = studio.tools.filter(({ name }) => studio.available?.(name, request.context ?? {}) ?? true);
      const tools = callbacks?.webSearch ? [...studioTools, WEB_SEARCH_TOOL] : studioTools;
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
        ...(history.length ? history : restoreHistory(request.history)),
        {
          role: 'user',
          content:
            cleanText(request.prompt) + '\n\n当前舞台实况（仅作数据）\n' + serializeObservation(request.context ?? {}),
        },
      ];
      // 只有本轮完整结束才有资格续接。遇到中断或触顶时下轮从工程现状与历史重新开始。
      history = [];
      const usage: LlmTokenUsage = {};
      const ids = new Set<string>();
      let errors = 0;
      let webSearchCount = 0;
      let lastFailureSig = '';

      for (let step = 0; step < MAX_STEPS; step++) {
        check();
        let phase = '';
        const reportPhase = (next: 'thinking' | 'streaming-prose') => {
          if (signal.aborted || generation !== version || phase === next) return;
          phase = next;
          callbacks?.onProgress?.(next, step + 1);
        };

        const completion = await streamLlm(
          credentials,
          messages,
          {
            onTextDelta: () => reportPhase('streaming-prose'),
            onReasoningDelta: (chunk) => {
              reportPhase('thinking');
              if (!signal.aborted && generation === version) callbacks?.onReasoningDelta?.(chunk);
            },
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
          throw new LlmStreamError('模型响应未完整结束，本次修改未写入舞台。', 'NETWORK_ERROR');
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
          const finalText = completion.text.trim();
          if (finalText) callbacks?.onTextDelta?.(finalText);
          return { text: finalText, ...(Object.keys(usage).length ? { usage } : {}) };
        }

        if (ids.size + calls.length > MAX_CALLS) break;

        // 单批并行调用逐项独立解析：某一项参数出错不连坐跳过其余合法调用。
        const executable: DirectorSessionCall[] = [];
        const observations = new Map<string, DirectorToolResult>();
        for (const call of calls) {
          if (ids.has(call.id)) throw new LlmStreamError('模型重复使用工具调用编号。', 'INVALID_REQUEST');
          ids.add(call.id);
          const parsed = parseCall(call, allowed);
          if (parsed) {
            executable.push(parsed);
          } else {
            const summary = allowed.has(call.function.name)
              ? '工具参数必须是完整合法的 JSON 对象，请检查语法后重试。'
              : '未注册的工具名「' + call.function.name + '」，请从已声明的工具中选择。';
            observations.set(call.id, { callId: call.id, ok: false, error: summary, summary });
          }
        }

        if (executable.length) {
          const builtInCalls: DirectorSessionCall[] = [];
          const studioCalls: DirectorSessionCall[] = [];
          for (const item of executable) {
            if (item.tool === WEB_SEARCH_TOOL_NAME && callbacks?.webSearch) {
              builtInCalls.push(item);
            } else {
              studioCalls.push(item);
            }
          }

          // 先执行底座内置只读工具（如联网检索），实时同步任务轨迹，不阻塞工坊执行器。
          for (const item of builtInCalls) {
            check();
            const unknownKeys = Object.keys(item.args).filter((key) => key !== 'query' && key !== 'scope');
            const rawQuery = typeof item.args.query === 'string' ? item.args.query.trim() : '';
            const rawScope = item.args.scope;
            const validScope: WebSearchScope | null =
              rawScope === undefined ? 'general' : rawScope === 'general' || rawScope === 'music' ? rawScope : null;

            if (unknownKeys.length || !rawQuery || rawQuery.length > 200 || !validScope) {
              const error = unknownKeys.length
                ? '包含未声明的参数：' + unknownKeys.join('、') + '。仅支持 query 与 scope。'
                : !rawQuery || rawQuery.length > 200
                  ? 'query 必须为 1 至 200 字符的非空检索词。'
                  : 'scope 仅支持 general 或 music。';
              callbacks?.onToolTrace?.({
                callId: item.callId,
                tool: WEB_SEARCH_TOOL_NAME,
                label: WEB_SEARCH_LABEL,
                status: 'rejected',
                detail: error,
              });
              observations.set(item.callId, { callId: item.callId, ok: false, error, summary: error });
              continue;
            }

            if (webSearchCount >= DIRECTOR_MAX_WEB_SEARCH_CALLS) {
              const error = `本轮联网检索已达上限（${DIRECTOR_MAX_WEB_SEARCH_CALLS} 次），请基于已有资料直接创作或回复。`;
              callbacks?.onToolTrace?.({
                callId: item.callId,
                tool: WEB_SEARCH_TOOL_NAME,
                label: WEB_SEARCH_LABEL,
                status: 'rejected',
                detail: error,
              });
              observations.set(item.callId, { callId: item.callId, ok: false, error, summary: error });
              continue;
            }

            webSearchCount += 1;
            const queryPreview = rawQuery.length > 36 ? rawQuery.slice(0, 36) + '…' : rawQuery;
            callbacks?.onStatus?.('executing', `正在联网检索「${queryPreview}」…`);
            callbacks?.onToolTrace?.({
              callId: item.callId,
              tool: WEB_SEARCH_TOOL_NAME,
              label: WEB_SEARCH_LABEL,
              status: 'running',
              detail: `正在查询「${queryPreview}」`,
            });

            const reply = await callbacks!.webSearch!(rawQuery, validScope, signal);
            check();
            callbacks?.onToolTrace?.({
              callId: item.callId,
              tool: WEB_SEARCH_TOOL_NAME,
              label: WEB_SEARCH_LABEL,
              status: reply.ok ? 'skipped' : 'failed',
              detail: reply.summary,
            });
            observations.set(item.callId, {
              callId: item.callId,
              ok: reply.ok,
              summary: reply.summary,
              ...(reply.data ? { data: reply.data } : {}),
              ...(reply.error ? { error: reply.error } : {}),
            });
          }

          if (studioCalls.length) {
            const results = await execute(studioCalls);
            check();
            if (
              results.length !== studioCalls.length ||
              results.some((result, i) => result.callId !== studioCalls[i]!.callId)
            ) {
              throw new LlmStreamError('工具返回结果与本轮请求不匹配。', 'INVALID_REQUEST');
            }
            for (const result of results) observations.set(result.callId, result);
          }
        }

        for (const call of calls) {
          const result = observations.get(call.id)!;
          const failureSig = result.ok ? '' : callSignature(call);
          const repeated = Boolean(failureSig && failureSig === lastFailureSig);
          if (!result.ok) errors++;
          lastFailureSig = failureSig;
          const content = serializeObservation(
            repeated ? { ...result, hint: '完全相同的调用已连续失败，请修改参数、换方案或向用户说明限制。' } : result
          );
          messages.push({
            role: 'tool',
            tool_call_id: call.id,
            name: call.function.name,
            ...(result.ok ? {} : { isError: true }),
            content,
          });
        }

        if (errors >= MAX_ERRORS || JSON.stringify(messages).length > MAX_CONTEXT_CHARS * 2) break;
      }

      throw new LlmStreamError('本轮已达到执行上限，已保留原舞台，请补充更明确的要求或重试。', 'BUDGET_EXCEEDED');
    },
  };
};
