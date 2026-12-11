import { spawnSync } from 'node:child_process';
import { styleText } from 'node:util';

const root = new URL('../', import.meta.url);
const pnpm = process.env.npm_execpath;
const args = process.argv.slice(2);

/**
 * 在每个子包的构建日志前标出当前阶段，便于定位编译或打包失败的环节。
 *
 * @param {number} step 当前构建阶段的序号。
 * @param {string} title 显示在终端中的阶段名称。
 */
const printStage = (step, title) => {
  console.log(`\n${styleText('gray', '─'.repeat(56))}`);
  console.log(styleText(['bold', 'cyan'], `[${step}/5] ${title}`));
};

/**
 * 使用当前 pnpm 执行工作区命令，透传日志。任何一步失败都会终止打包。
 *
 * @param {string[]} args 传给 pnpm 的工作区命令和参数。
 */
function runPnpm(args) {
  const command = /\.[cm]?js$/i.test(pnpm) ? [process.execPath, pnpm] : [pnpm];
  const [bin, ...prefix] = command;
  const result = spawnSync(bin, [...prefix, ...args], { cwd: root, stdio: 'inherit', windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`pnpm ${args.join(' ')} 退出（${result.signal ?? result.status}）。`);
}

try {
  if (!pnpm || args.length > 1 || (args.length === 1 && args[0] !== '--dir')) {
    throw new Error('用法：pnpm package [--dir]');
  }

  const stages = [
    ['shared', '编译共享契约'],
    ['preload', '编译 Preload 桥接'],
    ['renderer', '构建 Renderer 资源'],
    ['main', '编译 Electron 主进程'],
  ];
  // 先准备依赖与渲染资源，再编译主进程并将所有产物交给 electron-builder。
  for (const [index, [name, title]] of stages.entries()) {
    printStage(index + 1, title);
    runPnpm(['--filter', `@prismreel/${name}`, 'run', 'build']);
  }

  printStage(5, args.includes('--dir') ? '生成免安装目录' : '打包当前平台');
  runPnpm([
    '--filter',
    '@prismreel/main',
    'exec',
    'electron-builder',
    '--config',
    'electron-builder.prod.yml',
    '--publish',
    'never',
    ...args,
  ]);
  console.log(`\n${styleText('green', '打包完成 · release/')}`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
