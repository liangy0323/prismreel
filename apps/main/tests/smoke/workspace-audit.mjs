/**
 * 在真实制作台验证双主题、紧凑窗口、键盘焦点和连续场景切换。
 * 由免安装冒烟通过 DevTools 在渲染页执行。
 */
export async function auditWorkspace({ waitFor, getVisible, click, clickText }) {
  const hub = '.app-sidebar__primary-item';
  const settings = '.app-sidebar__foot-item';
  const inspectLayout = async (...selectors) => {
    for (const selector of selectors) {
      const element = await getVisible(selector);
      const box = element.getBoundingClientRect();
      if (box.left < -1 || box.right > innerWidth + 1 || box.top < -1 || box.bottom > innerHeight + 1) {
        throw new Error('控件超出 ' + innerWidth + '×' + innerHeight + ' 窗口 ' + selector + ' ' + JSON.stringify(box));
      }
    }
    if (document.documentElement.scrollWidth > innerWidth + 1) throw new Error('页面存在横向溢出');
  };
  const key = (element, code, value) =>
    element.dispatchEvent(new KeyboardEvent('keydown', { code, key: value, bubbles: true, cancelable: true }));
  for (const [mode, label] of [
    ['light', '浅色美术纸'],
    ['dark', '深色暗房'],
  ]) {
    await click(settings);
    await clickText('.settings-dialog__nav-item', '外观与主题');
    await clickText('.appearance-panel .base-segmented__option', label);
    await waitFor(() => document.documentElement.dataset.theme === mode, label);
    for (const [tab, panel] of [
      ['模型与密钥', '.models-panel'],
      ['导出与存储', '.export-panel'],
      ['关于与更新', '.about-panel'],
      ['外观与主题', '.appearance-panel'],
    ]) {
      await clickText('.settings-dialog__nav-item', tab);
      await getVisible(panel);
      await inspectLayout('.settings-dialog__nav-item', '.base-dialog__close');
    }
    key(document.body, 'Escape', 'Escape');
    await waitFor(() => !document.querySelector('.settings-dialog')?.getClientRects().length, 'Esc 关闭设置');
    await inspectLayout('.studio-card--ready');
    await click('.studio-card--ready');
    await inspectLayout('.music-studio .prompt-composer__textarea');
    await clickText('.app-sidebar__recent-item', '午夜黑胶');
    await inspectLayout('.project-editor__stage-bar', '.stage-timeline', '.project-editor__export-btn');
    for (const selector of ['.director-sidebar__tabs', '.project-editor__ratio-seg']) {
      const group = await getVisible(selector);
      const active = group.querySelector('[aria-checked="true"]');
      const background = getComputedStyle(group).backgroundColor;
      const selected = getComputedStyle(active).backgroundColor;
      if (selected === background || selected === 'rgba(0, 0, 0, 0)')
        throw new Error('激活项与轨道无法区分 ' + selector);
      if (mode === 'dark') {
        const luminance = (color) => {
          const [r, g, b] = color.match(/\d+/g).map((value) => {
            const channel = Number(value) / 255;
            return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        if ((luminance(selected) + 0.05) / (luminance(background) + 0.05) < 1.5)
          throw new Error('暗色分段控件亮度差不足 ' + selector);
      }
    }
    const composer = await getVisible('.director-sidebar textarea');
    key(composer, 'Space', ' ');
    await getVisible('[aria-label="播放预览"]');
    const exportButton = await getVisible('.project-editor__export-btn');
    if (!key(exportButton, 'Space', ' ')) throw new Error('空格被后台播放器截获');
    await click('.project-editor__export-btn');
    await inspectLayout('[role="dialog"]:has(.export-dialog) .base-dialog__close');
    if (!key(document.body, 'Space', ' ')) throw new Error('弹窗后台快捷键未隔离');
    key(document.body, 'Escape', 'Escape');
    await waitFor(() => !document.querySelector('.export-dialog')?.getClientRects().length, 'Esc 关闭导出');
    await clickText('.director-sidebar [role="radio"]', '手动调整');
    for (const tab of ['声场', '封面', '歌词', '画面']) {
      await clickText('.controls-panel [role="tab"]', tab);
      await inspectLayout('.controls-panel [role="tab"]', '.stage-timeline', '.project-editor__stage-bar');
    }
    await click(hub);
    await getVisible('.create-hub');
    await waitFor(() => !document.querySelector('.project-editor'), '离开制作台');
  }

  await clickText('.app-sidebar__recent-item', '烟雨江南');
  await waitFor(
    () =>
      document.querySelector('.project-title__name')?.textContent.includes('烟雨江南') &&
      document.querySelector('.project-editor__engine-background')?.dataset.rendered === 'true',
    '重新进入江南舞台'
  );
  await clickText('.director-sidebar [role="radio"]', '手动调整');
  await clickText('.controls-panel [role="tab"]', '画面');
  const canvas = await getVisible('.project-editor__engine-background');
  const image = document.createElement('canvas');
  image.width = 32;
  image.height = 32;
  const ctx = image.getContext('2d');
  ctx.fillStyle = '#be5836';
  ctx.fillRect(0, 0, 32, 32);
  ctx.fillStyle = '#027f92';
  ctx.fillRect(0, 0, 16, 32);
  const png = await new Promise((resolve) => image.toBlob(resolve));
  const images = new DataTransfer();
  images.items.add(new File([png], '双色背景.png', { type: 'image/png' }));
  const input = await waitFor(() => document.querySelector('.controls-visual input[type="file"]'), '背景图文件入口');
  input.files = images.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await waitFor(
    () => document.querySelector('.controls-visual .base-select__trigger')?.textContent.includes('本地背景图片'),
    '受控背景图片'
  );
  const scenes = [
    ['3D 复古黑胶唱片机', 1],
    ['霓虹舞台', 0],
    ['流体丝绸极光', 1],
    ['天鹅绒散景', 0],
    ['星空钢琴', 1],
    ['熔融黑曜石', 0],
    ['烟雨江南', 1],
    ['金色暮光', 0],
    ['3D DJ 舞台', 1],
    ['海边落日', 1],
    ['雨巷灯影', 1],
    ['路灯初雪', 1],
    ['蓝光水母馆', 1],
    ['竹影素伞', 1],
    ['深空星云', 0],
    ['水墨山水', 0],
    ['霓虹雨街', 0],
    ['本地背景图片', 0],
  ];
  const twice = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  for (let cycle = 0; cycle < 2; cycle++) {
    for (const [name] of scenes) {
      const picker = document.querySelectorAll('.controls-visual .base-select__trigger')[0];
      picker.click();
      await clickText('[role="option"]', name);
      await twice();
      await waitFor(() => canvas.dataset.rendered === 'true', '切换后重绘 ' + name, 45000);
      const gl = canvas.getContext('webgl2');
      if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR) throw new Error('高频切场景丢失上下文 ' + name);
    }
    await clickText('.project-editor__stage-bar [role="radio"]', cycle === 0 ? '9:16' : '1:1');
  }
  const active = await getVisible('.app-sidebar__recent-item--active');
  active.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
  await clickText('.app-sidebar__menu button', '删除作品');
  await clickText('[role="dialog"] button', '删除');
  await getVisible('.create-hub');
  await waitFor(
    async () => !(await window.electronAPI.musicVisual.listProjects()).some((p) => p.title === '烟雨江南'),
    '删除当前工程并返回大厅'
  );
  return scenes.length * 2;
}
