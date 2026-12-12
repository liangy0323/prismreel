import { DIRECTOR_ACTIONS_FENCE } from '@prismreel/shared';
import type {
  DirectorActionDiagnostic,
  DirectorArtifactBlock,
  DirectorModelOutput,
  DirectorReflectDiagnostic,
  DirectorToolDescriptor,
  LlmFinishReason,
} from '@prismreel/shared';

import type { ValidateDirectorArtifact } from '@/types';

import { isNonBlankString, isPlainRecord, isPositiveInteger } from './director-values';

/**
 * 计划与动作共用 JSON 解析，容忍前导 BOM 和尾逗号，保留字符串值原样。
 * 返回值仍须由具体协议校验，格式错误由调用方按任务处理。
 */
export const parseDirectorJson = (raw: string): unknown => {
  const source = raw.trim().replace(/"(?:[^"\\]|\\[\s\S])*"|,(?=\s*[}\]])/g, (match) => (match === ',' ? '' : match));
  return JSON.parse(source) as unknown;
};

const reservedArtifactKeys = new Set(['__proto__', 'prototype', 'constructor']);

/**
 * 将流中的可见文本、工具动作与产物组合为宿主可校验的结果。
 *
 * @param proseText 已过滤协议围栏的 Markdown。
 * @param blocks 按出现顺序收集的受控围栏。
 * @param tools 工坊工具白名单。
 * @param options 产物预检、结束原因与本次反思所允许的修复项。
 */
export const parseDirectorOutput = (
  proseText: string,
  blocks: readonly DirectorArtifactBlock[],
  tools: Readonly<Record<string, DirectorToolDescriptor>>,
  options: {
    validateArtifact?: ValidateDirectorArtifact;
    finishReason?: LlmFinishReason;
    repairDiagnostics?: readonly DirectorReflectDiagnostic[];
  } = {}
): DirectorModelOutput => {
  const result: DirectorModelOutput = { replyText: proseText, actions: [] };
  const artifacts = new Map<string, DirectorArtifactBlock>();
  const diagnostics: DirectorActionDiagnostic[] = [];
  const repairs = options.repairDiagnostics && new Map(options.repairDiagnostics.map((item) => [item.index, item]));
  let truncated = options.finishReason === 'length';

  const reject = (tool: string, detail: string, repairIndex?: number, artifactKey?: string): void => {
    diagnostics.push({
      tool,
      label: artifactKey ? '产物校验未通过' : '动作校验未通过',
      status: 'rejected',
      detail,
      ...(repairIndex === undefined ? {} : { repairIndex }),
      ...(artifactKey === undefined ? {} : { artifactKey }),
    });
  };

  for (const block of blocks) {
    truncated ||= !block.closed;
    if (block.fence !== DIRECTOR_ACTIONS_FENCE) {
      const baseKey = /(?:^|\s)key=([a-z\d_][a-z\d_.:-]*)(?=\s|$)/i.exec(block.meta)?.[1] ?? block.fence;
      if (reservedArtifactKeys.has(baseKey.toLowerCase())) {
        reject(block.fence, '产物键不可使用原型保留字。', undefined, baseKey);
        continue;
      }
      let key = baseKey;
      for (let suffix = 2; artifacts.has(key); suffix += 1) key = baseKey + '-' + suffix;
      const mayRepair =
        !options.repairDiagnostics ||
        options.repairDiagnostics.some(({ artifactKey, tool }) => {
          const fence = tool && Object.hasOwn(tools, tool) ? tools[tool].artifactFence?.toLowerCase() : undefined;
          if (artifactKey !== undefined) return artifactKey === key && (fence === undefined || fence === block.fence);
          return fence === block.fence;
        });
      if (!mayRepair) {
        reject(block.fence, '本次反思未授权修复该产物。', undefined, key);
        continue;
      }
      artifacts.set(key, block);
      const reason = block.closed ? options.validateArtifact?.(block, key) : '产物围栏未闭合。';
      if (reason) reject(block.fence, reason, undefined, key);
      continue;
    }

    if (!block.closed) {
      reject(block.fence, '动作围栏未闭合。');
      continue;
    }

    let envelope: unknown;
    try {
      envelope = parseDirectorJson(block.content);
    } catch {
      reject(block.fence, '动作围栏中的 JSON 无法解析。');
      continue;
    }

    if (!isPlainRecord(envelope) || !Array.isArray(envelope.actions)) {
      reject(block.fence, '动作围栏必须包含 actions 数组。');
      continue;
    }
    const summary = envelope.versionSummary ?? envelope.summary;
    if (!result.versionSummary && isNonBlankString(summary)) result.versionSummary = summary.trim();

    for (const raw of envelope.actions as unknown[]) {
      if (!isPlainRecord(raw) || !isNonBlankString(raw.tool)) {
        reject(block.fence, '动作缺少有效的工具名。');
        continue;
      }
      const { tool, args, repairIndex } = raw;
      const index = isPositiveInteger(repairIndex) ? repairIndex : undefined;
      if (!Object.hasOwn(tools, tool)) {
        reject(tool, '工具未在当前工坊注册。', index);
      } else if (!isPlainRecord(args)) {
        reject(tool, '动作参数 args 必须是普通对象。', index);
      } else if (repairIndex !== undefined && index === undefined) {
        reject(tool, 'repairIndex 必须为正整数。');
      } else if (repairs) {
        const repair = index === undefined ? undefined : repairs.get(index);
        if (repair?.tool !== tool || tools[tool].allowReflection === false) {
          reject(tool, '本次反思未授权修复该动作。', index);
          continue;
        }
        result.actions.push({ tool, args, repairIndex: index });
      } else {
        result.actions.push({ tool, args, ...(index === undefined ? {} : { repairIndex: index }) });
      }
    }
  }

  if (artifacts.size) result.artifacts = Object.fromEntries(artifacts);
  if (diagnostics.length) result.rejectedActions = diagnostics;
  if (truncated) result.truncated = true;
  return result;
};
