import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { globSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '../../../..');
const require = createRequire(import.meta.url);

const resolveFfmpegBinary = () => {
  const output =
    process.platform === 'win32'
      ? 'win*-unpacked/resources/'
      : process.platform === 'darwin'
        ? 'mac*/*.app/Contents/Resources/'
        : 'linux*-unpacked/resources/';
  const matches = globSync(
    output +
      'app.asar.unpacked/node_modules/ffmpeg-static/' +
      (process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'),
    { cwd: join(root, 'release') }
  );
  if (matches.length === 1) return join(root, 'release', matches[0]);
  const mainRequire = createRequire(join(root, 'apps/main/package.json'));
  const devBin = mainRequire('ffmpeg-static');
  assert.ok(typeof devBin === 'string' && devBin.length > 0, '找不到 FFmpeg 二进制');
  return devBin;
};

const measureEbur128 = (binary, audioPath) => {
  const res = spawnSync(
    binary,
    ['-hide_banner', '-nostats', '-i', audioPath, '-filter_complex', 'ebur128=peak=true', '-f', 'null', '-'],
    { windowsHide: true, encoding: 'utf8' }
  );
  const stderr = res.stderr || '';
  const summaryIdx = stderr.lastIndexOf('Summary:');
  const summary = summaryIdx >= 0 ? stderr.slice(summaryIdx) : stderr;
  const matchNum = (pattern, text) => {
    const m = pattern.exec(text);
    return m ? Number(m[1]) : null;
  };
  let shortTermMax = null;
  for (const m of stderr.matchAll(/\bS:\s*(-?\d+(?:\.\d+)?)\b/g)) {
    const val = Number(m[1]);
    if (Number.isFinite(val) && val > -110) {
      shortTermMax = shortTermMax === null ? val : Math.max(shortTermMax, val);
    }
  }
  return {
    integratedLufs: matchNum(/I:\s*(-?\d+(?:\.\d+)?)\s*LUFS/, summary),
    lraLu: matchNum(/LRA:\s*(-?\d+(?:\.\d+)?)\s*LU/, summary),
    truePeakDbtp: matchNum(/Peak:\s*(-?\d+(?:\.\d+)?)\s*dBFS/, summary),
    shortTermMaxLufs: shortTermMax,
  };
};

const decodeStereoFloat32 = (binary, audioPath, targetRate) => {
  const args = ['-v', 'error', '-i', audioPath];
  if (targetRate) args.push('-ar', String(targetRate));
  args.push('-ac', '2', '-f', 'f32le', '-');
  const raw = execFileSync(binary, args, { windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  const floats = new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.byteLength / 4));
  const frames = Math.floor(floats.length / 2);
  let sumL = 0;
  let sumR = 0;
  let sumM = 0;
  let sumLR = 0;
  let peak = 0;
  let clipCount = 0;
  for (let i = 0; i < frames; i += 1) {
    const l = floats[i * 2];
    const r = floats[i * 2 + 1];
    sumL += l * l;
    sumR += r * r;
    const m = 0.5 * (l + r);
    sumM += m * m;
    sumLR += l * r;
    const ap = Math.max(Math.abs(l), Math.abs(r));
    if (ap > peak) peak = ap;
    if (ap >= 0.9999) clipCount += 1;
  }
  const toDb = (val) => (val > 1e-12 ? 20 * Math.log10(val) : -120);
  const rmsL = frames ? Math.sqrt(sumL / frames) : 0;
  const rmsR = frames ? Math.sqrt(sumR / frames) : 0;
  const rmsAvg = Math.sqrt(0.5 * (rmsL * rmsL + rmsR * rmsR));
  const rmsMono = frames ? Math.sqrt(sumM / frames) : 0;
  const denom = Math.sqrt(sumL * sumR);
  const correlation = denom > 1e-12 ? sumLR / denom : 0;
  return {
    floats,
    frames,
    rmsLDbfs: Number(toDb(rmsL).toFixed(2)),
    rmsRDbfs: Number(toDb(rmsR).toFixed(2)),
    peakDbfs: Number(toDb(peak).toFixed(2)),
    crestDb: Number((toDb(peak) - toDb(rmsAvg)).toFixed(2)),
    monoDropDb: Number((toDb(rmsMono) - toDb(rmsAvg)).toFixed(2)),
    correlation: Number(correlation.toFixed(3)),
    clipCount,
  };
};

const computeMaxAbsDiff = (a, b) => {
  const n = Math.min(a.length, b.length);
  let maxDiff = 0;
  let sumSq = 0;
  for (let i = 0; i < n; i += 1) {
    const d = Math.abs(a[i] - b[i]);
    if (d > maxDiff) maxDiff = d;
    sumSq += d * d;
  }
  const rmsDiff = n ? Math.sqrt(sumSq / n) : 0;
  return {
    maxAbs: Number(maxDiff.toFixed(6)),
    rmsDiffDb: rmsDiff > 1e-12 ? Number((20 * Math.log10(rmsDiff)).toFixed(2)) : -120,
  };
};

const transcodeAacAndMeasure = (binary, wavPath, outDir, tag, sampleRate, bitrate) => {
  const mp4Path = join(outDir, `${tag}.m4a`);
  execFileSync(
    binary,
    ['-y', '-v', 'error', '-i', wavPath, '-c:a', 'aac', '-b:a', bitrate, '-ar', String(sampleRate), '-ac', '2', mp4Path],
    { windowsHide: true }
  );
  const ebu = measureEbur128(binary, mp4Path);
  const pcm = decodeStereoFloat32(binary, mp4Path);
  return { ebu, pcm };
};

if (!process.versions.electron) {
  const cache = join(root, '.cache');
  mkdirSync(cache, { recursive: true });
  const work = mkdtempSync(join(cache, 'music-audio-audit-'));
  try {
    const preloadRequire = createRequire(join(root, 'packages/preload/package.json'));
    await preloadRequire('esbuild').build({
      entryPoints: [join(root, 'apps/renderer/tests/smoke/music-audio-audit.ts')],
      outfile: join(work, 'audit.js'),
      bundle: true,
      format: 'iife',
      globalName: 'musicAudioAudit',
      platform: 'browser',
    });
    writeFileSync(join(work, 'index.html'), '<!doctype html><meta charset="utf-8"><script src="./audit.js"></script>');
    const binary = resolveFfmpegBinary();
    const extraArgs = process.argv.slice(2);
    const result = spawnSync(require('electron'), [import.meta.filename, work, binary, ...extraArgs], {
      windowsHide: true,
      env: { ...process.env, TMP: work, TEMP: work, TMPDIR: work },
      timeout: 120_000,
      stdio: 'inherit',
    });
    if (result.error) throw result.error;
    assert.equal(result.status, 0);
  } finally {
    rmSync(work, { recursive: true, force: true, maxRetries: 6, retryDelay: 150 });
  }
} else {
  const { app, BrowserWindow } = await import('electron');
  const [, , work, binary, ...restArgs] = process.argv;
  const reportArgIdx = restArgs.indexOf('--report');
  const reportPath = reportArgIdx >= 0 ? restArgs[reportArgIdx + 1] : null;
  app.setPath('userData', join(work, 'profile'));

  app
    .whenReady()
    .then(async () => {
      try {
        const win = new BrowserWindow({
          show: false,
          webPreferences: {
            sandbox: true,
            contextIsolation: true,
            backgroundThrottling: false,
          },
        });
        await win.loadFile(join(work, 'index.html'));
        const output = await win.webContents.executeJavaScript('musicAudioAudit.runBaseline()');
        const ffmpegVersion = execFileSync(binary, ['-version'], { windowsHide: true, encoding: 'utf8' })
          .split(/\r?\n/)[0]
          .trim();

        const rows = [];
        const rawPcmBySample = new Map();
        const wavPaths = new Map();

        for (const item of output.cases) {
          const wavPath = join(work, `${item.sampleId}__${item.caseId}.wav`);
          writeFileSync(wavPath, Buffer.from(item.wavBase64, 'base64'));
          wavPaths.set(`${item.sampleId}::${item.caseId}`, wavPath);
          const ebu = measureEbur128(binary, wavPath);
          const pcm = decodeStereoFloat32(binary, wavPath);
          if (item.caseId === 'raw-source') {
            rawPcmBySample.set(item.sampleId, { floats: pcm.floats, sampleRate: item.sampleRate });
          }
          let diff = null;
          const rawRef = rawPcmBySample.get(item.sampleId);
          if (rawRef && item.caseId !== 'raw-source' && rawRef.sampleRate === item.sampleRate && !item.caseId.includes('trim')) {
            diff = computeMaxAbsDiff(rawRef.floats, pcm.floats);
          }
          rows.push({
            sampleId: item.sampleId,
            caseId: item.caseId,
            sampleRate: item.sampleRate,
            integratedLufs: ebu.integratedLufs,
            shortTermMaxLufs: ebu.shortTermMaxLufs,
            lraLu: ebu.lraLu,
            truePeakDbtp: ebu.truePeakDbtp,
            rmsLDbfs: pcm.rmsLDbfs,
            rmsRDbfs: pcm.rmsRDbfs,
            crestDb: pcm.crestDb,
            correlation: pcm.correlation,
            monoDropDb: pcm.monoDropDb,
            clipCount: pcm.clipCount,
            diff,
          });
        }

        // 附加 AAC 编码对照（现行 44.1k/192k vs 候选 48k/320k）
        const aacRows = [];
        for (const key of ['master-loud-48k::raw-source', 'master-loud-48k::offline-off-nofade', 'master-loud-48k::offline-8d-nofade']) {
          const wavPath = wavPaths.get(key);
          if (!wavPath) continue;
          const [sampleId, caseId] = key.split('::');
          for (const [label, sr, br] of [
            ['aac-192k-44.1k', 44_100, '192k'],
            ['aac-320k-48k', 48_000, '320k'],
          ]) {
            const { ebu, pcm } = transcodeAacAndMeasure(binary, wavPath, work, `${sampleId}_${caseId}_${label}`, sr, br);
            aacRows.push({
              sampleId,
              caseId: `${caseId} -> ${label}`,
              sampleRate: sr,
              integratedLufs: ebu.integratedLufs,
              shortTermMaxLufs: ebu.shortTermMaxLufs,
              lraLu: ebu.lraLu,
              truePeakDbtp: ebu.truePeakDbtp,
              rmsLDbfs: pcm.rmsLDbfs,
              rmsRDbfs: pcm.rmsRDbfs,
              crestDb: pcm.crestDb,
              correlation: pcm.correlation,
              monoDropDb: pcm.monoDropDb,
              clipCount: pcm.clipCount,
              diff: null,
            });
          }
        }

        const fmt = (v) => (v === null || v === undefined ? '未测' : String(v));
        const lines = [
          `# PrismReel A0 音质基线实测报告`,
          ``,
          `- 日期：${new Date().toISOString()}`,
          `- 平台：${process.platform} ${process.arch} · Electron ${process.versions.electron} · Chromium ${process.versions.chrome}`,
          `- FFmpeg：${ffmpegVersion}`,
          `- 实时 AudioContext 默认采样率：${output.deviceSampleRate} Hz`,
          ``,
          `## 1. Web Audio 处理图与离线渲染实测`,
          ``,
          `| 样本 | 路径 | 采样率 | 整体 LUFS | 短时 Max | LRA | True Peak (dBTP) | RMS L/R (dBFS) | 峰均比 (dB) | 相关性 | 单声道跌落 (dB) | 削波数 | 相对原曲最大残差 |`,
          `| :--- | :--- | ---: | ---: | ---: | ---: | ---: | :---: | ---: | ---: | ---: | ---: | ---: |`,
        ];

        for (const r of [...rows, ...aacRows]) {
          const diffStr = r.diff ? `${r.diff.maxAbs} (${r.diff.rmsDiffDb} dB)` : '-';
          lines.push(
            `| ${r.sampleId} | ${r.caseId} | ${r.sampleRate} | ${fmt(r.integratedLufs)} | ${fmt(r.shortTermMaxLufs)} | ${fmt(r.lraLu)} | ${fmt(r.truePeakDbtp)} | ${r.rmsLDbfs} / ${r.rmsRDbfs} | ${r.crestDb} | ${r.correlation} | ${r.monoDropDb} | ${r.clipCount} | ${diffStr} |`
          );
        }

        const markdown = lines.join('\n') + '\n';
        console.log(markdown);
        if (reportPath) {
          writeFileSync(resolve(root, reportPath), markdown, 'utf8');
        }
        app.exit(0);
      } catch (error) {
        console.error(error);
        app.exit(1);
      }
    })
    .catch((error) => {
      console.error(error);
      app.exit(1);
    });
}
