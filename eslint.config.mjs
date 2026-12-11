/**
 * ESLint Flat Config — PrismReel
 */
import { readFileSync } from 'node:fs';
import js from '@eslint/js';
import ts from 'typescript-eslint';
import pluginVue from 'eslint-plugin-vue';
import eslintConfigPrettier from 'eslint-config-prettier';
import globals from 'globals';

/**
 * 以构建插件产出的声明为准，避免新增自动导入 API 时漏掉对应的 ESLint 约束。
 */
const rendererDeclarations = readFileSync(new URL('./apps/renderer/auto-imports.d.ts', import.meta.url), 'utf8');
const importedSymbols = [...rendererDeclarations.matchAll(/const (\w+): typeof import\('([^']+)'\)\./g)];
const rendererAutoImportGlobals = Object.fromEntries(importedSymbols.map(([, symbol]) => [symbol, 'readonly']));
const rendererAutoImportPaths = ['vue', 'pinia', 'vue-router'].map((name) => ({
  name,
  importNames: importedSymbols.filter(([, , from]) => from === name).map(([, symbol]) => symbol),
  allowTypeImports: true,
  message: '由渲染端构建自动导入，类型请使用 import type。',
}));

export default ts.config(
  {
    ignores: [
      '**/dist/**',
      '**/release/**',
      '**/.rstest/**',
      '**/node_modules/**',
      '**/pnpm-lock.yaml',
      '**/auto-imports.d.ts',
      '**/components.d.ts',
      'scripts/**',
    ],
  },

  js.configs.recommended,
  ...ts.configs.recommended,
  ...pluginVue.configs['flat/recommended'],
  eslintConfigPrettier,

  {
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
    rules: {
      'no-undef': 'off',
      'no-console': 'off',
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': [
        'warn',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
        },
      ],
      '@typescript-eslint/no-empty-function': 'off',
      '@typescript-eslint/ban-ts-comment': [
        'warn',
        {
          'ts-expect-error': 'allow-with-description',
          'ts-ignore': true,
          'ts-nocheck': true,
          'ts-check': false,
        },
      ],
    },
  },

  {
    files: ['**/*.vue'],
    languageOptions: {
      parserOptions: {
        parser: ts.parser,
        extraFileExtensions: ['.vue'],
      },
      globals: rendererAutoImportGlobals,
    },
    rules: {
      'vue/multi-word-component-names': 'off',
      'vue/require-default-prop': 'off',
      'vue/no-v-html': 'off',
      'vue/max-attributes-per-line': 'off',
      'vue/attributes-order': 'off',
    },
  },

  {
    files: ['apps/renderer/src/**/*.ts'],
    ignores: ['apps/renderer/src/engine/**'],
    languageOptions: {
      globals: rendererAutoImportGlobals,
    },
  },

  {
    files: ['apps/renderer/src/**/*.{ts,vue}'],
    ignores: ['apps/renderer/src/engine/**', 'apps/renderer/src/router/index.ts'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: rendererAutoImportPaths,
          patterns: [
            {
              regex: '^@/components/base/base-[^/]+(?:/index(?:\\.vue)?)?$',
              allowTypeImports: true,
              message: '基础组件由模板自动导入，类型请使用 import type。',
            },
          ],
        },
      ],
    },
  },

  /**
   * 架构边界守卫 #1：渲染引擎层禁止依赖 Vue / Pinia / Router 及 Electron 主进程
   */
  {
    files: ['apps/renderer/src/engine/**/*.ts'],
    rules: {
      'no-restricted-globals': ['error', ...Object.keys(rendererAutoImportGlobals)],
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'vue', message: '渲染内核 engine/ 必须与 Vue 解耦，禁止引入 vue。' },
            { name: 'pinia', message: '渲染内核 engine/ 必须与 Pinia 解耦，禁止引入 pinia。' },
            { name: 'vue-router', message: '渲染内核 engine/ 必须与 vue-router 解耦。' },
            { name: 'electron', message: '渲染内核禁止直接依赖 electron。' },
          ],
          patterns: [
            {
              group: ['@prismreel/main*'],
              message: '严禁跨应用直接 import 源码，请通过 @prismreel/shared 契约通信。',
            },
          ],
        },
      ],
    },
  },

  /**
   * 架构边界守卫 #2：apps/renderer 禁止直接依赖 main 或 electron
   */
  {
    files: ['apps/renderer/**/*.{ts,vue}'],
    ignores: ['apps/renderer/src/engine/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [{ name: 'electron', message: 'Renderer 禁止直接引入 electron，请走 window.electronAPI。' }],
          patterns: [
            {
              group: ['@prismreel/main*'],
              message: '严禁跨应用直接 import 源码，请通过 @prismreel/shared 契约通信。',
            },
          ],
        },
      ],
    },
  },

  /**
   * 架构边界守卫 #3：apps/main 禁止直接依赖 renderer 源码
   */
  {
    files: ['apps/main/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@prismreel/renderer*'],
              message: 'Main 进程严禁直接 import renderer 源码，运行时按产物路径加载。',
            },
          ],
        },
      ],
    },
  },

  /**
   * 架构边界守卫 #4：Agent UtilityProcess 工作入口保持纯 Node 运行时，禁止引入 electron
   */
  {
    files: ['apps/main/src/agent/**/*.ts'],
    ignores: ['apps/main/src/agent/index.ts', 'apps/main/src/agent/modules/bridge.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "ImportExpression[source.value='electron'], ImportExpression[source.value=/^electron\\u002f/]",
          message: 'Agent UtilityProcess 保持纯 Node 运行时，禁止动态引入 electron。',
        },
      ],
      'no-restricted-imports': [
        'error',
        {
          paths: [{ name: 'electron', message: 'Agent UtilityProcess 保持纯 Node 运行时，禁止引入 electron。' }],
          patterns: [
            {
              group: ['electron/*'],
              message: 'Agent UtilityProcess 保持纯 Node 运行时，禁止引入 electron 子路径。',
            },
            {
              group: ['@prismreel/renderer*'],
              message: '严禁跨应用直接 import 源码，请通过 @prismreel/shared 契约通信。',
            },
          ],
        },
      ],
    },
  }
);
