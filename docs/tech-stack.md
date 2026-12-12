# 技术栈与进程边界

在制作台按下播放键时，Web Audio 提供时间与频谱，渲染引擎按该时刻绘制舞台。导出时，同一引擎改由固定帧时钟驱动。预览与成片由此共用舞台、分镜和前景排版。[双层引擎](../apps/renderer/src/engine/music-visual-engine.ts) · [离屏合成器](../apps/renderer/src/engine/export/offscreen-compositor.ts)

## 开发基线

| 层次       | 主仓实现                                                                                                                                    |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 环境与构建 | Node.js 24、pnpm 12 workspace、TypeScript 6.0.3 strict。Rsbuild 2 构建渲染端。主进程使用 tsc 与 tsc-alias，electron-builder 26 生成桌面包。 |
| 桌面与界面 | Electron 45、Vue 3.5、Vue Router、Pinia 4、SCSS。预加载桥显式暴露窗口、模型、工坊和导出接口。                                               |
| 音画       | WebGL2 / GLSL ES 3.00 背景、HiDPI Canvas 2D 前景、按需加载的 Three.js、Web Audio API、离线分析 Web Worker。                                 |
| 本地服务   | electron-store 保存偏好，Node 内置 `node:sqlite` 保存工程与模型配置，Electron `safeStorage` 加密密钥。                                      |
| 导演与编码 | 独立 UtilityProcess 通过原生 fetch 接收供应商流式响应。FFmpeg 作为独立进程从标准输入接收原始帧。二进制由 ffmpeg-static 随包分发。           |
| 质量门禁   | ESLint 10、Prettier 3、Rstest。主进程用例同时使用 Node 测试运行器，桌面验证启动实际免安装程序。                                             |

仓库在根清单声明包管理器，在 workspace catalog 固定工具链。开发服务默认端口为 `3166`，可用 `RENDERER_DEV_PORT` 覆盖。打包顺序为 shared → preload → renderer → main，构建完成后再调用 electron-builder。[根清单](../package.json) · [依赖目录](../pnpm-workspace.yaml) · [启动脚本](../scripts/dev.mjs) · [打包脚本](../scripts/package.mjs)

## 四个工作区包

| 包                 | 代码与调用边界                                                                                                                   |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `packages/shared`  | 定义跨进程 DTO、消息判别字段、常量与 IPC 通道名。                                                                                |
| `packages/preload` | 依赖 shared，以 contextBridge 暴露方法，移交 MessagePort。                                                                       |
| `apps/main`        | 宿主掌管窗口、SQLite、文件与 FFmpeg，加载单独构建的 preload 产物。工坊在启动时登记 schema 与 IPC 处理器。                        |
| `apps/renderer`    | 通过预加载 API 和 shared 契约访问宿主。Vue / Pinia 管理交互。`src/engine/` 保持纯 TypeScript，可由预览、离屏导出和测试分别调用。 |

主进程和渲染端的源码之间隔着预加载桥。工具进程的业务代码也通过独立桥访问主进程能力。[共享契约](../packages/shared/src) · [预加载入口](../packages/preload/src/index.ts) · [音乐工坊注册](../apps/main/src/studios/music-visual/index.ts) · [导演架构](./director.md)

```mermaid
flowchart LR
  UI["Vue 制作台"] --> Engine["WebGL2 / Three.js + Canvas 2D"]
  UI --> Audio["Web Audio"]
  Audio --> Worker["Web Worker 离线分析"]
  UI <--> Bridge["preload"]
  Bridge <--> Main["Electron 主进程"]
  Main <--> Agent["UtilityProcess 导演"]
  Main --> Store["SQLite 与受控资产"]
  Engine --> Off["离屏逐帧合成"]
  Off -->|"MessagePort · 6 帧信用窗口"| Main
  Main -->|"二进制 stdin"| FF["FFmpeg"]
```

## 五条性能约束

1. **隔离长任务。** 导演运行于 UtilityProcess，离线 PCM 频谱与节拍分析由 Web Worker 执行，编码在 FFmpeg 子进程中完成。[导演入口](../apps/main/src/agent/worker.ts) · [音频分析 Worker](../apps/renderer/src/engine/audio/audio-analysis.worker.ts)
2. **把帧时钟留在引擎内。** 实时阶段用 requestAnimationFrame 读取普通数据快照。当前时刻、频谱与声像直接供画布使用，播放时间约每 80 ms 同步一次到界面。离线导出按帧号求时刻，支持重绘同一帧。[舞台适配](../apps/renderer/src/views/music-visual/composables/use-music-engine.ts) · [播放时钟](../apps/renderer/src/views/music-visual/index.vue)
3. **限定在途帧数。** 在支持 GPU 打包、宽度为 8 的倍数且高度为 4 的倍数时，离屏着色器将背景和前景合成 I420 三平面，一次读回每像素 1.5 字节。兼容路径读回每像素 4 字节的 RGBA。Electron 原生接收端经 MessagePort 对二进制帧执行一次结构化克隆，主进程用 Buffer 视图写入 FFmpeg stdin。最多六帧在途，主进程写入后逐帧确认。握手、顺序、总帧数和写入背压共同决定编码何时完成。[GPU 打包器](../apps/renderer/src/engine/export/yuv-packer.ts) · [渲染端帧发送](../apps/renderer/src/engine/export/mp4-session.ts) · [主进程编码会话](../apps/main/src/core/export-session-runner.ts)
4. **按需启动和预热。** 窗口先应用已存主题底色，在 ready-to-show 时显示。丝绸极光走内置 GLSL，黑胶唱片机、星夜钢琴、烟雨江南、DJ 舞台和夏日列车各自动态导入。旧工程仍可加载磁带机、棱镜声浪和月海潮汐。独立场景向宿主提供背景纹理，宿主统一处理转场与电影后期。场景切换会释放旧渲染器。导出首帧和分镜切换均先等待 `prepareScene`。[窗口管理](../apps/main/src/core/window-manager.ts) · [旗舰加载器](../apps/renderer/src/engine/flagship/flagship-loader.ts) · [导出编排](../apps/renderer/src/views/music-visual/composables/use-music-export.ts)
5. **控制 GPU 合成开销。** 背景使用 WebGL2，歌词、封面与声场叠加由同一张前景 Canvas 2D 绘制。纯净场景可直接输出，电影后期或转场才使用中间帧缓冲。界面布局避免在实时舞台上叠加大面积多层模糊。[背景管线](../apps/renderer/src/engine/webgl/shader-renderer.ts) · [前景管线](../apps/renderer/src/engine/canvas2d/foreground-renderer.ts)

## 运行与验证

`pnpm dev` 启动开发桌面端。`pnpm package --dir` 构建免安装目录。Windows CI 运行格式、Lint、类型、单测、随包 FFmpeg 检查和桌面冒烟。发行工作流分别构建 Windows x64、macOS arm64 与 macOS x64。导出颜色、上下方向和取消重试另有 `node apps/main/tests/smoke/export-audit.mjs`，它使用本机 Electron 和上一步打包的 FFmpeg。[Windows CI](../.github/workflows/ci.yml) · [导出冒烟](../apps/main/tests/smoke/export-audit.mjs) · [FFmpeg 分发说明](./ffmpeg.md) · [发布流程](./publish.md)
