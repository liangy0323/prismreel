import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, writeFileSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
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
        quality: 'high',
        outputPath: targetMp4,
        audio: { mode: 'none' },
      });
      assert.equal(started.ok, true);

      mockChild.exitCode = 0;
      mockChild.emit('close', 0);

      // 等待异步 rename 收尾与 done 消息发送
      await new Promise((resolve) => setTimeout(resolve, 40));

      assert.equal(await readFile(targetMp4, 'utf8'), 'NEW-ENCODED-MP4-DATA');
      assert.equal(existsSync(tempOutPath), false, '成功替换后不应残留 .tmp.mp4 文件');
      const doneMsg = mockPort.sent.find((item) => item.type === 'done');
      assert.ok(doneMsg, '应向渲染端发送 done 消息');
      assert.equal(doneMsg.outputPath, targetMp4);
      assert.equal(doneMsg.fileSizeBytes, 'NEW-ENCODED-MP4-DATA'.length);
      assert.equal(manager.getLastExportedFilePath(), targetMp4);
      assert.equal(mockWin.listeners.size, 0, '完成后必须显式注销窗口 destroyed 监听');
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
        quality: 'high',
        audio: { mode: 'none' },
      });

      // 在第一个任务的 getCapabilities() 尚未返回前立刻并发发起第二个导出
      const secondResult = await manager.startExportSession(mockWin.adapter, {
        width: 1280,
        height: 720,
        fps: 30,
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
        quality: 'high',
        audio: { mode: 'rendered-wav', audioFilters: ['volume=1,asendcmd=f=commands.txt'] },
      });
      assert.equal(unsafeFilters.ok, false);
      assert.match(unsafeFilters.reason, /音频滤镜/);

      const outsideTarget = join(tmpdir(), 'unapproved-arbitrary-target.mp4');
      const unapproved = await manager.startExportSession(mockWin.adapter, {
        width: 1280,
        height: 720,
        fps: 30,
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
