# PrismReel — 开发与架构指南

## 1. 技术栈基线

| 领域       | 选型                                                                  | 备注                                                |
| ---------- | --------------------------------------------------------------------- | --------------------------------------------------- |
| 包管理     | `pnpm 12+` workspace                                                  | 自定义 `scripts/*.mjs` 编排，不使用 `electron-vite` |
| 运行时     | **Node.js `24+` (LTS)**                                               | `.nvmrc` 锁定 `24`                                  |
| 语言       | **TypeScript `6.0.3`（固定 6.0 版本，strict）**                       | 全仓统一类型基线                                    |
| 桌面容器   | `Electron 45+` + `tsc` + `tsc-alias` + `electron-builder 26`          | 承袭 `electrolyte` 多进程拆分                       |
| 渲染端前端 | `Rsbuild 2` + `Vue 3.5` + `Pinia 4` + `SCSS`                          | 承袭 `ly-rsbuild-spa`；UI 组件库暂定                |
| 渲染内核   | 纯 TS `OGL` (WebGL2 GLSL) + `Canvas 2D` + `Web Audio`                 | 框架无关，确定性 `renderAt(t)`                      |
| AI 导演    | 原生 `fetch` + SSE（`apps/main/src/agent/`，运行于 `UtilityProcess`） | 随 `apps/main` 统一编译，零独立子包与额外打包器     |
| 共享契约   | `packages/shared`（`constants` + `types` 双 barrel 导出）             | 跨进程唯一类型与常量真相源                          |
| 质量与测试 | `ESLint 10` + `Prettier 3` + `Husky` + `Commitlint` + `Rstest`        | Conventional Commits                                |

## 2. 目录结构

```text
prismreel/
├── apps/
│   ├── main/          # Electron 主进程（含 src/agent/ UtilityProcess 导演模块、IPC、store-service 与 electron-builder）
│   └── renderer/      # Rsbuild + Vue 3，Phase 0 保留极简入口
├── packages/
│   ├── preload/       # Electron Preload 安全桥接包（窗口、主题等业务 API 与 MessagePort）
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
pnpm test              # 运行全仓 Rstest 单元测试
pnpm lint              # ESLint 架构边界与语法检查
pnpm format            # Prettier 格式化
```

开发服务默认使用 `3166`，可通过当前终端的环境变量 `RENDERER_DEV_PORT` 临时覆盖。退出 Electron 或按 `Ctrl+C` 结束开发会话。发行包与免安装目录均直接输出到 `release/`。

Windows CI 从干净检出执行冻结安装、Lint、类型检查、单测及解包冒烟。本机生成免安装目录后，可运行 `node apps/main/tests/smoke/packaged-app.mjs` 复测占位页启动、主题和窗口状态。

## 4. 硬性红线（绝对不妥协）

### 4.1 开源与安全红线

- 本仓库为 **100% 纯净公开开源桌面端**，严禁混入商业计费、用户账号、私有付费 API Key 或云端服务端代码。
- BYOK API Key 必须经 Electron 主进程 `safeStorage` 加密存储，绝不明文落盘或写入渲染进程 `localStorage`。
- 严禁直接搬运任何付费 Pro 特效或 Shader 源码，所有特效沉淀至自有纯净注册表。

### 4.2 依赖边界红线（ESLint 强拦截）

- 只允许单向依赖：`apps/* → @prismreel/shared`、`@prismreel/preload → @prismreel/shared`（`apps/main` 另引用 `@prismreel/preload` 构建产物）。
- 严禁 `apps/main` 与 `apps/renderer` 互相直接 import 源码。
- 主进程私有类型集中维护在 `apps/main/src/types/`。跨进程协议与共用类型集中维护在 `packages/shared/src/types/`。
- 主进程的 `constants/`、`types/` 与 `utils/` 按 `index.ts` 聚合导出，各业务模块位于 `modules/`。
- `apps/renderer/src/engine/**` 必须保持框架无关纯 TS，严禁引入 `vue`、`pinia`、`vue-router` 或 `electron`。
- `apps/main/src/agent/worker.ts` 保持纯 Node `UtilityProcess` 运行时，禁止引入 `electron`。

### 4.3 Electron 丝滑性能 5 条铁律

1. **极致进程隔离**：AI 导演跑 `UtilityProcess`、FFmpeg 跑子进程、音频 FFT/Beat 离线分析跑 Web Worker。
2. **严禁 Vue 响应式进 60fps 循环**：`currentTime`、频谱数组走普通 JS 对象 + `requestAnimationFrame` 直喂画布；UI 进度条按 10~15fps 节流同步。
3. **二进制零拷贝 + 背压**：导出帧严禁 Base64 / JSON IPC，必须用 Transferable `ArrayBuffer` 经 `MessagePort` 直传，并实行 Credit Window 背压（6 帧）。
4. **冷启动零白屏与懒加载**：窗口在创建前应用已保存的主题底色，默认深色，通过 `ready-to-show` 显示；AI 导演进程、专家模块与重型 Shader 全部按需懒加载。
5. **克制 GPU 合成层开销**：严禁在 60fps WebGL 画布上方大面积叠加多层 `backdrop-filter: blur()`。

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
| 样式规范   | [.rules/style.md](./.rules/style.md)                   | SCSS + CSS 变量 + BEM、禁 `:deep()`            |
| 错误处理   | [.rules/error-handling.md](./.rules/error-handling.md) | 错误分层、竞态防护与空值防御                   |
| 安全红线   | [.rules/security.md](./.rules/security.md)             | 开源红线、Electron 安全与 BYOK 加密            |
| 工程配置   | [.rules/engineering.md](./.rules/engineering.md)       | ESLint 10 / Prettier / Husky / 路径别名        |
| 编码自查   | [.rules/code-review.md](./.rules/code-review.md)       | 内存泄漏、容错与五问速查清单                   |
