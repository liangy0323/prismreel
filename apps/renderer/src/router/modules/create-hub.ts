import type { RouteRecordRaw } from 'vue-router';

/**
 * 创作大厅是默认入口，展示工坊与可预览的内置灵感。
 */
export const createHub: RouteRecordRaw = {
  path: '/',
  name: 'create-hub',
  component: () => import('@/views/create-hub/index.vue'),
  meta: { title: '创作' },
};
