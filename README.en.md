<div align="center">

<img src="./assets/prismreel.svg" width="84" height="84" alt="PrismReel" />

# PrismReel

**An open-source, local-first desktop studio for watermark-free music visuals**

Turn a track into a moving record sleeve, a grand piano playing under the stars, or a vertical music video with synced lyrics.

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

[简体中文](./README.md) · **English**

</div>

## Why PrismReel?

A music video for an independent release can start with a single chorus and its opening lyric. PrismReel keeps the audio, stage and type on one timeline. Pick a stage, adjust it while the song plays, then export the section you heard.

- **Local production.** Audio analysis, stage rendering, project storage and MP4 encoding run on your computer. Desktop builds include FFmpeg and SQLite. Exports carry no application watermark.
- **A shared clock.** The pure TypeScript `renderAt(t)` engine evaluates WebGL2 shaders, on-demand Three.js stages and HiDPI Canvas 2D lyrics at the same timestamp, including when you scrub.
- **Optional AI direction.** Bring your own model key (BYOK) or connect local Ollama. The director streams replies from a separate process and edits the project through validated tools, GLSL, isolated programmatic 3D code, or legacy declarative 3D scenes.
- **Local HD export.** The GPU packs YUV420p frames. Bundled FFmpeg probes the available hardware encoders and can fall back to software encoding.

## Download & Install (Releases)

Open **Assets** on the release page and choose the file for your operating system and CPU. Each release includes `SHA256SUMS.txt` for verifying the download. [Latest release](https://github.com/liangy0323/prismreel/releases/latest) · [All releases](https://github.com/liangy0323/prismreel/releases)

| Platform | Processor             | Installer and archive                                                       | Download                                                                  |
| -------- | --------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Windows  | x64                   | `PrismReel-<version>-win-x64-setup.exe` / `PrismReel-<version>-win-x64.zip` | [Latest release](https://github.com/liangy0323/prismreel/releases/latest) |
| macOS    | Apple Silicon (arm64) | `PrismReel-<version>-mac-arm64.dmg` / `PrismReel-<version>-mac-arm64.zip`   | [Latest release](https://github.com/liangy0323/prismreel/releases/latest) |
| macOS    | Intel (x64)           | `PrismReel-<version>-mac-x64.dmg` / `PrismReel-<version>-mac-x64.zip`       | [Latest release](https://github.com/liangy0323/prismreel/releases/latest) |

> **First launch of an unsigned build**
>
> - **Windows** Run the installer, or extract the ZIP and open `PrismReel.exe`. If SmartScreen flags a download you have verified, choose **More info → Run anyway**.
> - **macOS** Open the DMG or extract the ZIP and drag `PrismReel.app` into Applications. If Gatekeeper reports the app as unverifiable or damaged because of its quarantine attribute, verify the download, then run the following command for that app and reopen it.
>
> ```bash
> xattr -cr /Applications/PrismReel.app
> ```

The release includes FFmpeg build details, license notices and source locations. [FFmpeg distribution notes](./docs/ffmpeg.md)

## Music Visual Studio

Click a card in the creation hub (创作) for a live preview. Choose an aspect ratio and select 去创作 to save a project. Then add a track and open Fine Tune (精调). For a text-directed stage, configure a model under Settings → Models & Keys (设置 → 模型与密钥) and send a prompt. The desktop interface is currently in Simplified Chinese.

### 1. Six flagship stages and eight genre shaders

| In-engine still                                                                                                   | Stage                | What moves with the music                                                                          |
| ----------------------------------------------------------------------------------------------------------------- | -------------------- | -------------------------------------------------------------------------------------------------- |
| <img alt="Vintage 3D Turntable" width="142" src="./apps/renderer/src/assets/images/showcase/demo-vinyl-3d.jpg" /> | Vintage 3D Turntable | A record spins on a walnut plinth. Bass animates the tonearm and warm spotlight.                   |
| <img alt="3D Starry Piano" width="142" src="./apps/renderer/src/assets/images/showcase/demo-starry-piano.jpg" />  | 3D Starry Piano      | Piano keys follow the spectrum under warm spotlights and a starry sky.                             |
| <img alt="3D DJ Stage" width="142" src="./apps/renderer/src/assets/images/showcase/demo-dj-stage.jpg" />          | 3D DJ Stage          | A circular LED display pulses with the bass as spotlights sweep across the DJ booth and crowd.     |
| <img alt="Jiangnan Rain" width="142" src="./apps/renderer/src/assets/images/showcase/demo-ink-mountain.jpg" />    | Jiangnan Rain        | An arched stone bridge and warm lamps reflect in a rain-streaked canal. Ripples follow the melody. |
| <img alt="Silk Aurora" width="142" src="./apps/renderer/src/assets/images/showcase/demo-silk-aurora.jpg" />       | Silk Aurora          | Translucent ribbons undulate with the voice and beat, refracting teal light over deep blue.        |
| <img alt="Summer Train" width="142" src="./apps/renderer/src/assets/images/showcase/demo-summer-train.jpg" />     | Summer Train         | A curtain catches the breeze as rice fields and distant hills pass the train window.               |

Fine Tune also offers eight genre-oriented WebGL2 shaders. Silk Aurora appears in both collections.

| Genre                        | Shader           | Visual signature                        |
| ---------------------------- | ---------------- | --------------------------------------- |
| Pop / ambient                | Silk Aurora      | Domain-warped ribbons of light          |
| EDM / percussion             | Neon Stage       | Cool spotlights and reflective surfaces |
| R&B / slowed                 | Velvet Bokeh     | Burgundy haze and soft bokeh            |
| Hip-hop / trap               | Molten Obsidian  | Dark mineral veins and glowing embers   |
| Folk / acoustic              | Golden Dusk      | Slanting rays over evening clouds       |
| Rock / post-rock             | Cosmic Nebula    | Gravitational lensing in a blue nebula  |
| Chinese instrumental / piano | Ink Landscape    | Ink-wash mountains and moonlight        |
| Lo-fi / jazz                 | Neon Rain Street | Neon reflections on wet streets         |

### 2. Offline audio analysis, waveform trimming and seven audio effects

Import MP3, WAV, FLAC, M4A, AAC or OGG. A Web Worker samples 32 logarithmic frequency bands at 30 Hz and estimates band energy, BPM and beat times. Keep the full track, trim a waveform range, or select a high-energy 15- or 30-second clip and set the fades.

Start from **Original, 8D Orbit, Concert Hall, Lo-Fi Vinyl, Slowed + Reverb, Muffled Room / Car, or Bass Boost**, or compose modular EQ, spatialization, reverb, delay, color, modulation, ambience and independent 0.60×–1.50× playback speed. Original mode uses true bypass without coloration; processed playback and 48 kHz / 24-bit offline export share the same Web Audio DSP graph, with lyrics, storyboard and duration following speed changes.

### 3. Post-processing, cover art and synced lyrics

- **Picture.** The WebGL2 pipeline uses framebuffer objects (FBOs) to render the scene and cinematic post-processing in two passes. Start with Clean, Cinema or Live Punch and adjust bloom, grain, beat-triggered color separation and camera punch. Dedicated flagships handle their own lighting and materials.
- **Cover art.** Supply your own image or enable Smart Cover. It looks for embedded or sibling artwork first and searches Openverse and Wikimedia Commons. It retains the current artwork if there is no match. You can upload an image or search again. Online candidates must carry a CC0, PDM, CC BY or CC BY-SA designation. Display the image as a floating card, vinyl sleeve or corner badge.
- **Lyrics.** Import UTF-8, UTF-16 or GBK LRC files. The app checks embedded lyrics and then a same-named file beside the track. You can opt in to LRCLIB lookup. Adjust the offset and choose depth glow, single-line cinema, editorial burst or hidden lyrics. Compose at 16:9, 9:16 or 1:1 with platform safe-area guides in the preview.

### 4. BYOK direction and full-track storyboards

Choose DeepSeek, Qwen, Kimi, GLM, MiniMax, Gemini through its OpenAI-compatible endpoint, OpenAI Chat Completions or Responses, Anthropic Messages, a compatible gateway, or keyless local Ollama. Reply text and reasoning summaries supplied by the model appear separately. A remote provider receives your prompt, conversation history and scene context. A local Ollama endpoint can keep the directing session on your computer.

Try “Keep the portrait frame and palette, then build up the glow from verse to chorus.” The storyboard uses audio energy to identify intros, verses, pre-choruses, choruses, bridges and outros. Transitions include crossfades, beat flashes and zoom cuts. The director can edit section parameters and modular audio DSP, write GLSL, author programmatic 3D scripts executed in an isolated QuickJS-NG process, or maintain legacy declarative 3D scenes. The host validates actions, compiles shaders or trial-renders geometry with seek-determinism checks, and allows up to two targeted repairs. Edits you make while the model is generating are preserved when its changes are merged. Accepted changes and version snapshots are committed in one SQLite transaction. Restore an earlier version, or save a personal template and start another project with its own asset copies.

### 5. Local, watermark-free HD MP4 export

Choose 720p or 1080p, 30 or 60 fps, and Standard, High or Master quality. The MP4 contains H.264/YUV420p video, faststart metadata and, when a track is present, 48 kHz stereo AAC (256 kbps for Standard, 320 kbps for High/Master). Windows probes NVENC, AMF, QSV and MediaFoundation. macOS probes VideoToolbox. Software encoding uses libx264. Progress and remaining time are shown, and you can cancel an export.

Change the export folder in Settings. Windows first tries `D:\prismreel-download` if writable, then the `prismreel-download` subfolder under Videos, Downloads or Desktop. macOS prefers that subfolder under Downloads. Automation can set `PRISMREEL_EXPORT_DIR` to isolate its output.

## Architecture and technology

| Layer              | Implementation                                                                 |
| ------------------ | ------------------------------------------------------------------------------ |
| Workspace          | Node.js 24+, pnpm 12+, TypeScript 6.0.3 (strict)                               |
| Desktop and UI     | Electron 45+, electron-builder 26, Rsbuild 2, Vue 3.5, Pinia 4, SCSS           |
| Graphics and audio | WebGL2 / GLSL, Three.js, HiDPI Canvas 2D, Web Audio, Web Worker                |
| Director           | UtilityProcess, fetch, SSE / NDJSON, MessagePort                               |
| Persistence        | node:sqlite, electron-store, safeStorage, project asset directories            |
| Encoding and tests | FFmpeg, ESLint 10, Prettier 3, Rstest, node:test, unpacked desktop smoke tests |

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

### Runtime boundaries

The frame loop reads plain TypeScript objects and audio features while the UI updates at a lower rate. The main process encrypts model keys with the OS-backed `safeStorage` service. Offline rendering waits for scene preparation before frame zero. The GPU packs aligned frames to YUV420p in one pass, with RGBA available for unaligned sizes. Electron 45 makes one binary structured clone at the native MessagePort receiver. A six-frame credit window bounds in-flight data before it reaches FFmpeg stdin.

### Repository layout

| Path                                     | Responsibility                                                 |
| ---------------------------------------- | -------------------------------------------------------------- |
| `apps/main/src/core/`                    | Windows, local storage and FFmpeg sessions                     |
| `apps/main/src/studios/`                 | Per-studio SQLite migrations, projects, assets and IPC         |
| `apps/main/src/agent/`                   | Director worker and studio tool registration                   |
| `apps/renderer/src/engine/`              | Pure TS stage, audio, offline compositing and flagship modules |
| `apps/renderer/src/views/`               | Creation hub and editing workspace                             |
| `packages/preload/` · `packages/shared/` | Scoped desktop bridge and shared process contracts             |
| `scripts/` · `docs/`                     | Development and packaging scripts, project documentation       |

## Quick start

Building from source requires Node.js 24+ (`.nvmrc` selects 24) and pnpm 12+.

```sh
git clone https://github.com/liangy0323/prismreel.git
cd prismreel
pnpm install
pnpm dev
```

The development script launches Electron once Rsbuild is ready. The renderer listens on port `3166` by default. Set `RENDERER_DEV_PORT` to change it. Additional tools for packaging on Apple Silicon are listed in the [FFmpeg distribution notes](./docs/ffmpeg.md).

### Common commands

| Command                                             | Purpose                                                                           |
| --------------------------------------------------- | --------------------------------------------------------------------------------- |
| `pnpm dev`                                          | Run the desktop app in development                                                |
| `pnpm lint` · `pnpm exec eslint . --max-warnings 0` | Check code and dependency boundaries, optionally enforcing zero warnings          |
| `pnpm format` · `pnpm format:check`                 | Format files or verify formatting                                                 |
| `pnpm typecheck` · `pnpm test`                      | Type-check and run workspace unit tests                                           |
| `pnpm package`                                      | Build installers for the current platform                                         |
| `pnpm package --dir`                                | Build an unpacked app in `release/`                                               |
| `node scripts/verify-packaged-ffmpeg.mjs`           | Encode and decode a sample with audio using the packaged FFmpeg                   |
| `node apps/main/tests/smoke/packaged-app.mjs`       | Exercise the unpacked Windows app, director, project recovery and real MP4 output |

Run the final two commands after packaging. Set `PRISMREEL_SMOKE_FORCE_CPU=1` for software WebGL via SwiftShader in the desktop smoke test.

## Roadmap

- [x] Music Visual Studio with six flagships, eight genre shaders, seven audio effects, synced lyrics, restorable director versions and local HD MP4 export.
- [x] Release workflow for Windows x64, macOS arm64 and macOS x64, including SHA-256 checksums.
- [ ] Beat-synced promo, data motion and screen-recording studios. The creation hub lists these as planned.

## Documentation

- [Project background and roadmap](./docs/background.md)
- [Technology and process architecture](./docs/tech-stack.md)
- [Interface design system](./docs/design.md)
- [Director protocols and edit merging](./docs/director.md)
- [Project storage, assets and models](./docs/storage-and-models.md)
- [FFmpeg distribution notes](./docs/ffmpeg.md)
- [Release workflow](./docs/publish.md)
- [Contributor and architecture guide](./AGENTS.md)

## License

PrismReel source code is released under the [MIT License](./LICENSE).
