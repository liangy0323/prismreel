import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';

const require = createRequire(import.meta.url);
const {
  buildTemplateAssetOwnerId,
  stripLocalPathsFromText,
} = require('../../dist/studios/music-visual/asset-manifest.js');
const { createProjectImageAssetStore } = require('../../dist/studios/music-visual/asset-store.js');

/**
 * 构造最小合法 PNG 字节头（通过魔数嗅探）
 */
const SAMPLE_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

describe('项目受控图片资产存储与路径清洗（music-asset-store）', () => {
  it('能剥离含引号、空格与中文的本地文件路径，避免截断路径污染项目标题', () => {
    assert.equal(
      stripLocalPathsFromText('"D:\\assets\\hanfu-bridal-portrait-8k.png"\n用这个图片做背景'),
      '用这个图片做背景'
    );
    assert.equal(stripLocalPathsFromText('"D:\\我的图片\\汉服 新娘 8k.png"'), '');
    assert.equal(stripLocalPathsFromText('使用 /Users/demo/cover.png 做柔和暗场背景'), '使用 做柔和暗场背景');
  });

  it('支持经 sourcePath 与 bytes 导入受控图片资产、读写一致性校验并在删项目时清理目录', async () => {
    const workDir = await mkdtemp(join(tmpdir(), 'prismreel-asset-test-'));
    try {
      const assetsRoot = join(workDir, 'assets');
      const sourcePng = join(workDir, '汉服 新娘 8k.png');
      await writeFile(sourcePng, SAMPLE_PNG_BYTES);

      const store = createProjectImageAssetStore({
        getAssetsRootDir: () => assetsRoot,
        decodeAndNormalizeImage: (bytes, mimeType) => ({
          bytes,
          mimeType,
          width: 2560,
          height: 1440,
        }),
      });

      const imported = await store.importImageAsset({
        projectId: 'proj-alpha-01',
        sourcePath: `"${sourcePng}"`,
      });
      assert.ok(imported.assetId.startsWith('img-'));
      assert.equal(imported.fileName, '汉服 新娘 8k.png');
      assert.equal(imported.width, 2560);
      assert.equal(imported.height, 1440);
      assert.equal(imported.mimeType, 'image/png');

      const readBack = await store.readImageAsset({
        projectId: 'proj-alpha-01',
        assetId: imported.assetId,
      });
      assert.equal(readBack.assetId, imported.assetId);
      assert.deepEqual(Array.from(readBack.data), Array.from(SAMPLE_PNG_BYTES));

      const listed = await store.listImageAssets('proj-alpha-01');
      assert.equal(listed.length, 1);
      assert.equal(listed[0].assetId, imported.assetId);

      // 二进制直接导入链路
      const importedBytes = await store.importImageAsset({
        projectId: 'proj-alpha-01',
        bytes: SAMPLE_PNG_BYTES,
        fileName: 'pasted-cover.png',
      });
      assert.equal((await store.listImageAssets('proj-alpha-01')).length, 2);
      assert.equal(importedBytes.fileName, 'pasted-cover.png');

      // 删除项目时清理全部磁盘资产
      await store.cleanupProjectAssets('proj-alpha-01');
      assert.equal((await store.listImageAssets('proj-alpha-01')).length, 0);
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  });

  it('严格拦截不存在文件、假后缀非位图、非法格式与越权目录穿越 ID', async () => {
    const workDir = await mkdtemp(join(tmpdir(), 'prismreel-asset-guard-'));
    try {
      const assetsRoot = join(workDir, 'assets');
      const fakePng = join(workDir, 'fake.png');
      await writeFile(fakePng, Buffer.from('<svg></svg>', 'utf8'));
      const svgFile = join(workDir, 'vector.svg');
      await writeFile(svgFile, Buffer.from('<svg></svg>', 'utf8'));

      const store = createProjectImageAssetStore({
        getAssetsRootDir: () => assetsRoot,
        decodeAndNormalizeImage: (bytes, mimeType) => ({ bytes, mimeType, width: 100, height: 100 }),
      });

      await assert.rejects(
        () => store.importImageAsset({ projectId: 'proj-guard-1', sourcePath: join(workDir, 'missing.png') }),
        /不存在/
      );
      await assert.rejects(
        () => store.importImageAsset({ projectId: 'proj-guard-1', sourcePath: svgFile }),
        /暂不支持/
      );
      await assert.rejects(
        () => store.importImageAsset({ projectId: 'proj-guard-1', sourcePath: fakePng }),
        /不是有效的 PNG/
      );
      await assert.rejects(() => store.readImageAsset({ projectId: '../escape', assetId: 'img-12345678' }), /非法字符/);
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  });

  it('P2 并发安全：同一项目并行导入 6 张图片时串行更新清单，全部条目均保留且字节读回一致', async () => {
    const workDir = await mkdtemp(join(tmpdir(), 'prismreel-asset-concurrent-'));
    try {
      const assetsRoot = join(workDir, 'assets');
      const store = createProjectImageAssetStore({
        getAssetsRootDir: () => assetsRoot,
        decodeAndNormalizeImage: (bytes, mimeType) => ({
          bytes,
          mimeType,
          width: 1280,
          height: 720,
        }),
      });

      const payloads = Array.from({ length: 6 }, (_, index) => {
        const bytes = new Uint8Array(SAMPLE_PNG_BYTES.length + 1);
        bytes.set(SAMPLE_PNG_BYTES, 0);
        bytes[SAMPLE_PNG_BYTES.length] = index + 1;
        return { bytes, fileName: `frame-${index + 1}.png` };
      });

      const results = await Promise.all(
        payloads.map((item) =>
          store.importImageAsset({
            projectId: 'proj-concurrent-01',
            bytes: item.bytes,
            fileName: item.fileName,
          })
        )
      );

      assert.equal(results.length, 6);
      const uniqueIds = new Set(results.map((item) => item.assetId));
      assert.equal(uniqueIds.size, 6);

      const listed = await store.listImageAssets('proj-concurrent-01');
      assert.equal(listed.length, 6);

      for (let i = 0; i < results.length; i += 1) {
        const readBack = await store.readImageAsset({
          projectId: 'proj-concurrent-01',
          assetId: results[i].assetId,
        });
        assert.deepEqual(Array.from(readBack.data), Array.from(payloads[i].bytes));
      }
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  });

  it('P2 故障隔离：模拟 manifest.json 写入失败时自动清理本次孤立图片文件，且既有清单与资产仍可读', async () => {
    const workDir = await mkdtemp(join(tmpdir(), 'prismreel-asset-fail-'));
    try {
      const assetsRoot = join(workDir, 'assets');
      const healthyStore = createProjectImageAssetStore({
        getAssetsRootDir: () => assetsRoot,
        decodeAndNormalizeImage: (bytes, mimeType) => ({
          bytes,
          mimeType,
          width: 1920,
          height: 1080,
        }),
      });

      const existing = await healthyStore.importImageAsset({
        projectId: 'proj-rollback-01',
        bytes: SAMPLE_PNG_BYTES,
        fileName: 'existing-a.png',
      });

      const projectDir = join(assetsRoot, 'proj-rollback-01');
      const filesBeforeFailure = (await readdir(projectDir)).sort();

      const failingStore = createProjectImageAssetStore({
        getAssetsRootDir: () => assetsRoot,
        decodeAndNormalizeImage: (bytes, mimeType) => ({
          bytes,
          mimeType,
          width: 1920,
          height: 1080,
        }),
        writeManifest: async () => {
          throw new Error('simulated disk full on manifest replace');
        },
      });

      await assert.rejects(
        () =>
          failingStore.importImageAsset({
            projectId: 'proj-rollback-01',
            bytes: SAMPLE_PNG_BYTES,
            fileName: 'failed-b.png',
          }),
        /保存图片资产清单失败/
      );

      // 本次写入失败产生的新图片文件必须已被清理，不留孤立垃圾文件。
      const filesAfterFailure = (await readdir(projectDir)).sort();
      assert.deepEqual(filesAfterFailure, filesBeforeFailure);

      // 既有清单与旧资产依然完整可读。
      const listed = await healthyStore.listImageAssets('proj-rollback-01');
      assert.equal(listed.length, 1);
      assert.equal(listed[0].assetId, existing.assetId);

      const readBack = await healthyStore.readImageAsset({
        projectId: 'proj-rollback-01',
        assetId: existing.assetId,
      });
      assert.deepEqual(Array.from(readBack.data), Array.from(SAMPLE_PNG_BYTES));
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  });

  it('P1 模板独立归属：源项目图片复制到模板目录并删除源项目后，仍可从模板新建项目并读回原图', async () => {
    const workDir = await mkdtemp(join(tmpdir(), 'prismreel-asset-template-'));
    try {
      const assetsRoot = join(workDir, 'assets');
      const store = createProjectImageAssetStore({
        getAssetsRootDir: () => assetsRoot,
        decodeAndNormalizeImage: (bytes, mimeType) => ({
          bytes,
          mimeType,
          width: 2560,
          height: 1440,
        }),
      });

      const imageBytes = new Uint8Array([...SAMPLE_PNG_BYTES, 0xaa, 0xbb, 0xcc]);
      const sourceAsset = await store.importImageAsset({
        projectId: 'proj-origin-01',
        bytes: imageBytes,
        fileName: 'hanfu-template-bg.png',
      });

      // 1. 保存模板时将图片复制到模板专属归属目录
      const templateOwnerId = buildTemplateAssetOwnerId('tpl-hanfu-01');
      const templateAsset = await store.copyImageAsset({
        fromOwnerId: 'proj-origin-01',
        assetId: sourceAsset.assetId,
        toOwnerId: templateOwnerId,
      });
      assert.notEqual(templateAsset.assetId, sourceAsset.assetId);
      assert.equal(templateAsset.fileName, 'hanfu-template-bg.png');

      // 2. 永久删除源项目目录，确认模板图片不受影响
      await store.cleanupProjectAssets('proj-origin-01');
      assert.equal((await store.listImageAssets('proj-origin-01')).length, 0);

      // 3. 从模板建新项目时复制模板图片到新项目并重绑
      const newProjectAsset = await store.copyImageAsset({
        fromOwnerId: templateOwnerId,
        assetId: templateAsset.assetId,
        toOwnerId: 'proj-cloned-02',
      });
      const readNew = await store.readImageAsset({
        projectId: 'proj-cloned-02',
        assetId: newProjectAsset.assetId,
      });
      assert.deepEqual(Array.from(readNew.data), Array.from(imageBytes));

      // 4. 删除模板目录后，新项目依然独立持有该图片，且从已删模板再次复制会明确失败
      await store.cleanupProjectAssets(templateOwnerId);
      const readNewAgain = await store.readImageAsset({
        projectId: 'proj-cloned-02',
        assetId: newProjectAsset.assetId,
      });
      assert.deepEqual(Array.from(readNewAgain.data), Array.from(imageBytes));

      await assert.rejects(
        () =>
          store.copyImageAsset({
            fromOwnerId: templateOwnerId,
            assetId: templateAsset.assetId,
            toOwnerId: 'proj-cloned-03',
          }),
        /未找到/
      );
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  });

  it('P2 署名元数据持久化：开源 CC 图片导入、列出、读回与跨模板复制均完整保留图源、作者、许可与原始页面', async () => {
    const workDir = await mkdtemp(join(tmpdir(), 'prismreel-asset-credit-'));
    try {
      const assetsRoot = join(workDir, 'assets');
      const store = createProjectImageAssetStore({
        getAssetsRootDir: () => assetsRoot,
        decodeAndNormalizeImage: (bytes, mimeType) => ({
          bytes,
          mimeType,
          width: 1280,
          height: 720,
        }),
      });

      const attribution = {
        source: 'wikimedia',
        title: 'Chicago Rain Night',
        creator: 'Daniel Powell',
        license: 'CC BY-SA 4.0',
        sourcePageUrl: 'https://commons.wikimedia.org/wiki/File:Chicago_Rain_Night.jpg',
      };

      const imported = await store.importImageAsset({
        projectId: 'proj-credit-01',
        bytes: SAMPLE_PNG_BYTES,
        fileName: 'chicago-rain.png',
        attribution,
      });
      assert.deepEqual(imported.attribution, attribution);

      // 重开项目重新 list 与 read 时署名完整可读
      const listed = await store.listImageAssets('proj-credit-01');
      assert.equal(listed.length, 1);
      assert.deepEqual(listed[0].attribution, attribution);

      const readBack = await store.readImageAsset({
        projectId: 'proj-credit-01',
        assetId: imported.assetId,
      });
      assert.deepEqual(readBack.attribution, attribution);

      // 复制到模板目录再复制到新项目后署名依然保留
      const copied = await store.copyImageAsset({
        fromOwnerId: 'proj-credit-01',
        assetId: imported.assetId,
        toOwnerId: buildTemplateAssetOwnerId('tpl-credit-01'),
      });
      assert.deepEqual(copied.attribution, attribution);
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  });
});

it('大像素素材等比缩放并保留小尺寸原图', () => {
  const { normalizedDimensions } = require('../../dist/studios/music-visual/asset-manifest.js');
  assert.deepEqual(normalizedDimensions(6000, 4000), { width: 2560, height: 1707 });
  assert.deepEqual(normalizedDimensions(120, 60), { width: 120, height: 60 });
});
it('清理总是等待正在导入的同归属素材，独立归属可并发读取', async () => {
  const { withOwnerAssets } = require('../../dist/studios/music-visual/asset-owner-queue.js');
  const events = [];
  let release;
  const block = new Promise((resolve) => {
    release = resolve;
  });
  const importing = withOwnerAssets('p-first', async () => {
    events.push('import');
    await block;
  });
  const cleanup = withOwnerAssets('p-first', async () => {
    events.push('delete');
  });
  await withOwnerAssets('p-other', async () => {
    events.push('other');
  });
  release();
  await Promise.all([importing, cleanup]);
  assert.deepEqual(events, ['import', 'other', 'delete']);
});
