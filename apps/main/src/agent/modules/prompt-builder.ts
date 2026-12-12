import {
  DIRECTOR_ACTIONS_FENCE,
  DIRECTOR_DEFAULT_MAX_HISTORY_CHARS,
  DIRECTOR_DEFAULT_MAX_HISTORY_TURNS,
} from '@prismreel/shared';
import type {
  AgentChatHistoryTurn,
  DirectorTurnOptions,
  StudioReflectRequest,
  StudioTurnRequest,
} from '@prismreel/shared';

import type { LlmChatMessage, StudioDirectorDefinition } from '@/types';

import { isPlainRecord } from './director-values';

/**
 * 规整角色并按消息数、字符数裁剪历史。优先保留最近的完整问答，过长时保留问答两侧的有效文本。
 */
export const trimAgentHistory = (
  history: readonly unknown[],
  maxTurns = DIRECTOR_DEFAULT_MAX_HISTORY_TURNS,
  maxChars = DIRECTOR_DEFAULT_MAX_HISTORY_CHARS
): AgentChatHistoryTurn[] => {
  if (!Number.isSafeInteger(maxTurns) || maxTurns < 2 || !Number.isSafeInteger(maxChars) || maxChars < 2) return [];

  const turns: AgentChatHistoryTurn[] = [];
  for (const item of history) {
    if (
      !isPlainRecord(item) ||
      (item.role !== 'user' && item.role !== 'assistant') ||
      typeof item.content !== 'string'
    ) {
      continue;
    }
    const content = item.content.trim();
    if (!content || (!turns.length && item.role === 'assistant')) continue;
    const previous = turns.at(-1);
    if (previous?.role === item.role) previous.content += '\n' + content;
    else turns.push({ role: item.role, content });
  }

  if (turns.at(-1)?.role === 'user') turns.pop();
  const selected: AgentChatHistoryTurn[] = [];
  let budget = maxChars;
  for (let end = turns.length; end > 1 && selected.length + 2 <= maxTurns; end -= 2) {
    const [question, answer] = turns.slice(end - 2, end);
    const length = question.content.length + answer.content.length;
    if (length <= budget) {
      selected.unshift(question, answer);
      budget -= length;
    } else {
      if (!selected.length) {
        // 仅在双方都有有效后缀时保留截短的问答，避免留下孤立消息或半个代理对。
        const suffix = (content: string, chars: number) =>
          content
            .slice(-chars)
            .replace(/^[\uDC00-\uDFFF]/u, '')
            .trim();
        const user = suffix(question.content, Math.floor(budget / 2));
        const assistant = suffix(answer.content, budget - user.length);
        if (user && assistant) selected.push({ ...question, content: user }, { ...answer, content: assistant });
      }
      break;
    }
  }
  return selected;
};

/**
 * 从工坊声明按顺序生成统一纪律、角色约束、工具和围栏说明。
 */
export const buildDirectorSystemPrompt = (
  definition: StudioDirectorDefinition,
  mode: 'turn' | 'reflect',
  options?: DirectorTurnOptions
): string => {
  const delimiter = '\x60'.repeat(3);
  const sections = [
    '你是 PrismReel 的创作导演。使用计划措辞描述尚未执行的动作，只有宿主确认后才能宣称完成。',
    '只使用已声明的工具和能力，严禁虚构按钮或功能。纯问答只输出 Markdown 正文，避免输出空控制块。',
    options?.responseLocale === 'en-US' ? '面向用户的正文使用英语（en-US）。' : '面向用户的正文使用简体中文。',
    '当前工坊：' + definition.displayName,
    ...(definition.role ? [definition.role] : []),
    ...(definition.instructions ?? []),
  ];
  const tools = Object.entries(definition.tools ?? {}).filter(
    ([, tool]) => mode !== 'reflect' || tool.allowReflection !== false
  );
  if (tools.length) {
    sections.push('工具目录：');
    for (const [name, tool] of tools) {
      sections.push('- ' + name + '：' + tool.description);
      for (const [param, spec] of Object.entries(tool.params ?? {})) {
        sections.push(
          '  - ' +
            param +
            (spec.type ? ' [' + spec.type + ']' : '') +
            (spec.required ? '（必填）：' : '（可选）：') +
            spec.description
        );
      }
      if (tool.artifactFence) sections.push('  - 配套产物围栏：' + tool.artifactFence);
    }
    sections.push(
      '提出动作时单独使用以下闭合围栏。JSON 根对象包含 actions 数组，每个动作都含 tool 和对象 args。versionSummary 为可选版本说明。',
      delimiter + DIRECTOR_ACTIONS_FENCE,
      JSON.stringify({
        actions: [
          {
            tool: tools[0][0],
            args: tools[0][1].artifactFence ? { artifactKey: '<键>' } : {},
            ...(mode === 'reflect' ? { repairIndex: 1 } : {}),
          },
        ],
      }),
      delimiter
    );
  }
  if (definition.artifactFences?.length) {
    sections.push('产物围栏单独成行并完整闭合。需要绑定到诊断或区分同类产物时，请在信息串加 key=<键>。');
    for (const { name, description } of definition.artifactFences) {
      sections.push('- ' + delimiter + name + (description ? '：' + description : ''));
    }
  }
  if (mode === 'reflect') {
    sections.push(
      '只修复宿主列出的拒绝项，保留已通过的内容。修复动作必须填写对应的 repairIndex，修复产物需提交完整闭合围栏并沿用诊断中的键。'
    );
  }
  return sections.join('\n');
};

/**
 * 将结构化克隆支持的 BigInt 和循环引用转换为提示词可读的 JSON，保留共享但无环的对象。
 */
const serializeContext = (context: Record<string, unknown>): string => {
  const ancestors: object[] = [];
  try {
    return JSON.stringify(context, function (this: unknown, _key: string, value: unknown) {
      if (typeof value === 'bigint') return value.toString();
      if (value === null || typeof value !== 'object') return value;
      while (ancestors.length && ancestors.at(-1) !== this) ancestors.pop();
      if (ancestors.includes(value)) return '[循环引用]';
      ancestors.push(value);
      return value;
    });
  } catch {
    return '[宿主上下文无法序列化]';
  }
};

/**
 * 工坊上下文作为用户侧数据提供给模型，避免混入系统指令。
 */
const formatContext = (definition: StudioDirectorDefinition, context?: Record<string, unknown>): string => {
  if (!context) return '';
  const snapshot = definition.buildContext ? definition.buildContext(context) : serializeContext(context);
  return snapshot?.trim() ? '\n\n宿主上下文：\n' + snapshot : '';
};

/**
 * 生成普通导演回合的系统提示、裁剪后的历史和本轮输入。
 */
export const buildDirectorTurnMessages = (
  definition: StudioDirectorDefinition,
  input: StudioTurnRequest
): LlmChatMessage[] => [
  { role: 'system', content: buildDirectorSystemPrompt(definition, 'turn', input.options) },
  ...trimAgentHistory(input.history),
  { role: 'user', content: input.prompt.trim() + formatContext(definition, input.context) },
];

/**
 * 生成单次定点修复的消息。沿用宿主原始编号，便于对照被拒绝的动作和产物。
 */
export const buildDirectorReflectMessages = (
  definition: StudioDirectorDefinition,
  input: StudioReflectRequest
): LlmChatMessage[] => {
  const artifactsOnly = input.diagnostics.every((item) => item.artifactKey && !item.tool);
  const lines = ['用户原始请求：', input.originalPrompt.trim(), '', '宿主拒绝清单：'];
  for (const item of input.diagnostics) {
    const target = [item.kind, item.tool, item.artifactKey && 'key=' + item.artifactKey].filter(Boolean).join(' · ');
    lines.push(item.index + '. [' + target + '] ' + item.message);
    if (item.repairSource !== undefined) lines.push('原始产物：\n' + item.repairSource);
  }
  const prompt = buildDirectorSystemPrompt(
    artifactsOnly ? { ...definition, tools: {} } : definition,
    'reflect',
    input.options
  );
  return [
    {
      role: 'system',
      content: artifactsOnly ? prompt + '\n本次仅授权补交产物。只返回对应键的完整产物围栏，禁止输出动作。' : prompt,
    },
    { role: 'user', content: lines.join('\n') + formatContext(definition, input.context) },
  ];
};
