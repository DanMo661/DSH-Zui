// 共享 fixture：构造 dock 场景（见 __scenario）。test-dock.cjs 与 shots.cjs 共用。
'use strict';
module.exports = `
window.__fx = {
  // 子智能体目录（宿主持久投影 subagentCatalog，条目带 name / createdAt）+ 子会话摘要（含 subagentTiming）。
  // createdAtOf：条目的创建时间；缺省 1 分钟前——落在缺省的「当前回合」窗口里。
  agents(list, createdAtOf) {
    const now = Date.now();
    const T0 = now - 60000;
    const entries = list.map((a) => Object.assign(
      { id: a.id, label: a.label || 'agent-' + a.id, mode: a.mode || 'continuable', createdAt: createdAtOf ? createdAtOf(a) : T0 },
      a.name ? { name: a.name } : {},
    ));
    const byId = {};
    const pairs = [];
    for (const a of list) {
      byId[a.id] = {
        running: Boolean(a.running),
        title: a.title || 'Task ' + a.id,
        projectionValues: { subagentTiming: a.running
          ? { settledMs: 0, active: { since: now - 5000, through: now - 5000 }, lastTurnCompleted: undefined }
          : a.done === undefined
            // 没给 done：子会话摘要还没到，结局未知（state = idle）。
            ? { settledMs: 0, active: null, lastTurnCompleted: undefined }
            : { settledMs: 42000, active: null, lastTurnCompleted: a.done } },
      };
      pairs.push([a.id, { running: Boolean(a.running) }]);
    }
    return { sessions: { projectionsBySession: { s1: { values: { subagentCatalog: entries } } }, byId }, pairs };
  },
};
window.__scenario = function (spec) {
  const now = Date.now();
  // 回合时间线（与宿主 ChatSnapshot.timeline 同形：turnOrder 升序；turns.get(n) = { turn, start, end, status }）。
  // 缺省：一个宽窗口的「当前回合」，开头有一条真实用户消息（= 真实输入边界），状态随 running。
  // spec.turns = [{ id, user, start, end, status }] 时按给定回合生成（不写 user 的回合 = 系统续跑开的）；
  // 条目（agents / commands / workflows / dispatches）用 turn: id 指定归属，缺省归最新一个回合。
  const turnSpecs = spec.turns || [{ id: 1, user: true, start: now - 3600000, end: spec.running ? undefined : now - 500, status: spec.running ? 'open' : 'closed' }];
  const turns = new Map(turnSpecs.map((t) => [t.id, {
    turn: t.id,
    start: t.start === undefined ? undefined : { time: t.start },
    end: t.end === undefined ? undefined : { time: t.end },
    status: t.status || (t.end === undefined ? 'open' : 'closed'),
  }]));
  const latestId = turnSpecs[turnSpecs.length - 1].id;
  const createdAtOf = (a) => {
    if (a.createdAt != null) return a.createdAt;
    if (a.turn != null && turns.get(a.turn).start) return turns.get(a.turn).start.time + 1000;
    return now - 60000;
  };
  const base = window.__fx.agents(spec.agents || [], createdAtOf);
  const next = { sessions: base.sessions, statuses: new Map([['s1', { running: spec.running }]].concat(base.pairs)) };
  if (spec.jobs) {
    // 与宿主 JobView 同形：shell 任务 kind=pwsh、label=命令全文（前台 / 后台同形）；工作流任务 kind=workflow。
    next.rows = { s1: spec.jobs.map((j) => ({ id: j.id, label: j.label || 'job ' + j.id, kind: j.kind || 'pwsh', status: j.status, startedAt: j.startedAt === undefined ? Date.now() - 8000 : j.startedAt, finishedAt: j.status === 'running' ? undefined : (j.finishedAt === undefined ? Date.now() - 3000 : j.finishedAt) })) };
  }
  // 对话快照：用户消息节点（回合开头）+ 工作流 / 命令 / 派发调用节点。节点都带宿主同形的 location（所属回合），
  // 时间线挂在 chat.timeline 上。
  {
    const nodes = new Map();
    const order = [];
    const locate = (turnId) => ({ kind: 'turn', turn: turns.get(turnId) });
    turnSpecs.forEach((t) => {
      if (!t.user) return;
      const k = 'u' + t.id;
      order.push(k);
      nodes.set(k, { kind: 'user', data: { kind: 'user' }, location: locate(t.id) });
    });
    (spec.workflows || []).forEach((w, i) => {
      const k = 'wf' + i;
      order.push(k);
      nodes.set(k, { kind: 'workflow-run', data: { name: w.name || 'flow ' + i, status: w.status, phases: [] }, location: locate(w.turn == null ? latestId : w.turn) });
    });
    (spec.commands || []).forEach((c, i) => {
      const k = 'cmd' + i;
      // 与宿主同形：后台调用带 run_in_background: true，调用立刻结算；节点 time 是「这一阶段的起始时刻」——
      // 开着的调用是起跑时刻（缺省：2 秒前），已结算的是结果落地时刻（缺省：1 分钟前）。
      const call = { name: c.name || 'Bash', argsRaw: JSON.stringify(Object.assign({ command: c.detail || 'ls' }, c.background ? { run_in_background: true } : {})) };
      const time = c.time === undefined ? (c.running ? Date.now() - 2000 : Date.now() - 60000) : c.time;
      order.push(k);
      nodes.set(k, { kind: 'tool-call', data: { root: c.running ? { kind: 'tool-call', call, time } : { kind: 'tool-result', call, time } }, location: locate(c.turn == null ? latestId : c.turn) });
    });
    // 派发调用（subagent / subagent_fork）：回执 meta = { kind: 'activation', name }（现行格式，没有会话 id）；
    // 失败的派发 isError 且没有 meta；被中断的带 error.code = 'interrupted'。
    (spec.dispatches || []).forEach((d, i) => {
      const k = 'dsp' + i;
      const call = { name: d.tool || 'subagent', argsRaw: JSON.stringify({ name: d.name, description: d.description || '', prompt: d.prompt || 'go' }) };
      const time = d.time === undefined ? now - 30000 : d.time;
      const turnId = d.turn == null ? latestId : d.turn;
      const root = d.running
        ? { kind: 'tool-call', call, turn: turnId, time }
        : Object.assign(
          { kind: 'tool-result', call, time, callTime: time - 100, isError: d.failed === true },
          d.interrupted ? { error: { name: 'Interrupted', code: 'interrupted' } } : {},
          d.failed ? {} : { meta: { kind: 'activation', name: d.name } },
        );
      order.push(k);
      nodes.set(k, { kind: 'tool-call', data: { root }, location: locate(turnId) });
    });
    next.conversation = { views: new Map([['chat', { order, nodes, timeline: { turnOrder: turnSpecs.map((t) => t.id), turns } }]]) };
  }
  window.__h.reset(next);
};
window.__cap = function () { return window.__h.capsule(); };
window.__h.mount('dock');
`;
