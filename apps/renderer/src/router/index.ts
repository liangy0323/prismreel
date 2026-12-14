import type { RouteRecordRaw } from 'vue-router';

import { useModelStore } from '@/stores/modules/models';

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

/**
 * 在进入工坊和制作台前校验可用模型。冷启动直接命中则回退大厅，其余入口保留原页面。
 */
router.beforeEach(async (to, from) => {
  if (to.name !== musicStudio.name && to.name !== musicEditor.name) return;
  if (await useModelStore().ensureCreativeModel()) return;
  return from.matched.length ? false : { name: createHub.name, replace: true };
});
