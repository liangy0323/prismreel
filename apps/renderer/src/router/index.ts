/**
 * 使用内存路由统一桌面 file:// 和独立网页预览的导航行为。
 */
export const router = createRouter({
  history: createMemoryHistory(),
  routes: [
    { path: '/', name: 'create-hub', component: () => import('@/views/create-hub/index.vue') },
    { path: '/studio/music-visual', name: 'music-studio', component: () => import('@/views/music-studio/index.vue') },
    {
      path: '/studio/music-visual/editor/:sessionId',
      name: 'music-editor',
      component: () => import('@/views/music-visual/index.vue'),
    },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
});
