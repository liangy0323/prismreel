import type { RouteRecordRaw } from 'vue-router';

import { createHub } from './modules/create-hub';
import { musicEditor, musicStudio } from './modules/music-visual';

/**
 * App.vue 持有公共布局，各工坊只注册布局内的页面。未知地址回到创作大厅。
 */
const routes: RouteRecordRaw[] = [createHub, musicStudio, musicEditor, { path: '/:pathMatch(.*)*', redirect: '/' }];

/**
 * 使用内存路由统一桌面 file:// 和独立网页预览的导航行为。
 */
export const router = createRouter({
  history: createMemoryHistory(),
  routes,
});
