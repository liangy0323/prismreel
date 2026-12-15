<div align="center">

<img src="./assets/prismreel.svg" width="84" height="84" alt="PrismReel" />

# PrismReel

**开源、本地优先、零水印的桌面音乐动效工坊**

把一首歌做成一张会动的唱片封面、一架星空下随旋律演奏的钢琴，或一支带同步歌词的竖屏 MV。

<p>
  <a href="https://github.com/liangy0323/prismreel/releases/latest"><img src="https://img.shields.io/github/v/release/liangy0323/prismreel?label=Release&color=42b883" alt="Latest Release" /></a>
  <a href="https://github.com/liangy0323/prismreel/releases"><img src="https://img.shields.io/github/downloads/liangy0323/prismreel/total?label=Downloads&color=3178C6" alt="Downloads" /></a>
  <a href="https://github.com/liangy0323/prismreel/actions/workflows/ci.yml"><img src="https://github.com/liangy0323/prismreel/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://github.com/liangy0323/prismreel/blob/HEAD/LICENSE"><img src="https://img.shields.io/badge/license-MIT-42b883.svg" alt="License: MIT" /></a>
  <a href="https://github.com/liangy0323/prismreel/blob/HEAD/docs/tech-stack.md"><img src="https://img.shields.io/badge/Electron-45%2B-47848F?logo=electron&logoColor=white" alt="Electron 45+" /></a>
  <a href="https://github.com/liangy0323/prismreel/blob/HEAD/docs/tech-stack.md"><img src="https://img.shields.io/badge/Vue-3.5%20%2B%20Rsbuild%202-42b883?logo=vuedotjs&logoColor=white" alt="Vue 3.5 + Rsbuild 2" /></a>
  <a href="https://github.com/liangy0323/prismreel/blob/HEAD/docs/tech-stack.md"><img src="https://img.shields.io/badge/TypeScript-6.0-3178C6?logo=typescript&logoColor=white" alt="TypeScript 6.0" /></a>
  <a href="https://github.com/liangy0323/prismreel/blob/HEAD/docs/tech-stack.md"><img src="https://img.shields.io/badge/WebGL2-Three.js-494574" alt="WebGL2 + Three.js" /></a>
</p>

**简体中文** · [English](./README.en.md)

</div>

## 为什么做 PrismReel？

想为独立单曲做一支 MV，往往从挑一段副歌、对齐第一句歌词开始。在 PrismReel 里，这几步共用一条音轨和时间线。可以先选内置舞台，保持播放状态调色、改景，再把选区直接导出。

- **本地制作。** 音频分析、舞台绘制、工程存储和 MP4 编码都在桌面完成。发行包内置 FFmpeg 与 SQLite，导出不会添加应用水印。
- **按时间绘制。** 纯 TypeScript 的 `renderAt(t)` 将 WebGL2 着色器、按需加载的 Three.js 舞台和 HiDPI Canvas 2D 歌词放在同一时间基准，拖动进度条即可检查任一帧。
- **可选的 AI 导演。** 带上自己的模型密钥（BYOK），或连接本机 Ollama。导演在独立进程中流式回复，用受校验的工具、GLSL、隔离沙箱中的程序化 3D 代码或兼容的声明式 3D 场景修改工程。
- **本机高清导出。** GPU 打包 YUV420p 帧，随包 FFmpeg 探测可用硬件编码器，有需要时回退到软件编码。

## 下载与安装（Releases）

打开发行页面的 **Assets**，按操作系统和处理器选择文件。每次发版随附 `SHA256SUMS.txt`，可用来核对下载文件。[最新发行版](https://github.com/liangy0323/prismreel/releases/latest) · [全部发行版](https://github.com/liangy0323/prismreel/releases)

| 平台    | 处理器                | 安装包与压缩包                                                              | 下载                                                                  |
| ------- | --------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Windows | x64                   | `PrismReel-<version>-win-x64-setup.exe` / `PrismReel-<version>-win-x64.zip` | [最新发行版](https://github.com/liangy0323/prismreel/releases/latest) |
| macOS   | Apple Silicon (arm64) | `PrismReel-<version>-mac-arm64.dmg` / `PrismReel-<version>-mac-arm64.zip`   | [最新发行版](https://github.com/liangy0323/prismreel/releases/latest) |
| macOS   | Intel (x64)           | `PrismReel-<version>-mac-x64.dmg` / `PrismReel-<version>-mac-x64.zip`       | [最新发行版](https://github.com/liangy0323/prismreel/releases/latest) |

> **未签名发行包首次打开**
>
> - **Windows** 打开安装程序，或先解压 ZIP 再运行 `PrismReel.exe`。如果 SmartScreen 拦截已核对来源的文件，选择「更多信息」→「仍要运行」。
> - **macOS** 打开 DMG 或解压 ZIP，将 `PrismReel.app` 拖入「应用程序」。如果 Gatekeeper 因隔离标记提示无法验证或应用已损坏，核对下载文件后，可在终端对该应用执行下列命令再打开。
>
> ```bash
> xattr -cr /Applications/PrismReel.app
> ```

FFmpeg 的版本、构建参数、许可证与源码入口随发行包提供。[FFmpeg 分发说明](./docs/ffmpeg.md)

## 音乐视效工作台

在「创作」大厅点击灵感卡即可实时预览，选好画幅后点「去创作」才会保存工程。进入制作台后可以添加音频并打开「手动调整」。若要从文字生成舞台，在「设置 → 模型与密钥」中配置模型后发送创作指令。桌面界面目前使用简体中文。

### 1. 六席旗舰舞台与八套流派着色器

| 实机封面                                                                                                       | 舞台              | 画面与声音                                           |
| -------------------------------------------------------------------------------------------------------------- | ----------------- | ---------------------------------------------------- |
| <img alt="3D 复古黑胶唱片机" width="142" src="./apps/renderer/src/assets/images/showcase/demo-vinyl-3d.jpg" /> | 3D 复古黑胶唱片机 | 唱片在胡桃木底座上旋转，低频驱动唱臂与暖金聚光。     |
| <img alt="3D 星夜钢琴" width="142" src="./apps/renderer/src/assets/images/showcase/demo-starry-piano.jpg" />   | 3D 星夜钢琴       | 星光与暖金色灯束交织，黑白琴键随频谱起落。           |
| <img alt="3D DJ 舞台" width="142" src="./apps/renderer/src/assets/images/showcase/demo-dj-stage.jpg" />        | 3D DJ 舞台        | 环形 LED 屏随低音起伏，交错光束扫过 DJ 台和人群。    |
| <img alt="烟雨江南" width="142" src="./apps/renderer/src/assets/images/showcase/demo-ink-mountain.jpg" />      | 烟雨江南          | 雨落水榭，池面涟漪打散石桥与树影，水波随旋律起伏。   |
| <img alt="流体丝绸极光" width="142" src="./apps/renderer/src/assets/images/showcase/demo-silk-aurora.jpg" />   | 流体丝绸极光      | 半透明绸带随人声和鼓点起伏，在深蓝背景上折射青色光。 |
| <img alt="夏日列车" width="142" src="./apps/renderer/src/assets/images/showcase/demo-summer-train.jpg" />      | 夏日列车          | 薄帘随风摆动，车窗外掠过稻田、屋舍和远山。           |

手动调整面板的流派画廊含八套 WebGL2 着色器。「棱镜极光」与旗舰「流体丝绸极光」共用同一着色器。

| 流派          | 着色器     | 视觉特征           |
| ------------- | ---------- | ------------------ |
| 流行 / 氛围   | 棱镜极光   | 域扭曲丝绸流光     |
| 电音 / 打击乐 | 霓虹舞台   | 冷色聚光与镜面反射 |
| R&B / 慢速    | 天鹅绒散景 | 酒红薄雾与柔焦光斑 |
| 嘻哈 / Trap   | 熔融黑曜石 | 黑色岩脉与金色余烬 |
| 民谣 / 原声   | 金色暮光   | 斜光穿过暮色云海   |
| 摇滚 / 后摇   | 深空星云   | 引力透镜与深蓝星云 |
| 国风 / 钢琴   | 水墨山水   | 水墨远山与月色     |
| Lo-Fi / 爵士  | 霓虹雨街   | 湿街上的霓虹倒影   |

### 2. 离线音频分析、波形裁剪与七种声场

导入 MP3、WAV、FLAC、M4A、AAC 或 OGG 后，Web Worker 以 30 Hz 计算 32 段对数频谱、低中高频能量、BPM 与鼓点时间。选择整曲或在波形上框选片段，也可直接定位高能量的 15 秒或 30 秒，设置淡入淡出。

七种声场起步配方为**原声高保真、8D 环绕声场、Live 万人场馆、深夜黑胶 Lo-Fi、Slowed + Reverb、隔壁房间 / 车内、超重低音**，同时支持按独立模块组合 EQ、空间化、混响、延迟、质感、调制、环境层与 0.60×–1.50× 变速。原声采用真旁路直读与零额外染色，带效果试听与 48 kHz / 24-bit 离线导出共用同一 Web Audio DSP 处理图，歌词、分镜和成片时长随变速对齐。

### 3. 后期、专辑封面与同步歌词

- **画面。** WebGL2 使用帧缓冲对象（FBO）分两遍绘制场景与电影后期。预览和导出都只使用真实音轨提供的节拍。内置场景自己决定如何响应音乐，原创场景由导演根据描述设计。通用后期只调整辉光、颗粒和暗角。
- **封面。** 可自行上传图片。开启智能封面后依次尝试音频内嵌图或同目录图片、Openverse 与 Wikimedia Commons 的开放图片，均未命中时保留当前画面，可上传图片或继续搜索。联网候选需带 CC0、PDM、CC BY 或 CC BY-SA 标记。可用悬浮卡、黑胶封套或电影徽标叠加封面。
- **歌词。** 支持 UTF-8、UTF-16 与 GBK 编码的 LRC。先读取内嵌歌词，再查找同名文件，也可主动使用 LRCLIB 匹配。可调整偏移，在景深流光、电影单行、杂志爆发和隐藏之间切换。支持 16:9、9:16 与 1:1，制作台可显示平台安全区参考线。

### 4. BYOK 导演与整曲分镜

导演支持 DeepSeek、通义千问、Kimi、GLM、MiniMax、Gemini 的 OpenAI 兼容端点，以及 OpenAI Chat Completions / Responses、Anthropic Messages、自定义兼容服务和免 Key 的本机 Ollama。回复正文与模型提供的思考摘要分开显示。使用远端服务时，提示词、对话历史与场景上下文会发送到你配置的端点。选用本机 Ollama 时，可在本机完成导演对话。

试试「保留竖屏和配色，从主歌到副歌逐步加强辉光」。整曲分镜从音频能量提取前奏、主歌、预副歌、副歌、间奏与尾奏，支持淡化、强拍闪白和缩放切换。导演可以调整分段参数与组合声场，也可以编写自定义 GLSL、在 QuickJS-NG 隔离进程中运行的程序化 3D 场景代码，或兼容的声明式 3D 场景。宿主会校验动作、编译或试绘产物并验证回跳确定性，将诊断交给模型定点修复，最多两轮。生成期间手动调整的字段在合并时保留。有效变更与版本快照在一笔 SQLite 事务内写入，可随时恢复历史版本。保存为个人模板后，新工程可使用独立的素材副本。

### 5. 本地无水印高清 MP4 导出

选择 720p 或 1080p、30 或 60 fps，以及标准、高画质或母带级。输出 H.264 / YUV420p 视频，有音轨时混入 48 kHz 双声道 AAC（标准 256 kbps，高画质 / 母带 320 kbps），并写入 MP4 faststart 元数据。Windows 探测 NVENC、AMF、QSV、MediaFoundation，macOS 探测 VideoToolbox，软件回退使用 libx264。可查看进度、预计剩余时间或取消导出。

默认导出目录可在设置中修改。Windows 优先使用可写的 `D:\prismreel-download`，其次依次尝试系统视频、下载、桌面目录下的 `prismreel-download`。macOS 优先使用下载目录下的同名子目录。自动化可设置 `PRISMREEL_EXPORT_DIR` 指定独立输出目录。

## 技术栈与架构

| 层次       | 实现                                                                 |
| ---------- | -------------------------------------------------------------------- |
| 工作区     | Node.js 24+, pnpm 12+, TypeScript 6.0.3 (strict)                     |
| 桌面与界面 | Electron 45+, electron-builder 26, Rsbuild 2, Vue 3.5, Pinia 4, SCSS |
| 画面与音频 | WebGL2 / GLSL, Three.js, HiDPI Canvas 2D, Web Audio, Web Worker      |
| 导演       | UtilityProcess, fetch, SSE / NDJSON, MessagePort                     |
| 持久化     | node:sqlite, electron-store, safeStorage, 工程素材目录               |
| 编码与测试 | FFmpeg, ESLint 10, Prettier 3, Rstest, node:test, 免安装包桌面冒烟   |

```mermaid
flowchart TB
    Shared["packages/shared · contracts"]
    Preload["packages/preload · contextBridge"]
    subgraph Renderer["apps/renderer"]
        UI["Vue + Pinia"]
        Engine["renderAt(t) · WebGL2 + Canvas 2D"]
        Stages["Silk Aurora shader + 4 lazy flagship modules"]
        Audio["Web Worker · FFT, BPM, beats"]
        UI --> Engine
        Engine --> Stages
        Audio --> Engine
    end
    subgraph Host["apps/main"]
        Main["Electron main"]
        Studio["src/studios · schema + IPC"]
        DB["SQLite · prismreel.db"]
        Export["Export session"]
        Main --> Studio --> DB
        Main --> Export
    end
    Agent["UtilityProcess · src/agent/studios"]
    FFmpeg["FFmpeg child process"]
    Shared -.-> UI
    Shared -.-> Preload
    Shared -.-> Main
    UI <--> Preload <--> Main
    Main --> Agent
    UI <-->|MessagePort| Agent
    Engine -->|YUV420p + frame credits| Export
    Export -->|stdin| FFmpeg
```

### 运行边界

60 fps 绘制循环只读取普通 TypeScript 对象与音频特征，界面以较低频率更新。模型密钥由主进程使用系统 `safeStorage` 加密。离线渲染先等待场景准备，再绘制第 0 帧。GPU 单遍打包 YUV420p，非对齐尺寸回退 RGBA。Electron 45 的原生 MessagePort 接收端执行一次二进制结构化克隆，最多允许六帧在途，经背压写入 FFmpeg 的标准输入。

### 仓库结构

| 路径                                     | 用途                                   |
| ---------------------------------------- | -------------------------------------- |
| `apps/main/src/core/`                    | 窗口、本地存储与 FFmpeg 会话           |
| `apps/main/src/studios/`                 | 各工坊的 SQLite 迁移、工程、素材与 IPC |
| `apps/main/src/agent/`                   | 独立导演工作进程与工坊工具注册         |
| `apps/renderer/src/engine/`              | 纯 TS 舞台、音频、离线合成与旗舰模块   |
| `apps/renderer/src/views/`               | 创作大厅与制作台                       |
| `packages/preload/` · `packages/shared/` | 受控桌面桥接、跨进程契约               |
| `scripts/` · `docs/`                     | 开发与打包脚本、项目文档               |

## 快速开始

从源码运行需要 Node.js 24+（`.nvmrc` 指定 24）和 pnpm 12+。

```sh
git clone https://github.com/liangy0323/prismreel.git
cd prismreel
pnpm install
pnpm dev
```

开发脚本等待 Rsbuild 就绪后启动 Electron。默认端口为 `3166`，可用 `RENDERER_DEV_PORT` 更改。本地构建 Apple Silicon 发行包的额外工具见 [FFmpeg 分发说明](./docs/ffmpeg.md)。

### 常用命令

| 命令                                                | 用途                                               |
| --------------------------------------------------- | -------------------------------------------------- |
| `pnpm dev`                                          | 启动开发桌面应用                                   |
| `pnpm lint` · `pnpm exec eslint . --max-warnings 0` | 检查源码与架构边界，后者要求零警告                 |
| `pnpm format` · `pnpm format:check`                 | 格式化或只检查格式                                 |
| `pnpm typecheck` · `pnpm test`                      | 全工作区类型检查与单元测试                         |
| `pnpm package`                                      | 为当前平台生成安装包                               |
| `pnpm package --dir`                                | 生成可直接运行的免安装目录至 `release/`            |
| `node scripts/verify-packaged-ffmpeg.mjs`           | 从实际包内调用 FFmpeg 编码、解码带音轨样片         |
| `node apps/main/tests/smoke/packaged-app.mjs`       | 实测 Windows 免安装应用、导演、工程恢复与 MP4 成片 |

后两项在打包后执行。桌面冒烟可设置 `PRISMREEL_SMOKE_FORCE_CPU=1` 使用 SwiftShader 软件 WebGL。

## 路线图

- [x] 音乐视效工坊。六席旗舰、八套流派、七态声场、同步歌词、可回滚的导演版本与本地高清 MP4 导出。
- [x] 三平台发行工作流。构建 Windows x64、macOS arm64 和 macOS x64 产物，并生成 SHA-256 校验清单。
- [ ] 卡点宣发、数据动态与录屏成片工坊。创作大厅目前标记为「规划中」。

## 相关文档

- [项目背景与路线](./docs/background.md)
- [技术栈与进程架构](./docs/tech-stack.md)
- [界面设计体系](./docs/design.md)
- [AI 导演协议与合并策略](./docs/director.md)
- [工程存储、素材与模型](./docs/storage-and-models.md)
- [FFmpeg 分发说明](./docs/ffmpeg.md)
- [发行流程](./docs/publish.md)
- [开发与架构指南](./AGENTS.md)

## 开源协议

PrismReel 源码采用 [MIT License](./LICENSE)。
