// 子智能体工具卡的状态来源：preparing / start → 运行中；回执（result）到了以后跟着子会话的真实状态走。
// 回归点：现行 subagent 工具的回执 meta = { kind: 'activation', name }，没有会话 id——
// 真机上曾因此一出现就显示「已完成」+ 对勾，而子智能体其实刚开始跑。
'use strict';
const { open, check, summary, sleep, finish } = require('./cdp.cjs');

const CARD = "({ cls: document.querySelector('#tool .dsc-toolcard').className, state: document.querySelector('#tool .dsc-toolcard').dataset.state, face: document.querySelector('#tool .dsc-face').dataset.state, expr: document.querySelector('#tool .dsc-face').dataset.expression, circles: document.querySelectorAll('#tool .dsc-face circle').length, sub: window.__h.text('#tool .dsc-sub'), spin: Boolean(document.querySelector('#tool .dsc-toolcard-state')) })";
const mount = (page, phase, meta, child) => page.evaluate(`
  (function () {
  window.__h.phase = ${JSON.stringify(phase)};
  window.__h.block = { args: { text: (k) => ({ name: 'reviewer', description: 'Review the model picker', prompt: 'Check the picker end to end' })[k] }, meta: ${JSON.stringify(meta)} };
  const now = Date.now();
  window.__h.reset({
    sessions: {
      projectionsBySession: { s1: { values: { subagentCatalog: ${child ? `[{ id: 'child-1', label: 'Review the model picker', mode: 'continuable', name: 'reviewer', createdAt: now - 1000 }]` : '[]'} } } },
      byId: ${child ? `{ 'child-1': { running: ${child.running}, title: 'Picker review', projectionValues: { subagentTiming: ${child.running} ? { settledMs: 0, active: { since: now - 5000, through: now - 5000 } } : { settledMs: 63000, active: null, lastTurnCompleted: ${child.done} } } } }` : '{}'},
    },
    statuses: new Map([['s1', { running: true }], ${child ? `['child-1', { running: ${child.running} }]` : ''}]),
  });
  window.__h.mount('tool');
  })();
`);

(async () => {
  const page = await open('toolcard', { port: 9380 });
  try {
    // ① preparing：参数还在流式生成，卡片先出现——运行中 + 到场动画。
    await mount(page, 'preparing', undefined, null);
    await sleep(60);
    let card = await page.evaluate(CARD);
    check('preparing → running face, 运行中, arrives', card.state === 'running' && card.face === 'running' && card.expr === 'pill' && card.spin && /dsc-arrive/.test(card.cls) && card.sub.includes('运行中'), card);

    // ② start：调用执行中。
    await page.evaluate("window.__h.phase = 'start'; window.__h.set({})");
    await sleep(60);
    card = await page.evaluate(CARD);
    check('start → still running', card.state === 'running' && card.spin, card);

    // ③ 回执到了（现行 meta：只有 name），子会话在目录里且正在跑 → 仍是运行中，而不是「已完成」。
    await mount(page, 'result', { kind: 'activation', name: 'reviewer' }, { running: true });
    await sleep(60);
    card = await page.evaluate(CARD);
    check('receipt arrived, child running → card stays 运行中 (scanning face, timer, spinner)', card.state === 'running' && card.face === 'running' && card.spin && card.circles === 3 && card.sub.includes('Picker review') && card.sub.includes('运行中'), card);

    // ④ 子会话收尾 → happy 眼 + 对勾，已完成 + 耗时。
    await page.evaluate("window.__h.reset({ sessions: { projectionsBySession: { s1: { values: { subagentCatalog: [{ id: 'child-1', label: 'Review the model picker', mode: 'continuable', name: 'reviewer', createdAt: Date.now() - 1000 }] } } }, byId: { 'child-1': { running: false, title: 'Picker review', projectionValues: { subagentTiming: { settledMs: 63000, active: null, lastTurnCompleted: true } } } } }, statuses: new Map([['s1', { running: true }], ['child-1', { running: false }]]) })");
    await sleep(80);
    card = await page.evaluate(CARD);
    check('child finished → done face + check badge, 已完成', card.state === 'done' && card.face === 'done' && card.expr === 'happy' && card.circles === 5 && !card.spin && card.sub.includes('已完成') && card.sub.includes('1分03秒'), card);

    // ⑤ 没正常收尾 → 已结束。
    await page.evaluate("window.__h.reset({ sessions: { projectionsBySession: { s1: { values: { subagentCatalog: [{ id: 'child-1', label: 'Review the model picker', mode: 'continuable', name: 'reviewer', createdAt: Date.now() - 1000 }] } } }, byId: { 'child-1': { running: false, title: 'Picker review', projectionValues: { subagentTiming: { settledMs: 8000, active: null, lastTurnCompleted: false } } } } }, statuses: new Map([['s1', { running: true }], ['child-1', { running: false }]]) })");
    await sleep(60);
    card = await page.evaluate(CARD);
    check('child aborted → ended face + square badge, 已结束', card.state === 'ended' && card.expr === 'pill' && card.sub.includes('已结束'), card);

    // ⑥ 回执到了但在目录里对不上名字（更早的宿主、或目录还没投影过来）→ 中性「已启动」，绝不谎报完成。
    await mount(page, 'result', { kind: 'activation', name: 'reviewer' }, null);
    await sleep(60);
    card = await page.evaluate(CARD);
    check('receipt without a catalog match → neutral 已启动 (not 已完成)', card.state === 'idle' && card.face === 'idle' && card.expr === 'dots' && card.circles === 3 && card.sub.includes('已启动') && !/dsc-arrive/.test(card.cls), card);

    // ⑦ 旧回执格式：meta 里直接带会话 id。
    await page.evaluate("window.__h.block = { args: { text: (k) => ({ name: 'reviewer', description: 'Review the model picker', prompt: 'Check' })[k] }, meta: { subagentId: 'child-1' } }; window.__h.reset({ sessions: { projectionsBySession: {}, byId: { 'child-1': { running: true, title: 'Picker review', projectionValues: { subagentTiming: { settledMs: 0, active: { since: Date.now() - 5000, through: Date.now() - 5000 } } } } } }, statuses: new Map([['s1', { running: true }], ['child-1', { running: true }]]) }); window.__h.mount('tool')");
    await sleep(60);
    card = await page.evaluate(CARD);
    check('legacy meta.subagentId → resolved, running', card.state === 'running' && card.sub.includes('Picker review'), card);

    // ⑧ 历史加载（挂载即 result、子会话已结束）：不播到场动画、没有本地秒表的「0秒」。
    await mount(page, 'result', { kind: 'activation', name: 'reviewer' }, { running: false, done: true });
    await sleep(80);
    card = await page.evaluate(CARD);
    const anims = await page.evaluate("window.__h.animations('#tool')");
    check('history row → no arrive animation, no phantom timer', !/dsc-arrive/.test(card.cls) && anims.length === 0 && !/0秒/.test(card.sub), { card, anims });
  } finally {
    await finish(page);
  }
  process.exit(summary());
})().catch((error) => {
  console.error(error);
  process.exit(2);
});
