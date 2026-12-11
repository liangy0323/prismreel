# Vue 3 编码规范

本文档约束 `apps/renderer` 中所有 Vue 3.5+ 单文件组件（SFC）的写法。目录、命名与样式规范详见 `.rules/directory.md`、`.rules/naming.md`、`.rules/style.md`。

---

## 一、组件标准结构顺序

仅使用 `<script setup lang="ts">` Composition API（严禁 Options API）。代码块按以下顺序组织，不存在的分组省略：

1. import 分组（vue → 引擎/服务 → 组件 → composables → store → 工具 → 常量 → 类型声明 → 样式）
2. `defineModel`（标准 `v-model` 双向绑定）
3. `interface Props` + `withDefaults(defineProps<Props>(), ...)`
4. `interface Emits` + `defineEmits<Emits>()`
5. composables
6. store（状态用 `storeToRefs`，方法直接解构）
7. 响应式数据与 `useTemplateRef`
8. `computed` 计算属性（必须纯净，无副作用）
9. 事件处理与业务方法（事件处理器统一 `handle` 前缀，箭头函数风格）
10. `watch` / `watchEffect`（仅用于副作用，异步必须防竞态）
11. 生命周期函数（`onMounted` / `onBeforeUnmount` / `onUnmounted`）
12. `defineExpose`（最小命令式 API）

---

## 二、Props / Emits / Template Ref 约定

- **Props**：固定命名 `interface Props` 与 `props` 实例，每个字段写多行中文 JSDoc 注释，模板与脚本统一通过 `props.xxx` 访问。
- **Emits**：固定命名 `interface Emits`（使用 Vue 3.3+ 元组语法）与 `emits` 实例。
- **v-model**：Vue 3.5+ 优先使用 `defineModel`。
- **Template Ref**：Vue 3.5+ 优先使用 `useTemplateRef<HTMLCanvasElement>('canvasRef')` 替代旧式 `ref<HTMLCanvasElement | null>(null)`。
- **组件引用**：`<script setup>` 内导入使用 PascalCase，`<template>` 中统一使用 kebab-case。

---

## 三、组件边界与性能约定

- 渲染端通过 Rsbuild 自动导入 `vue`、`pinia` 和 `vue-router` 的常用运行时 API，以及模板中的 `Base*` 原语。源码显式导入类型和未纳入自动导入的入口 API，例如 `createRouter`。
- `src/engine/` 保持框架无关，排除在自动导入范围外。

- 页面级组件只负责布局装配与低频状态联动，复杂逻辑抽离至 `composables/use-*.ts` 或纯 TS `engine/`。
- `v-for` 必须使用稳定原始值 `key`，禁止与 `v-if` 写在同一元素上。
- 大列表数据使用 `shallowRef`，不滥用 `{ deep: true }` 监听大对象。
- **PrismReel 红线**：画布 60fps 渲染循环由纯 TS `RenderController` 在组件外部驱动，绝不在模板或 `ref` 中直接绑定每帧更新的频谱数组或 `currentTime`。
