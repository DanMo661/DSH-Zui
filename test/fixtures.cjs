// 共享 fixture：构造 dock 场景（见 __scenario）。test-dock.cjs 与 shots.cjs 共用。
'use strict';
module.exports = `
window.__fx = {
  agents(list) {
    const now = Date.now();
    const T0 = now - 60000;
    const entries = list.map((a) => ({ id: a.id, label: a.label || 'agent-' + a.id, mode: a.mode || 'continuable', createdAt: a.createdAt == null ? T0 : a.createdAt }));
    const byId = {};
    const pairs = [];
    for (const a of list) {
      byId[a.id] = {
        running: Boolean(a.running),
        title: a.title || 'Task ' + a.id,
        projectionValues: { subagentTiming: a.running
          ? { settledMs: 0, active: { since: now - 5000, through: now - 5000 }, lastTurnCompleted: undefined }
          : { settledMs: 42000, active: null, lastTurnCompleted: a.done } },
      };
      pairs.push([a.id, { running: Boolean(a.running) }]);
    }
    return { sessions: { projectionsBySession: { s1: { values: { subagentCatalog: entries } } }, byId }, pairs };
  },
};
window.__scenario = function (spec) {
  const base = window.__fx.agents(spec.agents || []);
  const next = { sessions: base.sessions, statuses: new Map([['s1', { running: spec.running }]].concat(base.pairs)) };
  if (spec.jobs) {
    // 与宿主 JobView 同形：shell 任务 kind=pwsh、label=命令全文（前台 / 后台同形）；工作流任务 kind=workflow。
    next.rows = { s1: spec.jobs.map((j) => ({ id: j.id, label: j.label || 'job ' + j.id, kind: j.kind || 'pwsh', status: j.status, startedAt: j.startedAt === undefined ? Date.now() - 8000 : j.startedAt, finishedAt: j.status === 'running' ? undefined : (j.finishedAt === undefined ? Date.now() - 3000 : j.finishedAt) })) };
  }
  if (spec.workflows || spec.commands) {
    const nodes = new Map();
    const order = [];
    (spec.workflows || []).forEach((w, i) => { const k = 'wf' + i; order.push(k); nodes.set(k, { kind: 'workflow-run', data: { name: w.name || 'flow ' + i, status: w.status, phases: [] } }); });
    (spec.commands || []).forEach((c, i) => {
      const k = 'cmd' + i;
      // 与宿主同形：后台调用带 run_in_background: true，调用立刻结算；节点 time 是「这一阶段的起始时刻」——
      // 开着的调用是起跑时刻（缺省：2 秒前），已结算的是结果落地时刻（缺省：1 分钟前）。
      const call = { name: c.name || 'Bash', argsRaw: JSON.stringify(Object.assign({ command: c.detail || 'ls' }, c.background ? { run_in_background: true } : {})) };
      const time = c.time === undefined ? (c.running ? Date.now() - 2000 : Date.now() - 60000) : c.time;
      order.push(k);
      nodes.set(k, { kind: 'tool-call', data: { root: c.running ? { kind: 'tool-call', call, time } : { kind: 'tool-result', call, time } } });
    });
    next.conversation = { views: new Map([['chat', { order, nodes }]]) };
  }
  window.__h.reset(next);
};
window.__cap = function () { return window.__h.capsule(); };
window.__h.mount('dock');
`;
