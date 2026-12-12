import { DIRECTOR_DEFAULT_MAX_REFLECT_ATTEMPTS } from '@prismreel/shared';
import type {
  DirectorModelOutput,
  DirectorReflectDiagnostic,
  StudioTurnRequest,
  StudioTurnResult,
} from '@prismreel/shared';

import { requestTurn } from './agent-client';
import type { AgentStreamEvent } from './agent-client';

interface Review<State> {
  draft: State;
  diagnostics: DirectorReflectDiagnostic[];
}

/**
 * 校验结果未通过时仅将诊断与当前草稿交给模型修复。取消后不返回可提交的状态。
 */
export const runAgentTurn = async <State>(input: {
  request: StudioTurnRequest;
  state: State;
  signal: AbortSignal;
  onEvent: (event: AgentStreamEvent) => void;
  review: (output: DirectorModelOutput, state: State) => Promise<Review<State>>;
  buildRepairContext: (state: State) => Record<string, unknown>;
  transport?: typeof requestTurn;
}): Promise<{ first: StudioTurnResult; final: StudioTurnResult; review: Review<State> }> => {
  const { request, signal, onEvent, review, buildRepairContext, transport = requestTurn } = input;
  const first = await transport(request, signal, onEvent);
  signal.throwIfAborted();
  let final = first;
  let checked = await review(first.output, input.state);
  for (
    let attempt = 1;
    checked.diagnostics.length > 0 && attempt <= DIRECTOR_DEFAULT_MAX_REFLECT_ATTEMPTS;
    attempt += 1
  ) {
    signal.throwIfAborted();
    const repairable = checked.diagnostics.filter(({ tool, artifactKey }) => Boolean(tool || artifactKey));
    if (!repairable.length) break;
    try {
      final = await transport(
        {
          type: 'studio-reflect',
          requestId: crypto.randomUUID(),
          studioId: request.studioId,
          modelId: request.modelId,
          originalPrompt: request.prompt,
          context: buildRepairContext(checked.draft),
          attempt,
          diagnostics: repairable,
        },
        signal,
        onEvent
      );
    } catch {
      signal.throwIfAborted();
      // 即使反思请求中断，也将已验证草稿和未解诊断交还工坊，由工坊决定受影响的范围。
      onEvent({ type: 'status', requestId: request.requestId, message: '修复请求中断，正在核对已完成的内容。' });
      break;
    }
    signal.throwIfAborted();
    if (!final.output.actions.length && !Object.keys(final.output.artifacts ?? {}).length) continue;
    const updated = await review(final.output, checked.draft);
    // 一次反思可以只修复部分动作；只有确实收到对应替换的旧诊断才能移出。
    const remaining = checked.diagnostics.filter((problem) => {
      if (problem.artifactKey && Object.hasOwn(final.output.artifacts ?? {}, problem.artifactKey)) return false;
      return !final.output.actions.some(
        (action) => action.repairIndex === problem.index && action.tool === problem.tool
      );
    });
    checked = {
      draft: updated.draft,
      diagnostics: [...remaining, ...updated.diagnostics].map((problem, index) => ({ ...problem, index: index + 1 })),
    };
  }
  signal.throwIfAborted();
  return { first, final, review: checked };
};
