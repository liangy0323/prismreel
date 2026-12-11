<div align="center">

<img src="./assets/prismreel.svg" width="84" height="84" alt="PrismReel 标志" />

# PrismReel

**开源、本地优先的桌面动效视频项目**

**简体中文** · [English](./README.en.md)

</div>

## 当前阶段 · Phase 0

Phase 0 建立了可开发、测试和打包的 Electron 桌面底座。启动应用会显示 `PrismReel` 文字占位页。

- **桌面服务**提供窗口控制、主题和强调色、运行环境信息、导出目录选择，以及受控更新接口。
- **本地模型配置**存放在 SQLite，API 密钥通过 Electron 的 `safeStorage` 加密保存。Agent 工作进程通过 `MessagePort` 连接。
- **本地导出管道**通过 `MessagePort` 接收视频帧并限制待处理帧数，交由随包 FFmpeg 编码和混流。

## 本地开发

需要 Node.js 24 或更新版本，以及 pnpm 12 或更新版本。

```bash
git clone https://github.com/liangy0323/prismreel.git
cd prismreel
pnpm install
pnpm dev
```

`pnpm dev` 等待 Rsbuild 就绪后启动 Electron。渲染开发服务器默认使用端口 `3166`，可通过环境变量 `RENDERER_DEV_PORT` 覆盖。

## 检查与打包

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm package --dir
```

免安装构建输出到 `release/`。Windows x64 的入口是 `release/win-unpacked/PrismReel.exe`。本地可验证随包 FFmpeg 的 H.264/AAC 编解码，以及 Electron 占位页和通用 IPC。

```bash
node scripts/verify-packaged-ffmpeg.mjs
node apps/main/tests/smoke/packaged-app.mjs
```

## 仓库结构

| 路径               | 职责                                                |
| ------------------ | --------------------------------------------------- |
| `apps/main`        | Electron 主进程、桌面服务、Agent 工作进程和打包配置 |
| `apps/renderer`    | Rsbuild、Vue 3 和占位页                             |
| `packages/preload` | 受控 IPC 桥接与 `MessagePort` 转发                  |
| `packages/shared`  | 跨进程共享类型与常量                                |

工程约定见[开发与架构指南](./AGENTS.md)。

## 开源协议

项目采用 [MIT License](./LICENSE)。
