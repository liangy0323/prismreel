import type { ModelProfile } from '@prismreel/shared';
import type { Ref } from 'vue';

import type { ComposerSubmitPayload } from '@/types';

interface PendingComposerResumeEntry {
  scopeKey: string;
  payload: ComposerSubmitPayload;
  awaitingSettingsClose: boolean;
}

interface UseComposerModelResumeDeps {
  resumeScopeKey: () => string;
  isSettingsOpen: Ref<boolean>;
  isDisabled: () => boolean;
  isGenerating: () => boolean;
  resolveReadyModel: () => Promise<ModelProfile | null>;
  onResumeSubmit: (payload: ComposerSubmitPayload) => void;
}

/**
 * 未配置模型拦截后，在用户前往设置完成配置并关闭弹窗后自动续发一次完整指令
 */
export const useComposerModelResume = (deps: UseComposerModelResumeDeps) => {
  let pendingEntry: PendingComposerResumeEntry | null = null;
  let resumeSeq = 0;
  let isDisposed = false;

  const stageBlockedSubmit = (payload: ComposerSubmitPayload): void => {
    pendingEntry = {
      scopeKey: deps.resumeScopeKey(),
      payload: {
        prompt: payload.prompt,
        modelId: payload.modelId,
        attachments: [...payload.attachments],
      },
      awaitingSettingsClose: false,
    };
  };

  const armResumeAfterSettings = (): void => {
    if (!pendingEntry) return;
    pendingEntry = {
      ...pendingEntry,
      awaitingSettingsClose: true,
    };
  };

  const cancelIfNotArmed = (): void => {
    if (pendingEntry && !pendingEntry.awaitingSettingsClose) {
      pendingEntry = null;
    }
  };

  const clearPendingResume = (): void => {
    resumeSeq += 1;
    pendingEntry = null;
  };

  watch(deps.isSettingsOpen, async (open, wasOpen) => {
    if (open || !wasOpen || !pendingEntry || !pendingEntry.awaitingSettingsClose) {
      return;
    }

    const stashed = pendingEntry;
    pendingEntry = null;

    if (isDisposed || stashed.scopeKey !== deps.resumeScopeKey() || deps.isDisabled() || deps.isGenerating()) {
      return;
    }

    const seq = ++resumeSeq;
    const readyModel = await deps.resolveReadyModel().catch(() => null);
    if (
      isDisposed ||
      seq !== resumeSeq ||
      !readyModel ||
      stashed.scopeKey !== deps.resumeScopeKey() ||
      deps.isDisabled() ||
      deps.isGenerating()
    ) {
      return;
    }

    deps.onResumeSubmit({
      ...stashed.payload,
      modelId: readyModel.id,
    });
  });

  watch(
    () => deps.resumeScopeKey(),
    (nextScope, prevScope) => {
      if (nextScope !== prevScope) {
        clearPendingResume();
      }
    }
  );

  onScopeDispose(() => {
    isDisposed = true;
    clearPendingResume();
  });

  return {
    stageBlockedSubmit,
    armResumeAfterSettings,
    cancelIfNotArmed,
    clearPendingResume,
  };
};
