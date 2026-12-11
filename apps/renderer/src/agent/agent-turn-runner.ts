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
    signal.throwIfAborted();
    if (!final.output.actions.length && !Object.keys(final.output.artifacts ?? {}).length) continue;
    checked = await review(final.output, checked.draft);
  }
  signal.throwIfAborted();
  return { first, final, review: checked };
};
