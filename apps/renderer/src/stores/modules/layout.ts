/**
 * 侧边栏折叠仅响应用户操作。
 */
export const useLayoutStore = defineStore('layout', () => {
  const isSidebarCollapsed = ref(false);

  const toggleSidebar = (): void => {
    isSidebarCollapsed.value = !isSidebarCollapsed.value;
  };

  return { isSidebarCollapsed, toggleSidebar };
});
