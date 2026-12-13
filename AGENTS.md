# PrismReel — 开发与架构指南

## 必读 · 产品与架构核心思想

**开始开发、修复或评审前，先读 [PrismReel 核心思想](./docs/core-principles.md)。这份原则适用于所有工坊和后续扩展。**

在通用 Agent 上叠加专业能力。让模型理解意图、决定如何组合工具，让工坊提供真实状态和可执行的操作，让宿主守住安全与数据完整性。验收时看用户最终得到的作品。

遇到新需求或失败样例，先检查上下文、工具表达能力、执行反馈和实际结果。禁止按测试提示词写特例、用关键词强制套模板或用固定意图表单替代模型决策。评审时要问 **用户提出一个开发者从未预设过的组合需求，现有能力能否支持它？**

## 1. 技术栈基线

| 领域       | 选型                                                                  | 备注                             |
| ---------- | --------------------------------------------------------------------- | -------------------------------- |
| 包管理     | `pnpm 12+` workspace                                                  | 构建由 `scripts/*.mjs` 编排      |
| 运行时     | **Node.js `24+` (LTS)**                                               | `.nvmrc` 锁定 `24`               |
| 语言       | **TypeScript `6.0.3`（固定 6.0 版本，strict）**                       | 全仓统一类型基线                 |
| 桌面容器   | `Electron 45+` + `tsc` + `tsc-alias` + `electron-builder 26`          | 主进程、渲染进程与导演进程隔离   |
| 渲染端前端 | `Rsbuild 2` + `Vue 3.5` + `Pinia 4` + `SCSS`                          | 17 个基础组件、7 个通用业务组件  |
| 渲染内核   | WebGL2 + 按需加载的 Three.js + Canvas 2D + Web Audio                  | 框架无关，确定性 `renderAt(t)`   |
| AI 导演    | 原生 `fetch` + SSE（`apps/main/src/agent/`，运行于 `UtilityProcess`） | 工坊声明工具与规则，随主进程编译 |
| 共享契约   | `packages/shared`（`constants` + `types` 双 barrel 导出）             | 跨进程唯一类型与常量真相源       |
| 质量与测试 | `ESLint 10` + `Prettier 3` + `Husky` + `Commitlint` + `Rstest`        | 主进程使用 Node 内置测试运行器   |

## 2. 目录结构

```text
prismreel/
├── apps/
│   ├── main/          # src/core 管理通用服务，src/studios 注册工坊的 SQLite 表与 IPC
│   │                  # src/agent 在独立进程编排导演，src/agent/studios 提供各工坊的工具
│   └── renderer/      # 创作大厅、设置中心、制作台与纯 TS engine（实时预览和离线逐帧合成）
├── packages/
│   ├── preload/       # Electron Preload 安全桥接包（窗口、主题、模型、受控素材、工程历史与导出端口）
│   └── shared/        # 跨进程共享常量与类型 (constants/ + types/，barrel 导出)
├── scripts/           # dev.mjs 启动桌面端，package.mjs 编译与打包
├── .rules/            # 按技术栈拆分的详细编码与架构规范
└── docs/              # 项目文档与本地协作记录
```

## 3. 常用命令

```bash
pnpm install           # 安装全仓依赖
pnpm dev               # 编译桌面端依赖，等待 Rsbuild 首次编译成功后启动 Electron
pnpm package           # 按 shared → preload → renderer → main 编译，生成当前平台的发行包
pnpm package --dir     # 同样完成编译，生成免安装目录供本地冒烟
pnpm typecheck         # 全仓 TypeScript 类型检查
pnpm test              # 共享包与渲染端运行 Rstest，主进程运行 Node 单测
pnpm lint              # ESLint 架构边界与语法检查
pnpm format            # Prettier 格式化
pnpm format:check      # 仅检查格式
```

开发服务默认使用 `3166`，可通过当前终端的环境变量 `RENDERER_DEV_PORT` 临时覆盖。退出 Electron 或按 `Ctrl+C` 结束开发会话。发行包与免安装目录均直接输出到 `release/`。

Windows CI 在冻结安装后执行格式、Lint、类型、单测、打包、随包 FFmpeg 校验与桌面冒烟。从工程根目录依次执行以下命令，可在本机验证 H.264/AAC 编解码，以及六席旗舰、导演流式编辑、音频歌词、取消重试、双主题和工程重启恢复。

```powershell
pnpm package --dir
node scripts/verify-packaged-ffmpeg.mjs
node apps/main/tests/smoke/packaged-app.mjs
```

检查编码协议与窗口生命周期时，可另运行 `node apps/main/tests/smoke/export-audit.mjs` 和 `node apps/main/tests/smoke/window-lifecycle.mjs`。打包期间让各包的 `dist/` 保持稳定，等待正在写入这些目录的构建或单测结束。

## 4. 硬性红线（绝对不妥协）

### 4.1 开源与安全红线

- 本仓库为 **100% 纯净公开开源桌面端**，严禁混入商业计费、用户账号、私有付费 API Key 或云端服务端代码。
- BYOK API Key 必须经 Electron 主进程 `safeStorage` 加密存储，绝不明文落盘或写入渲染进程 `localStorage`。
- 严禁直接搬运任何付费 Pro 特效或 Shader 源码，所有特效沉淀至自有纯净注册表。

### 4.2 依赖边界红线（ESLint 强拦截）

- 只允许单向依赖：`apps/* → @prismreel/shared`、`@prismreel/preload → @prismreel/shared`（`apps/main` 另引用 `@prismreel/preload` 构建产物）。
- 严禁 `apps/main` 与 `apps/renderer` 互相直接 import 源码。
- 主进程私有类型集中维护在 `apps/main/src/types/`。跨进程协议与共用类型集中维护在 `packages/shared/src/types/`。
- 主进程的 `constants/`、`types/` 与 `utils/` 按 `index.ts` 聚合导出。各工坊在 `apps/main/src/studios/` 通过 `registerStudioSchema` 和 `registerStudioIpc` 注册业务，通用数据库服务只管理公共表和迁移。
- `apps/renderer/src/engine/**` 必须保持框架无关纯 TS，严禁引入 `vue`、`pinia`、`vue-router` 或 `electron`。
- 导演的 Electron 接线限于 `apps/main/src/agent/index.ts` 和 `apps/main/src/agent/modules/bridge.ts`。Worker、协议路由、提示构建与工坊工具保持纯 Node。

### 4.3 Electron 性能约束

1. **极致进程隔离**：AI 导演跑 `UtilityProcess`、FFmpeg 跑子进程、音频 FFT/Beat 离线分析跑 Web Worker。
2. **播放时钟与 Vue 状态隔离**。渲染循环使用普通对象和 `requestAnimationFrame` 更新画布，时间轴每 80 毫秒同步一次。
3. **导出按信用窗口发送二进制帧**。先等待场景准备好，再用 GPU 将对齐帧打包为 YUV420p，未对齐时走 RGBA。Electron 45.6.1 原生接收端对带 transfer list 的帧返回空值，当前以 MessagePort 二进制结构化克隆通过这一跳，有一次拷贝。最多允许 6 帧在途，主进程校验帧序与总数。升级 Electron 时应复测该行为。[端口传输探针](./apps/main/tests/smoke/export-port-transfer.mjs)
4. **冷启动零白屏与懒加载**：窗口在创建前应用已保存的主题底色，默认浅色，通过 `ready-to-show` 显示；AI 导演进程、专家模块与重型 Shader 全部按需懒加载。
5. **克制 GPU 合成层开销**：严禁在 60fps WebGL 画布上方大面积叠加多层 `backdrop-filter: blur()`。

制作台与离线导出共用场景配置和分镜时钟。丝绸极光使用 WebGL2 着色器，其余五套旗舰在 [旗舰加载器](./apps/renderer/src/engine/flagship/flagship-loader.ts) 中分别动态导入。宿主负责切场时销毁旧资源，并在同一帧只执行一次 Bloom、颗粒和色散。离线合成必须先 `await prepareScene(scene)`，再绘制第 0 帧。

## 5. 规范索引（`.rules/`）

| 规范       | 文件                                                   | 说明                                           |
| ---------- | ------------------------------------------------------ | ---------------------------------------------- |
| 目录组织   | [.rules/directory.md](./.rules/directory.md)           | 4 包结构、barrel 导出与模块边界                |
| 注释风格   | [.rules/comment-style.md](./.rules/comment-style.md)   | 中文多行 JSDoc 格式与注释维护要求              |
| 命名规范   | [.rules/naming.md](./.rules/naming.md)                 | 文件、变量、类型、组件与 BEM 命名              |
| TypeScript | [.rules/typescript.md](./.rules/typescript.md)         | TS 6.0.3 严格基线、字面量联合、集中类型        |
| Vue 3      | [.rules/vue3.md](./.rules/vue3.md)                     | SFC 结构顺序、`defineModel` / `useTemplateRef` |
| Pinia      | [.rules/pinia.md](./.rules/pinia.md)                   | Composition 风格与 60fps 状态隔离              |
| Electron   | [.rules/electron.md](./.rules/electron.md)             | `main.ts` 极简、IPC 模块化、Preload 纯桥接     |
| 渲染引擎   | [.rules/render-engine.md](./.rules/render-engine.md)   | 确定性 `renderAt(t)` 与 5 条性能铁律           |
| 样式规范   | [.rules/style.md](./.rules/style.md)                   | SCSS + CSS 变量 + BEM、禁深度选择器            |
| 错误处理   | [.rules/error-handling.md](./.rules/error-handling.md) | 错误分层、竞态防护与空值防御                   |
| 安全红线   | [.rules/security.md](./.rules/security.md)             | 开源红线、Electron 安全与 BYOK 加密            |
| 工程配置   | [.rules/engineering.md](./.rules/engineering.md)       | ESLint 10 / Prettier / Husky / 路径别名        |
| 编码自查   | [.rules/code-review.md](./.rules/code-review.md)       | 内存泄漏、容错与五问速查清单                   |

## 6. 维护文档

[核心思想](./docs/core-principles.md) · [技术栈与进程拓扑](./docs/tech-stack.md) · [视觉与交互](./docs/design.md) · [导演协议](./docs/director.md) · [持久化与模型配置](./docs/storage-and-models.md) · [FFmpeg 分发](./docs/ffmpeg.md) · [发布流程](./docs/publish.md)
