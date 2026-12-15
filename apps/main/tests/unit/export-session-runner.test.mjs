import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, writeFileSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, realpath, rm, symlink } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, it } from 'node:test';

const require = createRequire(import.meta.url);
const { createExportSessionManager } = require('../../dist/core/export-session-runner.js');

/**
 * 构造可编程控制的模拟 FFmpeg ChildProcess（纯内存事件与流，不启动真实子进程）
 */
const createMockChild = () => {
  const child = new EventEmitter();
  child.stdin = new PassThrough();
  child.stderr = new PassThrough();
  child.exitCode = null;
  child.killedWith = [];
  child.kill = (signal = 'SIGTERM') => {
    child.killedWith.push(signal);
    setImmediate(() => {
      child.signalCode = signal;
      child.emit('close', null, signal);
    });
    return true;
  };
  return child;
};

/**
 * 构造可观测消息与关闭态的模拟导出端口
 */
const createMockPort = () => {
  const emitter = new EventEmitter();
  const sent = [];
  let closed = false;
  return {
    sent,
    isClosed: () => closed,
    postMessage: (msg) => {
      sent.push(msg);
    },
    on: (event, listener) => {
      emitter.on(event, listener);
    },
    emitIncoming: (data) => {
      emitter.emit('message', { data });
    },
    start: () => undefined,
    close: () => {
      closed = true;
    },
  };
};

/**
 * 构造可追踪 `destroyed` 监听注册与注销次数的模拟窗口宿主
 */
const createMockWindow = () => {
  const listeners = new Set();
  let destroyed = false;
  const postedPorts = [];
  return {
    listeners,
    postedPorts,
    adapter: {
      isDestroyed: () => destroyed,
      postExportPort: (port) => {
        postedPorts.push(port);
      },
      onDestroyed: (fn) => {
        listeners.add(fn);
      },
      offDestroyed: (fn) => {
        listeners.delete(fn);
      },
    },
    triggerDestroy: () => {
      destroyed = true;
      for (const fn of [...listeners]) {
        fn();
      }
    },
  };
};

describe('主进程导出会话生命周期与安全回归（export-session-runner）', () => {
  it('P1-1：覆盖已有 MP4 时中途取消仅删除任务临时文件，绝不删除用户原有 MP4', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'prismreel-exp-p1-cancel-'));
    try {
      const existingMp4 = join(dir, 'existing-video.mp4');
      writeFileSync(existingMp4, 'ORIGINAL-USER-MP4-CONTENT');

      const mockChild = createMockChild();
      const mockPort = createMockPort();
      const mockWin = createMockWindow();
      let spawnedOutputArg = '';

      const manager = createExportSessionManager({
        resolveFfmpegPath: () => 'mock-ffmpeg',
        getCapabilities: async () => ({
          preferredEncoder: { encoder: 'libx264', label: 'CPU', isHardware: false },
          availableHardwareEncoders: [],
        }),
        getDefaultExportDir: () => dir,
        createChannel: () => ({ mainPort: mockPort, rendererPort: 'renderer-port' }),
        spawnFfmpeg: (_bin, args) => {
          spawnedOutputArg = args.at(-1) ?? '';
          // 模拟 FFmpeg 已创建临时文件写入半成品
          writeFileSync(spawnedOutputArg, 'HALF-WRITTEN-TEMP');
          return mockChild;
        },
      });

      manager.registerApprovedSavePath(existingMp4);
      const started = await manager.startExportSession(mockWin.adapter, {
        width: 1280,
        height: 720,
        fps: 30,
        durationSec: 1 / 30,
        quality: 'high',
        outputPath: existingMp4,
        audio: { mode: 'none' },
      });

      assert.equal(started.ok, true);
      assert.equal(started.outputPath, existingMp4);
      assert.notEqual(spawnedOutputArg, existingMp4, 'FFmpeg 必须写入任务专用临时文件，而非直接覆写目标路径');
      assert.equal(existsSync(spawnedOutputArg), true);

      await manager.cancelActiveExport();

      assert.equal(existsSync(existingMp4), true, '取消覆盖导出后，原有 MP4 必须保持完好');
      assert.equal(await readFile(existingMp4, 'utf8'), 'ORIGINAL-USER-MP4-CONTENT');
      assert.equal(existsSync(spawnedOutputArg), false, '任务临时文件应被清理');
      assert.equal(mockWin.listeners.size, 0, '取消后必须显式注销窗口 destroyed 监听');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('P1-1：编码成功退出码为 0 后原子替换既有目标 MP4，并清理临时文件与窗口监听', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'prismreel-exp-p1-commit-'));
    try {
      const targetMp4 = join(dir, 'final-video.mp4');
      writeFileSync(targetMp4, 'OLD-VIDEO');

      const mockChild = createMockChild();
      const mockPort = createMockPort();
      const mockWin = createMockWindow();
      let tempOutPath = '';

      const manager = createExportSessionManager({
        resolveFfmpegPath: () => 'mock-ffmpeg',
        getCapabilities: async () => ({
          preferredEncoder: { encoder: 'libx264', label: 'CPU', isHardware: false },
          availableHardwareEncoders: [],
        }),
        getDefaultExportDir: () => dir,
        createChannel: () => ({ mainPort: mockPort, rendererPort: 'renderer-port' }),
        spawnFfmpeg: (_bin, args) => {
          tempOutPath = args.at(-1) ?? '';
          writeFileSync(tempOutPath, 'NEW-ENCODED-MP4-DATA');
          return mockChild;
        },
      });

      manager.registerApprovedSavePath(targetMp4);
      const started = await manager.startExportSession(mockWin.adapter, {
        width: 1280,
        height: 720,
        fps: 30,
        durationSec: 1 / 30,
        quality: 'high',
        outputPath: targetMp4,
        audio: { mode: 'none' },
      });
      assert.equal(started.ok, true);

      mockChild.stdin.resume();
      mockPort.emitIncoming({ type: 'frame', seq: 0, buffer: new ArrayBuffer(1280 * 720 * 4) });
      mockPort.emitIncoming({ type: 'finish' });
      await new Promise((resolve) => mockChild.stdin.once('finish', resolve));
      mockChild.exitCode = 0;
      mockChild.emit('close', 0);

      // 等待异步 rename 收尾与 done 消息发送
      await new Promise((resolve) => setTimeout(resolve, 40));

      assert.equal(await readFile(targetMp4, 'utf8'), 'NEW-ENCODED-MP4-DATA');
      assert.equal(existsSync(tempOutPath), false, '成功替换后不应残留 .tmp.mp4 文件');
      const committingIdx = mockPort.sent.findIndex((item) => item.type === 'committing');
      const doneIdx = mockPort.sent.findIndex((item) => item.type === 'done');
      assert.ok(committingIdx >= 0 && doneIdx > committingIdx, '进入原子替换前应先下发 committing 再下发 done');
      const doneMsg = mockPort.sent[doneIdx];
      assert.ok(doneMsg, '应向渲染端发送 done 消息');
      assert.equal(doneMsg.outputPath, targetMp4);
      assert.equal(doneMsg.fileSizeBytes, 'NEW-ENCODED-MP4-DATA'.length);
      assert.equal(manager.getLastExportedFilePath(), targetMp4);
      assert.equal(manager.isRecentExportedFilePath(targetMp4), true);
      assert.equal(manager.isRecentExportedFilePath(join(dir, 'other-unexported.mp4')), false);
      assert.equal(mockWin.listeners.size, 0, '完成后必须显式注销窗口 destroyed 监听');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('多任务连续导出后保留最近导出白名单，支持对历史完成项逐一打开文件位置并拒绝任意未导出路径', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'prismreel-exp-recent-list-'));
    try {
      const firstMp4 = join(dir, 'clip-1.mp4');
      const secondMp4 = join(dir, 'clip-2.mp4');
      const unexportedMp4 = join(dir, 'arbitrary.mp4');
      writeFileSync(unexportedMp4, 'NOT-EXPORTED');

      const mockWin = createMockWindow();
      const ports = [];
      const children = [];

      const manager = createExportSessionManager({
        resolveFfmpegPath: () => 'mock-ffmpeg',
        getCapabilities: async () => ({
          preferredEncoder: { encoder: 'libx264', label: 'CPU', isHardware: false },
          availableHardwareEncoders: [],
        }),
        getDefaultExportDir: () => dir,
        createChannel: () => {
          const port = createMockPort();
          ports.push(port);
          return { mainPort: port, rendererPort: 'renderer-port' };
        },
        spawnFfmpeg: (_bin, args) => {
          const child = createMockChild();
          children.push(child);
          const tempOut = args.at(-1) ?? '';
          writeFileSync(tempOut, 'ENCODED-MP4');
          return child;
        },
      });

      const runOne = async (targetPath) => {
        manager.registerApprovedSavePath(targetPath);
        const started = await manager.startExportSession(mockWin.adapter, {
          width: 320,
          height: 320,
          fps: 30,
          durationSec: 1 / 30,
          quality: 'high',
          outputPath: targetPath,
          audio: { mode: 'none' },
        });
        assert.equal(started.ok, true);
        const port = ports.at(-1);
        const child = children.at(-1);
        child.stdin.resume();
        port.emitIncoming({ type: 'frame', seq: 0, buffer: new ArrayBuffer(320 * 320 * 4) });
        port.emitIncoming({ type: 'finish' });
        await new Promise((resolve) => child.stdin.once('finish', resolve));
        child.exitCode = 0;
        child.emit('close', 0);
        await new Promise((resolve) => setTimeout(resolve, 40));
      };

      await runOne(firstMp4);
      await runOne(secondMp4);

      assert.equal(manager.getLastExportedFilePath(), secondMp4);
      assert.equal(manager.isRecentExportedFilePath(firstMp4), true, '早先完成的队列任务仍应允许定位文件');
      assert.equal(manager.isRecentExportedFilePath(secondMp4), true, '最新完成的队列任务应允许定位文件');
      assert.equal(manager.isRecentExportedFilePath(unexportedMp4), false, '未由导出服务生成的路径必须被拒绝');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('P1-2：预渲染 WAV 超出体积上限时直接拒绝启动，绝不静默降级为 -an 静音视频', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'prismreel-exp-p1-wavcap-'));
    try {
      const mockWin = createMockWindow();
      let spawnCount = 0;

      const manager = createExportSessionManager({
        resolveFfmpegPath: () => 'mock-ffmpeg',
        getCapabilities: async () => ({
          preferredEncoder: { encoder: 'libx264', label: 'CPU', isHardware: false },
          availableHardwareEncoders: [],
        }),
        getDefaultExportDir: () => dir,
        createChannel: () => ({ mainPort: createMockPort(), rendererPort: 'renderer-port' }),
        spawnFfmpeg: () => {
          spawnCount += 1;
          return createMockChild();
        },
        maxRenderedWavBytes: 1024,
      });

      const res = await manager.startExportSession(mockWin.adapter, {
        width: 1280,
        height: 720,
        fps: 30,
        durationSec: 1 / 30,
        quality: 'high',
        audio: {
          mode: 'rendered-wav',
          wavBytes: new Uint8Array(2048),
        },
      });

      assert.equal(res.ok, false);
      assert.match(res.reason ?? '', /上限/);
      assert.equal(spawnCount, 0, '超限 WAV 绝不能继续启动 FFmpeg 生成静音视频');
      assert.equal(mockWin.listeners.size, 0, '准备态失败必须回收窗口监听与会话锁');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('P2-1：第一个 await 前立即持有会话锁，拦截重叠并发启动，且多次导出零监听残留', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'prismreel-exp-p2-lock-'));
    try {
      const mockWin = createMockWindow();
      let spawnCount = 0;
      let resolveCap;
      const capPromise = new Promise((resolve) => {
        resolveCap = resolve;
      });

      const manager = createExportSessionManager({
        resolveFfmpegPath: () => 'mock-ffmpeg',
        getCapabilities: () => capPromise,
        getDefaultExportDir: () => dir,
        createChannel: () => ({ mainPort: createMockPort(), rendererPort: 'renderer-port' }),
        spawnFfmpeg: () => {
          spawnCount += 1;
          return createMockChild();
        },
      });

      const firstPromise = manager.startExportSession(mockWin.adapter, {
        width: 1280,
        height: 720,
        fps: 30,
        durationSec: 1 / 30,
        quality: 'high',
        audio: { mode: 'none' },
      });

      // 在第一个任务的 getCapabilities() 尚未返回前立刻并发发起第二个导出
      const secondResult = await manager.startExportSession(mockWin.adapter, {
        width: 1280,
        height: 720,
        fps: 30,
        durationSec: 1 / 30,
        quality: 'high',
        audio: { mode: 'none' },
      });

      assert.equal(secondResult.ok, false);
      assert.match(secondResult.reason ?? '', /已有视频正在导出/);

      resolveCap({
        preferredEncoder: { encoder: 'libx264', label: 'CPU', isHardware: false },
        availableHardwareEncoders: [],
      });
      const firstResult = await firstPromise;
      assert.equal(firstResult.ok, true);
      assert.equal(spawnCount, 1);
      assert.equal(mockWin.listeners.size, 1);

      await manager.cancelActiveExport();
      assert.equal(mockWin.listeners.size, 0, '取消后窗口 destroyed 监听数应归零');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('安全边界：拒绝未经系统保存对话框登记的外部任意输出路径与畸形载荷', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'prismreel-exp-sec-'));
    try {
      const mockWin = createMockWindow();
      let spawnCount = 0;

      const manager = createExportSessionManager({
        resolveFfmpegPath: () => 'mock-ffmpeg',
        getCapabilities: async () => ({
          preferredEncoder: { encoder: 'libx264', label: 'CPU', isHardware: false },
          availableHardwareEncoders: [],
        }),
        getDefaultExportDir: () => dir,
        createChannel: () => ({ mainPort: createMockPort(), rendererPort: 'renderer-port' }),
        spawnFfmpeg: () => {
          spawnCount += 1;
          return createMockChild();
        },
      });

      const malformed = await manager.startExportSession(mockWin.adapter, null);
      assert.equal(malformed.ok, false);

      const unsafeFilters = await manager.startExportSession(mockWin.adapter, {
        width: 1280,
        height: 720,
        fps: 30,
        durationSec: 1 / 30,
        quality: 'high',
        audio: { mode: 'rendered-wav', audioFilters: ['volume=1,asendcmd=f=commands.txt'] },
      });
      assert.equal(unsafeFilters.ok, false);
      assert.match(unsafeFilters.reason, /音频滤镜/);

      const invalidWav = await manager.startExportSession(mockWin.adapter, {
        width: 1280,
        height: 720,
        fps: 30,
        durationSec: 1 / 30,
        quality: 'high',
        audio: { mode: 'rendered-wav', wavBytes: new Uint8Array(128) },
      });
      assert.equal(invalidWav.ok, false);
      assert.match(invalidWav.reason ?? '', /WAV/);

      const outsideTarget = join(tmpdir(), 'unapproved-arbitrary-target.mp4');
      const unapproved = await manager.startExportSession(mockWin.adapter, {
        width: 1280,
        height: 720,
        fps: 30,
        durationSec: 1 / 30,
        quality: 'high',
        outputPath: outsideTarget,
        audio: { mode: 'none' },
      });
      assert.equal(unapproved.ok, false);
      assert.match(unapproved.reason ?? '', /未经过|未经/);
      assert.equal(spawnCount, 0);
      assert.equal(mockWin.listeners.size, 0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('导出帧协议边界', () => {
  for (const [name, frames, finish, error] of [
    ['首帧乱序', [1], false, /序号/],
    ['重复帧', [0, 0], false, /序号/],
    ['超出六帧信用窗口', [0, 1, 2, 3, 4, 5, 6], false, /信用窗口/],
    ['未发全帧就请求完成', [0, 1], true, /提前结束/],
    ['编码器自行成功退出', [], false, /提前退出/],
  ]) {
    it(name + '时终止编码并保留原片', async () => {
      const dir = await mkdtemp(join(tmpdir(), 'prismreel-exp-protocol-'));
      try {
        const port = createMockPort();
        const child = createMockChild();
        const outputPath = join(dir, 'original.mp4');
        writeFileSync(outputPath, 'original');
        const manager = createExportSessionManager({
          resolveFfmpegPath: () => 'mock',
          getDefaultExportDir: () => dir,
          createChannel: () => ({ mainPort: port, rendererPort: 'p' }),
          spawnFfmpeg: () => child,
        });
        const started = await manager.startExportSession(createMockWindow().adapter, {
          width: 320,
          height: 320,
          fps: 30,
          durationSec: 1,
          preferHardwareEncoder: false,
          outputPath,
        });
        assert.equal(started.ok, true);
        const buffer = new ArrayBuffer(320 * 320 * 4);
        for (const seq of frames) port.emitIncoming({ type: 'frame', seq, buffer });
        if (finish) port.emitIncoming({ type: 'finish' });
        if (!frames.length) {
          child.exitCode = 0;
          child.emit('close', 0);
        }
        assert.match(port.sent.find((msg) => msg.type === 'error')?.message || '', error);
        await manager.cancelActiveExport();
        assert.equal(manager.hasActiveExport(), false);
        assert.equal(port.isClosed(), true);
        assert.equal(await readFile(outputPath, 'utf8'), 'original');
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    });
  }

  it('原文件混流向 FFmpeg 传入受控音轨的真实路径，拒绝目录外文件和越界链接', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'prismreel-exp-source-'));
    const assetDir = join(dir, 'assets');
    const tracks = join(assetDir, 'tracks');
    const outside = join(dir, 'outside');
    const source = join(assetDir, 'selected', 'track.wav');
    const other = join(outside, 'unselected.wav');
    const child = createMockChild();
    let args;
    const manager = createExportSessionManager({
      resolveFfmpegPath: () => 'mock',
      getDefaultExportDir: () => dir,
      getSourceAssetsRoot: () => assetDir,
      createChannel: () => ({ mainPort: createMockPort(), rendererPort: 'p' }),
      spawnFfmpeg: (_file, options) => {
        args = options;
        return child;
      },
    });
    try {
      await mkdir(tracks, { recursive: true });
      await mkdir(outside);
      writeFileSync(join(tracks, 'track.wav'), 'audio');
      writeFileSync(other, 'audio');
      // 用目录别名稳定复现临时路径与真实路径不同的情况，Windows 联接无需管理员权限。
      const linkType = process.platform === 'win32' ? 'junction' : 'dir';
      await symlink(tracks, join(assetDir, 'selected'), linkType);
      await symlink(outside, join(assetDir, 'escape'), linkType);
      const options = { width: 320, height: 320, fps: 30, durationSec: 1, preferHardwareEncoder: false };
      const start = (sourcePath) =>
        manager.startExportSession(createMockWindow().adapter, {
          ...options,
          audio: { mode: 'source-file', sourcePath },
        });
      for (const path of [other, join(assetDir, 'escape', 'unselected.wav')]) {
        const denied = await start(path);
        assert.equal(denied.ok, false);
        assert.match(denied.reason, /受控/);
        assert.equal(args, undefined);
      }
      assert.equal((await start(source)).ok, true);
      const inputs = args.filter((_, index) => args[index - 1] === '-i');
      assert.deepEqual(inputs, ['pipe:0', await realpath(source)]);
    } finally {
      await manager.cancelActiveExport();
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('P0 收尾保护：校验阶段取消时终止校验、清理临时文件且保留原有成片，绝不发送 done', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'prismreel-exp-verify-cancel-'));
    try {
      const targetMp4 = join(dir, 'existing.mp4');
      writeFileSync(targetMp4, 'KEEP-EXISTING-MP4');

      const mockChild = createMockChild();
      const mockPort = createMockPort();
      const mockWin = createMockWindow();
      let tempOutPath = '';
      let verifyStarted;
      const verifyEntered = new Promise((resolve) => {
        verifyStarted = resolve;
      });
      let verifyAborted = false;

      const manager = createExportSessionManager({
        resolveFfmpegPath: () => 'mock-ffmpeg',
        getCapabilities: async () => ({
          preferredEncoder: { encoder: 'libx264', label: 'CPU', isHardware: false },
          availableHardwareEncoders: [],
        }),
        getDefaultExportDir: () => dir,
        createChannel: () => ({ mainPort: mockPort, rendererPort: 'renderer-port' }),
        spawnFfmpeg: (_bin, args) => {
          tempOutPath = args.at(-1) ?? '';
          writeFileSync(tempOutPath, 'NEW-UNVERIFIED-MP4');
          return mockChild;
        },
        verifyExportedFile: ({ signal }) =>
          new Promise((resolve) => {
            verifyStarted();
            signal.addEventListener(
              'abort',
              () => {
                verifyAborted = true;
                resolve({ ok: false, reason: '导出校验已取消。' });
              },
              { once: true }
            );
          }),
      });

      manager.registerApprovedSavePath(targetMp4);
      const started = await manager.startExportSession(mockWin.adapter, {
        width: 320,
        height: 320,
        fps: 30,
        durationSec: 1 / 30,
        quality: 'high',
        outputPath: targetMp4,
        audio: { mode: 'none' },
      });
      assert.equal(started.ok, true);

      mockChild.stdin.resume();
      mockPort.emitIncoming({ type: 'frame', seq: 0, buffer: new ArrayBuffer(320 * 320 * 4) });
      mockPort.emitIncoming({ type: 'finish' });
      await new Promise((resolve) => mockChild.stdin.once('finish', resolve));
      mockChild.exitCode = 0;
      mockChild.emit('close', 0);

      await verifyEntered;
      await manager.cancelActiveExport();

      assert.equal(verifyAborted, true, '校验期间取消必须向校验子进程发出 abort 信号');
      assert.equal(await readFile(targetMp4, 'utf8'), 'KEEP-EXISTING-MP4', '取消后原有成片必须保持不变');
      assert.equal(existsSync(tempOutPath), false, '临时成片必须被清理');
      assert.equal(
        mockPort.sent.some((msg) => msg.type === 'done'),
        false,
        '校验期间取消绝不能发送 done'
      );
      assert.equal(
        mockPort.sent.some((msg) => msg.type === 'canceled'),
        true,
        '校验期间取消应向渲染端显式下发 canceled 终态'
      );
      assert.equal(mockWin.listeners.size, 0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('P0 音轨防假成功：FFmpeg 退出码为 0 但双流校验报缺音轨时拒绝提交并保留原有成片', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'prismreel-exp-missing-audio-'));
    try {
      const targetMp4 = join(dir, 'with-audio.mp4');
      writeFileSync(targetMp4, 'OLD-GOOD-MP4');

      const mockChild = createMockChild();
      const mockPort = createMockPort();
      const mockWin = createMockWindow();
      let tempOutPath = '';

      const manager = createExportSessionManager({
        resolveFfmpegPath: () => 'mock-ffmpeg',
        getCapabilities: async () => ({
          preferredEncoder: { encoder: 'libx264', label: 'CPU', isHardware: false },
          availableHardwareEncoders: [],
        }),
        getDefaultExportDir: () => dir,
        createChannel: () => ({ mainPort: mockPort, rendererPort: 'renderer-port' }),
        spawnFfmpeg: (_bin, args) => {
          tempOutPath = args.at(-1) ?? '';
          writeFileSync(tempOutPath, 'MISSING-AUDIO-MP4');
          return mockChild;
        },
        verifyExportedFile: async () => ({ ok: false, reason: '成片校验失败：导出的 MP4 缺少有效音轨。' }),
      });

      manager.registerApprovedSavePath(targetMp4);
      const started = await manager.startExportSession(mockWin.adapter, {
        width: 320,
        height: 320,
        fps: 30,
        durationSec: 1 / 30,
        quality: 'high',
        outputPath: targetMp4,
        audio: { mode: 'none' },
      });
      assert.equal(started.ok, true);

      mockChild.stdin.resume();
      mockPort.emitIncoming({ type: 'frame', seq: 0, buffer: new ArrayBuffer(320 * 320 * 4) });
      mockPort.emitIncoming({ type: 'finish' });
      await new Promise((resolve) => mockChild.stdin.once('finish', resolve));
      mockChild.exitCode = 0;
      mockChild.emit('close', 0);

      await new Promise((resolve) => setTimeout(resolve, 40));

      assert.equal(await readFile(targetMp4, 'utf8'), 'OLD-GOOD-MP4', '校验失败不得覆盖既有成片');
      assert.equal(existsSync(tempOutPath), false, '校验失败的临时成片必须清理');
      assert.equal(
        mockPort.sent.some((msg) => msg.type === 'done'),
        false
      );
      assert.match(mockPort.sent.find((msg) => msg.type === 'error')?.message || '', /缺少有效音轨/);
      assert.equal(manager.hasActiveExport(), false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('WebCodecs 压缩帧协议：接收独立 avcC 配置与变长压缩帧，增量落盘后无损混流并完成原子提交', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'prismreel-exp-webcodecs-'));
    try {
      const targetMp4 = join(dir, 'webcodecs-out.mp4');
      const mockPort = createMockPort();
      const mockWin = createMockWindow();
      let muxInputVideo = '';
      let muxOutput = '';
      const avcConfig = Uint8Array.from([
        0x01, 0x64, 0x00, 0x2a, 0xff, 0xe1, 0x00, 0x04, 0x67, 0x64, 0x00, 0x2a, 0x01, 0x00, 0x04, 0x68, 0xee, 0x3c,
        0x80,
      ]);

      const manager = createExportSessionManager({
        resolveFfmpegPath: () => 'mock-ffmpeg',
        getCapabilities: async () => ({
          preferredEncoder: { encoder: 'libx264', label: 'CPU', isHardware: false },
          availableHardwareEncoders: [],
        }),
        getDefaultExportDir: () => dir,
        createChannel: () => ({ mainPort: mockPort, rendererPort: 'renderer-port' }),
        spawnFfmpeg: (_bin, args) => {
          const iIdx = args.indexOf('-i');
          muxInputVideo = args[iIdx + 1] ?? '';
          muxOutput = args.at(-1) ?? '';
          assert.equal(existsSync(muxInputVideo), true, '混流启动前临时纯视频 MP4 必须已写入落盘');
          writeFileSync(muxOutput, 'MUXED-WEBCODECS-MP4');
          const child = createMockChild();
          setImmediate(() => {
            child.exitCode = 0;
            child.emit('close', 0);
          });
          return child;
        },
        verifyExportedFile: async ({ filePath }) => {
          assert.equal(filePath, muxOutput);
          return { ok: true };
        },
      });

      manager.registerApprovedSavePath(targetMp4);
      const started = await manager.startExportSession(mockWin.adapter, {
        width: 1920,
        height: 1080,
        fps: 60,
        durationSec: 2 / 60,
        quality: 'high',
        videoStreamMode: 'webcodecs-h264',
        outputPath: targetMp4,
        audio: { mode: 'none' },
      });
      assert.equal(started.ok, true);
      assert.equal(started.encoder?.encoder, 'webcodecs_h264');

      mockPort.emitIncoming({
        type: 'video-config',
        description: avcConfig.buffer,
        codec: 'avc1.64002a',
        width: 1920,
        height: 1080,
        fps: 60,
      });
      mockPort.emitIncoming({
        type: 'encoded-chunk',
        seq: 0,
        timestampUs: 0,
        durationUs: 16_667,
        isKey: true,
        buffer: Uint8Array.from([0, 0, 0, 4, 0x65, 1, 2, 3]).buffer,
      });
      mockPort.emitIncoming({
        type: 'encoded-chunk',
        seq: 1,
        timestampUs: 16_667,
        durationUs: 16_667,
        isKey: false,
        buffer: Uint8Array.from([0, 0, 0, 3, 0x41, 4, 5]).buffer,
      });
      mockPort.emitIncoming({ type: 'finish' });

      // 收尾包含增量写入、混流与原子提交，按终态轮询避免固定等待在慢盘上抖动。
      const deadline = Date.now() + 5_000;
      while (Date.now() < deadline) {
        if (mockPort.sent.some((msg) => msg.type === 'done' || msg.type === 'error')) break;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }

      const acks = mockPort.sent.filter((msg) => msg.type === 'ack');
      assert.equal(acks.length, 2);
      assert.equal(acks[0].bytesAcked, 8);
      assert.equal(acks[1].bytesAcked, 7);
      const doneMsg = mockPort.sent.find((msg) => msg.type === 'done');
      assert.ok(doneMsg, '应完成混流校验并下发 done');
      assert.equal(await readFile(targetMp4, 'utf8'), 'MUXED-WEBCODECS-MP4');
      assert.equal(existsSync(muxInputVideo), false, '临时纯视频 MP4 必须在提交后清理');
      assert.equal(mockWin.listeners.size, 0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
