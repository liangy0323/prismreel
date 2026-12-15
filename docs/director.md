# AI 导演如何修改舞台（Agent v2 单轨架构）

PrismReel AI 导演采用**全协议统一的单轨原生 Tool Calling 闭环**：信任大模型原生的自然语言理解能力，向其提供清晰的 4 层舞台模型、脱敏实时 `StageSnapshot`、跨轮有序素材标签，以及与制作台图层和 4 大精调面板 1:1 正交对齐的原子工具集。

不再维护文本围栏解析器、前置意图路由器（`edit-planner`）或跨进程二次反思协议；一切校验诊断与自愈均在同一 Tool Session Loop 内自然完成。

## 工坊与进程拓扑

`StudioDirectorRegistry` 以 `studioId` 为键注册工坊的 `ToolStudio` 定义（含极简场景说明书与 JSON Schema 工具表）。新增工坊（卡点宣发 / 数据动态 / 录屏成片）只需注册自身的工具目录与渲染端执行器，完全复用底层 `UtilityProcess` 隔离与 4 协议流式传输底座。[注册表](../apps/main/src/agent/modules/studio-registry.ts) · [工坊工具契约](../apps/main/src/types/modules/tool-session.ts)

主进程按需启动 Electron `UtilityProcess`，把一对 `MessagePort` 分别交给渲染端与导演工作进程。工作进程以纯 Node 执行多步工具会话与远端请求，按模型 ID 向主进程 `safeStorage` 临时索取解密凭据；渲染端与模型上下文永远不接触明文密钥、本地磁盘绝对路径或运行时 `blob:`/`data:` 地址。[进程桥接](../apps/main/src/agent/modules/bridge.ts) · [工作入口](../apps/main/src/agent/worker.ts)

## 四协议全量原生 Tool Calling

| 入口                    | 实际使用的协议与 Tool Calling 机制                                                                |
| ----------------------- | ------------------------------------------------------------------------------------------------- |
| OpenAI 及默认兼容供应商 | Chat Completions（`/chat/completions`）：SSE 流式增量 `tool_calls` 与 `role: "tool"` 回传。       |
| OpenAI Responses        | 端点以 `/responses` 结尾：`instructions` + `input` + `function_call` / `function_call_output`。   |
| Anthropic               | Messages（`/v1/messages`）：`tools` + 流式 `tool_use` / `input_json_delta` + 合并 `tool_result`。 |
| Ollama                  | 根地址或 `/api` 走 `/api/chat` 原生 NDJSON `tools` / `tool_calls`；`/v1` 地址走 OpenAI 兼容协议。 |

当远端端点明确返回不支持工具调用（HTTP 400/422 且错误指向 `tools` 不支持）时，协议层返回 `TOOLS_UNSUPPORTED` 并清晰提示用户切换支持函数调用的模型，不再维护第二套兼容大脑。[协议适配器](../apps/main/src/agent/modules/llm-provider.ts) · [流式网关](../apps/main/src/agent/modules/llm-stream.ts)

## 场景理解与跨轮指代

1. **极简场景理解提示词**（[音乐工坊工具目录](../apps/main/src/agent/studios/music-visual/tool-studio.ts)）：说明舞台的 4 层结构（主舞台层 / 时间轴分镜层 / 前景 7 图层 / 声场·封面·歌词·画面 4 个精调面板）、素材事实原则与节拍默契。用户只咨询、对比方案或要求别改画面时，模型直接文字回复，不调用修改工具。
2. **脱敏实时 `StageSnapshot`**（[上下文快照](../apps/renderer/src/views/music-visual/domain/music-tool-context.ts)）：每轮随请求附带曲目时长/裁剪区间/BPM/音频段落、当前 4 层舞台状态（含分镜每段真实绑定的素材与循环状态）、本轮有序图片 `turnImages` 与工程图库 `projectImages`（标出各素材在底图与分镜的使用情况）。
3. **跨轮自然指代**：历史用户发言若附带过图片，序列化为历史上下文时自动前置 `[本轮附带图片按选择顺序: 1=assetId(fileName, role=...)]`，跨轮无附件追问（「刚才那三张」「去掉第二张」「把顺序反过来」）与重开工程均可自然理解。

## 正交原子工具与时间轴循环

音乐工坊向模型声明 16 个扁平正交的原子工具，彻底移除 `framingRequest` 原话背诵、`replaceCurrentImage` 互卡锁与强制前置 `inspect_stage` 拦截：

- **观察与取色**：`inspect_stage`（按需读取完整 GLSL/3D 源码（3D 程序源码支持 `lineStart/lineEnd` 区间读取）、开放声场配置、分镜详情或同步歌词，或按 `assetId` 提取本地配色）。
- **主舞台层**：`set_builtin_stage`（切换内置旗舰/经典舞台）、`set_backdrop_image`（合并绑定与构图、支持相对 `scaleBy` 与绝对 `zoom`）、`set_overlay_fx`（在图片底图或图片分镜上叠加稀疏音乐光效）、`set_custom_2d_shader`（自定义 2D GLSL ES 3.00）、`set_custom_3d_scene`（开放程序化 3D 沙箱脚本 `code` 与版本化局部修改 `baseRevision + patch`，支持任意 `BufferGeometry`、自定义顶点/片元 GLSL、物理材质、实例化网格与受控纹理槽，同时兼容旧版声明式 JSON `scene`）、`patch_3d_camera`（在 `custom-3d` 舞台且相机控制权为 `host` 时开放）。
- **时间轴层（`set_storyboard`）**：支持最多 32 段分镜，每段可独立指定受控图片与构图（`visual.type="image"`）、内置舞台（`visual.type="builtin"`）或延续主舞台（`visual.type="inherit"`），并支持顶层 `loop: true` 按周期无缝循环至曲目/裁剪终点（含首帧直出与跨周期末段→首段平滑转场）。空舞台也可一步直接用 `set_storyboard` 创建多图轮播。
- **前景与精调面板**：`set_foreground_visibility`（独立控制 7 项成片前景）、`set_aspect_ratio`、`set_palette`、`set_stage_params`、`set_post_fx`、`set_audio_fx`（开放可组合声场 DSP：支持独立 EQ、四路空间化轨迹/算法、参数化混响、立体声/乒乓延迟、M/S 宽度与饱和、可选创作压缩、LFO 调制、程序化环境声层与 0.60~1.50x 倍速）、`set_lyrics_style`、`set_cover_overlay`。

实时预览、时间轴拖拽、分镜条高亮与离线逐帧导出共用确定性求值函数 [storyboard-engine.ts](../apps/renderer/src/engine/storyboard/storyboard-engine.ts)，离线导出在准备阶段预解码分镜全部受控图片，保证零黑帧。[导出管线](../apps/renderer/src/views/music-visual/domain/music-export-runner.ts)

## 客观硬底线与诚实提交

- **安全与素材底线**：仅接受当前工程受控 `assetId`，拒绝路径、外链与跨工程 ID；用户手选 `role="reference"`（仅供参考）的图片禁止绑为底图、分镜图或 3D 纹理槽，仅允许取色。
- **隔离沙箱与试绘底线**：2D GLSL 经过静态安全检查与 WebGL2 离线编译；开放程序化 3D 脚本在独立 `UtilityProcess` 内的 QuickJS-NG WASM 沙箱执行（硬堆上限 64 MiB、调用栈 512 KiB、构建超时 2.5s、单帧超时 80ms），经顶点/片元 GLSL 静态校验、三角形与 Draw Calls 预算校验及三帧 + 回跳（`0.5s → 2.5s → 0.5s`）确定性试绘探针后方可写入草稿；主工作台保持原样严格 CSP（`script-src 'self'`）；旧版声明式 3D JSON 保留完整兼容。单步并行调用中某项校验失败仅返回该项错误，绝不连坐跳过其余合法调用。
- **预算与诚实提交**：每轮上限 8 步、20 次工具调用；**触顶（`BUDGET_EXCEEDED`）、断连或用户取消一律丢弃未完成草稿、保留上一版舞台，绝不提交半成品假版本**。
- **并发手调合并与真实回执**：提交前经 [draft-merge.ts](../apps/renderer/src/views/music-visual/domain/draft-merge.ts) 做三方字段合并，并在单次 SQLite 事务中原子写入版本快照与消息；回执如实输出实际生效的图层与分镜素材序列/循环周期。[执行器](../apps/renderer/src/views/music-visual/domain/music-tool-executor.ts) · [回合收尾](../apps/renderer/src/views/music-visual/domain/music-tool-turn.ts)

## 验收

构建 `shared`、`preload` 与 `main` 后可运行：

- `node apps/main/tests/smoke/director-session-audit.mjs`（可选 `--controls` / `--foreground` / `--inspiration` / `--piano` / `--live`）
- `node apps/main/tests/smoke/music-audio-audit.mjs` 与 `node apps/main/tests/smoke/three-sandbox-audit.mjs`
- `pnpm package --dir` 后运行 `node scripts/verify-packaged-ffmpeg.mjs` 与 `node apps/main/tests/smoke/packaged-app.mjs`。
