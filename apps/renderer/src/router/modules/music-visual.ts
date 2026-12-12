import type { RouteRecordRaw } from 'vue-router';

/**
 * 音乐视效工坊接收创作提示和附件，进入时无需已有工程。
 */
export const musicStudio: RouteRecordRaw = {
  path: '/studio/music-visual',
  name: 'music-studio',
  component: () => import('@/views/music-studio/index.vue'),
  meta: { title: '音乐视效' },
};

/**
 * 制作台按会话标识打开工程，编辑器资源在进入时加载。
 */
export const musicEditor: RouteRecordRaw = {
  path: '/studio/music-visual/editor/:sessionId',
  name: 'music-editor',
  component: () => import('@/views/music-visual/index.vue'),
  meta: { title: '音乐视效' },
};
