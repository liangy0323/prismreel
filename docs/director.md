# AI 导演如何修改舞台

在音乐制作台提交「把镜头拉远，保留当前竖屏」后，导演会收到本轮提示词、对话历史和当前舞台摘要。模型可以选择已注册的动作或创作新的画面。只有通过本机校验并改变舞台状态的回合，才会出现可恢复的版本卡。

从音乐工坊发送手写提示词或快捷提示词都会创建原创工程。快捷指令只填写文字。首轮等待时预览区显示加载动效，失败后可重新生成或手动选择舞台。占位图仅用于界面提示，不写入工程或参与导出。音频和歌词可继续准备。导演需要提交可用的自定义画面，或使用本工程导入的背景图。重新生成会再次请求模型，验证成功前保留已有画面。原创首轮、追问和自动修复都不提供内置场景切换工具。

点击灵感卡片会直接打开对应的内置舞台。灵感工程自带的开场白属于模板内容，后续对话才会调用所选模型。两种工程都支持在精调中手动选择舞台。

## 工坊与进程

`StudioDirectorRegistry` 以工坊 ID 为键注册插件。每个定义提供 `studioId` 和 `displayName`，可另行声明角色、指令、工具字典、产物围栏、上下文格式化器、产物校验器和专职任务。注册时检查 ID 和围栏是否重名，以及工具引用的围栏是否存在。新增工坊可沿用公共传输与回合协议，单独定义创作者能调整什么。[注册表](../apps/main/src/agent/modules/studio-registry.ts) · [插件契约](../apps/main/src/types/modules/studio-director.ts)

主进程按需启动 Electron `UtilityProcess`，把一对 `MessagePort` 分别交给渲染端和导演工作进程。工作进程以纯 Node 执行工坊编排与模型请求，按模型配置向主进程获取所需凭据。渲染端只选择模型配置 ID。音乐工坊提供舞台、音频分析、歌词、封面可用性与受控图片清单作为上下文，过滤本地路径、图片数据地址与凭据字段。[进程桥接](../apps/main/src/agent/modules/bridge.ts) · [工作入口](../apps/main/src/agent/worker.ts) · [音乐上下文](../apps/main/src/agent/studios/music-visual/context-formatter.ts)

## 模型连接与流式输出

| 入口                    | 实际使用的协议                                                                            |
| ----------------------- | ----------------------------------------------------------------------------------------- |
| OpenAI 及默认兼容供应商 | Chat Completions，读取 SSE 事件。                                                         |
| OpenAI Responses        | OpenAI 或自定义兼容配置的端点以 `/responses` 结尾时，使用 Responses 请求和事件格式。      |
| Anthropic               | Messages 接口，系统提示独立传递，使用 Anthropic 的事件格式。                              |
| Google Gemini           | 预置地址走 Google 的 OpenAI 兼容入口，使用 Chat Completions。                             |
| 自定义兼容中转          | 使用所配置的 HTTP(S) 网关和模型 ID，按端点选择 Chat Completions 或 Responses。            |
| Ollama                  | 根地址或原生 API 地址走 `/api/chat`，逐行读取 NDJSON。使用预置的 `/v1` 地址时走兼容协议。 |

传输层把供应商事件转换为正文、推理增量、结束原因和可选用量。遇到模型在正文里返回的 `<think>` 标签，拆分器会跨网络分片识别起止位置，也能处理嵌套标签。模型返回的思考片段进入独立显示区，正文继续交给 Markdown 渲染。阶段提示另由实际执行事件触发，例如检测到产物围栏才进入编写产物阶段。[协议路由](../apps/main/src/agent/modules/llm-provider.ts) · [思考分流](../apps/main/src/agent/modules/think-splitter.ts) · [回合编排](../apps/main/src/agent/modules/turn-orchestrator.ts)

## 动作如何通过本机校验

1. **拆分回复。** 模型可以输出 Markdown 说明和 `director-actions` 动作列表。流式读取器按当前工坊的注册表额外识别产物围栏。音乐工坊注册 `glsl` 和 `scene-3d`，动作通过 `artifactKey` 引用具体产物。普通代码块仍留在回复正文。解析器检查围栏闭合、动作结构、工具白名单和产物预检结果。[围栏读取器](../apps/main/src/agent/modules/director-fences.ts) · [输出解析器](../apps/main/src/agent/modules/director-parser.ts)
2. **在草稿上执行。** 宿主先检查参数类型、范围、场景编号和资产归属。灵感工程可用 `set_shader` 选择内置舞台。原创主题可以产生 `set_custom_shader` 或 `set_custom_3d_scene`，镜头微调可以用 `patch_3d_camera`。新 GLSL 交给本机 WebGL 编译，声明式 3D 场景经过节点与材质校验后构建并试绘。背景图片只能选择工程已导入的资产。实际舞台在这一阶段仍可继续手调。[音乐工坊工具](../apps/main/src/agent/studios/music-visual/tools.ts) · [动作执行器](../apps/renderer/src/views/music-visual/domain/action-executor.ts) · [编译与试绘](../apps/renderer/src/engine/webgl/shader-renderer.ts)
3. **定点修复。** 对可定位的拒绝项，通用 `agent-turn-runner` 自动发起 `studio-reflect`，附上原始提示词、当前草稿及诊断。动作须对准原工具与诊断编号，产物须对准待修复的键。每次只清除已有对应替换的诊断，最多追加两轮。修复期间界面保留可见的阶段反馈。若原创画面缺失或核心画面校验失败，则保留当前舞台。若只有分镜等辅助动作未通过检查，提交已通过检查的画面并单独列出跳过项。[渲染端回合状态机](../apps/renderer/src/agent/modules/agent-turn-runner.ts) · [音乐回合控制](../apps/renderer/src/views/music-visual/composables/use-music-director.ts)

## 手调、取消与版本

`agent-client` 通过请求 ID 关联阶段、正文、结果与错误，通过 `AbortSignal` 向工作进程发送取消请求。创作者可以在生成途中停止或切换工程，已取消回合的迟到结果不会成为舞台版本。[端口客户端](../apps/renderer/src/agent/modules/agent-client.ts) · [共享消息契约](../packages/shared/src/types/modules/studio-protocol.ts)

提交前，`mergeDirectorDraft` 比较发起回合时的舞台、通过校验的导演草稿和提交瞬间的手调结果。只有导演修改的字段采用草稿值，只有用户修改的字段保留现场值。双方修改同一字段且结果不同时保留手调，并在执行轨迹中记录跳过的路径。对象按字段处理，分镜等有顺序的数组整体比较。[三方合并](../apps/renderer/src/views/music-visual/domain/draft-merge.ts)

最终由主进程 `commitMusicDirectorTurn` 在一次 SQLite 事务中保存用户消息、含执行轨迹的导演消息、舞台和当前版本引用。有画面或参数变更时，导演消息还携带可恢复的快照。提交成功后，界面更新版本卡，重新打开工程也能查看对应的对话与舞台。[事务实现](../apps/main/src/studios/music-visual/project-service.ts)
