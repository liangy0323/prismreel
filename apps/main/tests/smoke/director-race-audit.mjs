import assert from 'node:assert/strict';

const outcomes = new WeakMap();
let raceCallSeq = 0;

/** 本机测试服务仅接管指定的四个提示词，走单轨原生 Tool Calling：先推流式思考，再异步发起工具调用或完结。 */
export function serveRace(req, res, messages) {
  const lastUser = [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';
  const mode = /^桌面并发验收（(停止|切换|手调|删除)）/.exec(lastUser)?.[1];
  if (!mode) return false;

  const chunk = (delta, finish_reason = null) =>
    'data: ' + JSON.stringify({ choices: [{ index: 0, delta, finish_reason }] }) + '\n\n';

  // 工具执行后的第二跳：立刻完结回复
  if (messages.at(-1)?.role === 'tool') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    res.end(chunk({ content: '已完成舞台强度与速度的并发合并验收。' }) + chunk({}, 'stop') + 'data: [DONE]\n\n');
    return true;
  }

  const server = req.socket.server;
  const records = outcomes.get(server) ?? [];
  outcomes.set(server, records);
  const row = { mode, finished: false, closed: false };
  records.push(row);

  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
  res.write(chunk({ reasoning_content: '已收到持续流 ' + mode }));
  const timer = setTimeout(
    () => {
      row.finished = true;
      res.end(
        chunk({
          tool_calls: [
            {
              index: 0,
              id: 'race-call-' + ++raceCallSeq,
              type: 'function',
              function: {
                name: 'set_stage_params',
                arguments: JSON.stringify({ intensity: 0.6, speed: 1.35 }),
              },
            },
          ],
        }) +
          chunk({}, 'tool_calls') +
          'data: [DONE]\n\n'
      );
    },
    mode === '手调' ? 3500 : 15000
  );
  res.once('close', () => {
    clearTimeout(timer);
    row.closed = true;
  });
  return true;
}

/** 确认实际 HTTP 连接在停止、离开和删除时提前关闭，手调时完整读完 SSE。 */
export function verifyRaceServer(server) {
  const rows = outcomes.get(server) ?? [];
  assert.deepEqual(
    rows.map(({ mode }) => mode),
    ['停止', '切换', '手调', '删除']
  );
  assert.deepEqual(
    rows.map(({ finished }) => finished),
    [false, false, true, false]
  );
  assert.ok(
    rows.every(({ closed }) => closed),
    'SSE 连接未全部关闭'
  );
}

/** 通过真实工作台操作对照持久化快照，通用工程仅用于验证切换后没有收到旧回合。 */
export async function auditDirectorRaces({ waitFor, getVisible, click, clickText, sendPrompt, projectId }) {
  const api = window.electronAPI.musicVisual;
  const saved = await api.getProject(projectId);
  const originalMessages = await api.listMessages(projectId);
  if (originalMessages.filter((m) => m.snapshot).length !== 3) throw new Error('并发走查需要三版对照工程');
  const projects = await api.listProjects();

  const openRecent = async (title) => {
    await clickText('.app-sidebar__recent-item', title);
    await waitFor(
      () => document.querySelector('.project-title__name')?.textContent.trim() === title,
      '切换至 ' + title
    );
    await getVisible('.project-editor__stage-frame');
  };
  const verifyOriginal = async () => {
    const current = await api.getProject(projectId);
    if (
      current.activeVersionId !== saved.activeVersionId ||
      JSON.stringify(current.stage) !== JSON.stringify(saved.stage) ||
      JSON.stringify(await api.listMessages(projectId)) !== JSON.stringify(originalMessages)
    )
      throw new Error(
        '跨工程状态发生变化，舞台字段 ' +
          Object.keys(current.stage)
            .filter((key) => JSON.stringify(current.stage[key]) !== JSON.stringify(saved.stage[key]))
            .join(',') +
          '，版本变化 ' +
          (current.activeVersionId !== saved.activeVersionId) +
          '，历史条数 ' +
          (await api.listMessages(projectId)).length +
          '/' +
          originalMessages.length
      );
    await waitFor(() => document.querySelectorAll('.director-sidebar__version-card').length === 3, '通用工程原三版');
  };
  const start = async (mode) => {
    await clickText('.director-sidebar [role="radio"]', 'AI 导演');
    await sendPrompt('桌面并发验收（' + mode + '）调整舞台强度与速度。', '.director-sidebar');
    await waitFor(
      () =>
        [...document.querySelectorAll('.director-reasoning[open] .director-reasoning__content')].some((el) =>
          el.textContent.includes('已收到持续流 ' + mode)
        ),
      '真实 SSE 首块 ' + mode,
      15000
    );
    await getVisible('.prompt-composer__stop-btn');
  };

  await click('.app-sidebar__primary-item');
  const demoTitle = '海边落日';
  await clickText('.demo-card', demoTitle);
  await click('.inspiration-preview__create:not(:disabled)');
  const temp = await waitFor(async () => {
    if (document.querySelector('.project-title__name')?.textContent.trim() !== demoTitle) return false;
    return (await api.listProjects()).find(({ id }) => !projects.some((p) => p.id === id));
  }, '独立并发验收工程');
  const initial = await api.getProject(temp.id);
  await start('停止');
  await click('.prompt-composer__stop-btn');
  await waitFor(async () => {
    const list = await api.listMessages(temp.id);
    return (
      !document.querySelector('.prompt-composer__stop-btn') &&
      list.some((m) => m.content === '已取消本轮生成。') &&
      !list.some((m) => m.snapshot)
    );
  }, '停止后回到空闲并只保存取消说明');

  await start('切换');
  await openRecent(saved.title);
  await verifyOriginal();
  await openRecent(demoTitle);
  const switched = await api.getProject(temp.id);
  const switchMessages = await api.listMessages(temp.id);
  if (
    switched.activeVersionId !== null ||
    JSON.stringify(switched.stage) !== JSON.stringify(initial.stage) ||
    switchMessages.some((m) => m.content.includes('桌面并发验收（切换）'))
  )
    throw new Error('离开后待生成回合仍被写入');
  await start('手调');
  await clickText('.director-sidebar [role="radio"]', '手动调整');
  await clickText('.controls-panel [role="tab"]', '画面');
  const knob = await getVisible('.controls-visual input[aria-label="音画律动强度"]');
  knob.value = '1.45';
  knob.dispatchEvent(new Event('input', { bubbles: true }));
  await waitFor(
    async () => {
      const record = await api.getProject(temp.id);
      const msg = (await api.listMessages(temp.id)).find((m) => m.snapshot);
      return (
        record.stage.intensity === 1.45 &&
        record.stage.speed === 1.35 &&
        msg?.snapshot.intensity === 1.45 &&
        msg.snapshot.speed === 1.35 &&
        msg.actionTrace?.some(
          (trace) => trace.tool === 'merge' && trace.label === 'intensity' && trace.status === 'skipped'
        )
      );
    },
    '手调冲突保留，独立速度参数及跳过原因随版本入库',
    15000
  );
  await start('删除');
  document
    .querySelector('.app-sidebar__recent-item--active')
    .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
  await clickText('.app-sidebar__menu button', '删除作品');
  await clickText('[role="dialog"] button', '删除');
  await waitFor(
    async () => !(await api.getProject(temp.id)) && document.querySelector('.create-hub'),
    '生成中删除后返回大厅'
  );
  if ((await api.listMessages(temp.id)).length) throw new Error('工程删除后残留导演历史');
  await openRecent(saved.title);
  await verifyOriginal();
  return { stopped: true, switched: true, merged: true, deleted: true };
}
