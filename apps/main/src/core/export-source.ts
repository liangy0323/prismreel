import type { ExportSourceResolver } from '@/types';

/**
 * 受控素材仅由所属工坊解析，编码服务不接受渲染进程指定的磁盘路径。
 */
export let resolveSourceAsset: ExportSourceResolver | undefined;
/**
 * 注册工坊音轨解析器，供导出时按工程素材标识读取音频。
 */
export const registerExportSource = (resolve: ExportSourceResolver): void => {
  resolveSourceAsset = resolve;
};
