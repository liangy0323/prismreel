# 桌面界面与创作动线

创作者需要同时判断歌词是否卡点、画面是否过暗、修改是否已经应用。PrismReel 将这些判断放在同一个制作台上。左侧选择工具和查看执行结果，右侧直接监看将要输出的画面，底部波形提供时间参照。

## 表面、色彩与字体

**95% 纯中性表面、5% 折射光谱强调色**是界面配色原则。深色模式使用石墨背景，浅色模式使用美术纸般的中性表面。侧栏、卡片、分隔线、正文和次要信息有各自的语义令牌。品牌色用于主操作、焦点描边、激活信号和时间轴播放头。舞台使用工程自身的色板，切换外壳主题时仍可判断作品配色。[主题令牌](../apps/renderer/src/assets/styles/modules/theme.scss)

默认外观为浅色和**棱镜青**。设置中另有镀膜蓝、星云紫、胶片金、绯红和极简石墨。六套预设都分别定义深色与浅色下的主色和前景色。例如棱镜青在深色下为 `#2dd4bf`，浅色下为 `#0d8a7e`，主按钮上的文字也随之切换。[强调色定义](../packages/shared/src/constants/modules/theme.ts)

中文字体依次优先使用 PingFang SC、Hiragino Sans GB、HarmonyOS Sans SC、MiSans、Noto Sans SC 和微软雅黑，再回退到平台无衬线字体。时间码、帧率和版本号继续使用正文字体，通过 `.u-tabular` 启用 `tabular-nums`，逐帧变化的数字可以在原位对齐。[基础样式](../apps/renderer/src/assets/styles/modules/base.scss)

## 从创作大厅到制作台

1. **发现或原创。** 即梦风「创作」大厅把四个工坊放在上方，下面是可筛选的灵感画廊。点击六张灵感卡中的任意一张可实时预览，切换场景或画幅不会写入历史。点击「去创作」才会创建工程。点击「音乐视效」进入原创起手页，可填写提示词并附上音频或参考图，右上角极光跟随主题色。[创作大厅](../apps/renderer/src/views/create-hub/index.vue) · [原创起手页](../apps/renderer/src/views/music-studio/index.vue)
2. **对照画面调整。** 制作台左侧可在「AI 导演」和「手动调整」间切换。手动调整页将**声场 / 封面 / 歌词 / 画面**四分类固定在顶部，仅滚动下方的选项。右侧预览区与工具栏和导演侧栏共用面板底色及边框。内置舞台加载和 AI 首次生成时，画框内显示棱镜与音波动效，首帧绘制成功后显示画面。安全区辅助线按需开启。上方可切换画幅、裁剪和导出，下方时间轴在未选音频时显示平轨，导入后显示实际波形。[制作台](../apps/renderer/src/views/music-visual/index.vue) · [手动调整面板](../apps/renderer/src/views/music-visual/components/controls-panel.vue)
3. **设置应用偏好。** 设置中心左侧有「外观与主题」「模型与密钥」「导出与存储」「关于与更新」四个入口。模型列表与创作输入框共用品牌图标，选模型时可以辨认同一个服务。[设置中心](../apps/renderer/src/components/business/settings-dialog/index.vue)

## 组件目录

17 个基础组件统一焦点、信息层级和操作反馈。下表使用仓库里的目录名，便于定位实现。[基础组件目录](../apps/renderer/src/components/base)

| 用途       | 组件                                                                                            |
| ---------- | ----------------------------------------------------------------------------------------------- |
| 输入与选择 | `base-button`、`base-input`、`base-select`、`base-segmented`、`base-slider`、`base-switch`      |
| 浮层与提示 | `base-dialog`、`base-drawer`、`base-confirm`、`base-popover-card`、`base-tooltip`、`base-toast` |
| 内容与状态 | `base-icon`、`base-scrollbar`、`base-empty`、`base-loading`、`base-spark-loading`               |

7 个通用业务组件将相同的操作呈现在各个入口。[业务组件目录](../apps/renderer/src/components/business)

| 组件                        | 用途                                     |
| --------------------------- | ---------------------------------------- |
| `prompt-composer`           | 编辑提示词、选模型、附加素材和发送请求。 |
| `provider-logo`             | 按模型配置显示品牌图标。                 |
| `director-message-markdown` | 排版导演回复正文。                       |
| `director-progress-steps`   | 显示当前回合正在执行的阶段。             |
| `director-action-trace`     | 查看具体动作及其执行结果。               |
| `export-dialog`             | 配置视频导出并查看进度。                 |
| `settings-dialog`           | 承载四个设置分区。                       |

10 种模型配置入口共用一套图标映射。DeepSeek、通义千问、Kimi、智谱 GLM、MiniMax、Google Gemini、Anthropic Claude、OpenAI 和 Ollama 使用各自的品牌矢量标识。第十项「自定义 OpenAI 兼容」用于用户配置的网关，显示通用芯片图标。[供应商目录](../packages/shared/src/constants/modules/model.ts) · [图标实现](../apps/renderer/src/components/business/provider-logo/index.vue)
