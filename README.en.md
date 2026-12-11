<div align="center">

<img src="./assets/prismreel.svg" width="84" height="84" alt="PrismReel logo" />

# PrismReel

**An open-source, local-first desktop project for motion video**

[简体中文](./README.md) · **English**

</div>

## Current status · Phase 0

Phase 0 establishes an Electron desktop foundation that can be developed, tested, and packaged locally. The app opens to a page displaying the `PrismReel` placeholder.

- **Desktop services** provide window controls, theme and accent settings, runtime information, export directory selection, and update APIs.
- **Local model profiles** are stored in SQLite, with API keys encrypted by Electron's `safeStorage`. The agent worker connects over a `MessagePort`.
- **The local export pipeline** receives video frames over a `MessagePort` with backpressure and hands them to the bundled FFmpeg for encoding and muxing.

## Local development

Requires Node.js 24 or later and pnpm 12 or later.

```bash
git clone https://github.com/liangy0323/prismreel.git
cd prismreel
pnpm install
pnpm dev
```

`pnpm dev` launches Electron once Rsbuild is ready. The renderer development server uses port `3166` by default. Set `RENDERER_DEV_PORT` to use a different port.

## Checks and packaging

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm package --dir
```

Unpacked builds are written to `release/`. On Windows x64, open `release/win-unpacked/PrismReel.exe`. The local checks exercise the bundled FFmpeg's H.264/AAC encoding and decoding, the Electron placeholder page, and the shared IPC APIs.

```bash
node scripts/verify-packaged-ffmpeg.mjs
node apps/main/tests/smoke/packaged-app.mjs
```

## Repository layout

| Path               | Responsibility                                                                     |
| ------------------ | ---------------------------------------------------------------------------------- |
| `apps/main`        | Electron main process, desktop services, agent worker, and packaging configuration |
| `apps/renderer`    | Rsbuild, Vue 3, and the placeholder page                                           |
| `packages/preload` | Scoped IPC bridge and `MessagePort` forwarding                                     |
| `packages/shared`  | Shared types and constants for communication between processes                     |

See the [development and architecture guide in Chinese](./AGENTS.md) for engineering conventions.

## License

PrismReel is available under the [MIT License](./LICENSE).
