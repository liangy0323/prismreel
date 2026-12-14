import type { DirectorActionTraceRow } from '@/types';

const RECOVERABLE_TOOLS = new Set(['set_custom_3d_scene', 'set_custom_2d_shader', 'set_overlay_fx', 'set_storyboard']);
const READ_ONLY_TOOLS = new Set(['inspect_stage', 'web_search']);

/**
 * 同一轮中仅当后续同类工具调用已应用时，将前一次失败标为已重试，保留原始诊断供展开。
 */
export const describeTraceRows = (
  items: readonly DirectorActionTraceRow[]
): Array<{
  item: DirectorActionTraceRow;
  status: DirectorActionTraceRow['status'] | 'recovered' | 'read';
  summary: string;
}> => {
  return items.map((item, index) => {
    const rejected = item.status === 'rejected' || item.status === 'failed';
    const recovered =
      rejected &&
      RECOVERABLE_TOOLS.has(item.tool) &&
      items.slice(index + 1).some((next) => next.tool === item.tool && next.status === 'applied');
    const status = recovered
      ? 'recovered'
      : READ_ONLY_TOOLS.has(item.tool) && item.status === 'skipped'
        ? 'read'
        : item.status;
    const summary = recovered
      ? '重试通过，查看首次诊断'
      : rejected && item.detail?.includes('scene-3d.')
        ? '场景参数未通过检查，查看详情'
        : '';
    return { item, status, summary };
  });
};
