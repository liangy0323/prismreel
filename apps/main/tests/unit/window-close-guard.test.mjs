import assert from 'node:assert/strict';
import { it } from 'node:test';
import { createRequire } from 'node:module';

const { buildNativeCloseGuardCopy, isWindowCloseGuardReason, resolveWindowCloseGuard } = createRequire(import.meta.url)(
  '../../dist/utils/index.js'
);

it('校验窗口关闭保护原因，主进程活跃导出优先于渲染进程状态', () => {
  assert.equal(isWindowCloseGuardReason('none'), true);
  assert.equal(isWindowCloseGuardReason('export'), true);
  assert.equal(isWindowCloseGuardReason('director'), true);
  assert.equal(isWindowCloseGuardReason('tray'), false);
  assert.equal(isWindowCloseGuardReason(null), false);

  assert.equal(resolveWindowCloseGuard('none', false), 'none');
  assert.equal(resolveWindowCloseGuard('director', false), 'director');
  assert.equal(resolveWindowCloseGuard('none', true), 'export');
  assert.equal(resolveWindowCloseGuard('director', true), 'export');

  const exportCopy = buildNativeCloseGuardCopy('export');
  assert.equal(exportCopy.cancelLabel, '继续导出');
  assert.equal(exportCopy.confirmLabel, '中断并退出');
  const directorCopy = buildNativeCloseGuardCopy('director');
  assert.equal(directorCopy.cancelLabel, '继续生成');
  assert.equal(directorCopy.confirmLabel, '中断并退出');
});
