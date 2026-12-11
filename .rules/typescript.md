# TypeScript 编码规范

全仓统一锁定 **TypeScript `6.0.3`（strict 模式）**。

---

## 一、类型标注原则

**能推断的不标注，不能推断的必须标注。**

- 需要标注：空数组、初始值为 `null` 的状态、复杂泛型、公共导出的函数返回值。
- 不需要冗余标注：字面量原始值、`ref(false)`、`computed(...)` 等 TS 已能准确推断的场景。
- 严禁新增 `any`；不确定外部数据一律使用 `unknown` 并做类型收窄。

---

## 二、类型导入与函数风格

- 在开启 `verbatimModuleSyntax: true` 的包（如 `apps/renderer`）中，类型导入一律使用 `import type`。
- 函数定义统一优先使用箭头函数，命名导出为主；`default export` 仅限 Vue 组件与构建配置入口。
- barrel 导出目录统一通过 `index.ts` 聚合：`export * from './modules/xxx'`。

---

## 三、不使用 `enum`

一律使用字面量联合类型代替 `enum`（零运行时、推断更准确、与 JSON 天然兼容）：

```ts
/**
 * 舞台画幅比例
 */
export type AspectRatio = '16:9' | '9:16' | '1:1';
```

如需映射文案或配置，配合 `Record<UnionType, T>` 常量定义。

---

## 四、`type` 与 `interface` 分工

- `type`：用于字面量联合类型、元组、映射/工具类型，以及跨进程协议联合体。
- `interface`：用于清晰的对象形状与可扩展契约（如 `WindowAPI`、组件私有 `Props` / `Emits`）。

---

## 五、类型集中管理

- 跨进程共享类型集中维护在 `packages/shared/src/types/modules/*.ts`，并通过 `packages/shared/src/types/index.ts` barrel 导出。
- 单应用私有业务类型集中维护在对应应用的 `src/types/modules/*.ts`；不把跨模块复用的类型散落在业务文件中。
- 组件私有 `Props` / `Emits` 保留在组件内部。
- 环境变量与全局宿主扩展（`Window.electronAPI`、`ImportMetaEnv`）维护在各应用自身的 `env.d.ts` 中，不放进 `packages/shared`。
