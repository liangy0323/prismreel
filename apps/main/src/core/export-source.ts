type SourceResolver = (ref: { projectId: string; audioId: string }) => Promise<string>;
/** 受控素材仅由所属工坊解析，编码服务不接受渲染进程指定的磁盘路径。 */
export let resolveSourceAsset: SourceResolver | undefined;
export const registerExportSource = (resolve: SourceResolver): void => {
  resolveSourceAsset = resolve;
};
