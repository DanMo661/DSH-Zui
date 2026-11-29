// 活动胶囊生命周期：idle → live → summary（活动一停就出总结，常驻）→ 下一轮只把明细收进历史；
// 含出退场动画定格取证，以及「总结从持久数据推导」的一组用例（刷新 / 切会话 / 派发节点 / 历史边界）。
'use strict';
const { open, check, summary, sleep, finish } = require('./cdp.cjs');

const PRELUDE = require('./fixtures.cjs');

const cap0 = (page) => page.evaluate('window.__cap()');

// 两个回合的时间线：回合 1（早已结束）+ 回合 2（刚结束），开头都有真实用户消息。
const twoTurns = () => {
  const now = Date.now();
  return [
    { id: 1, user: true, start: now - 3600000, end: now - 30000, status: 'closed' },
    { id: 2, user: true, start: now - 20000, end: now - 1000, status: 'closed' },
  ];
};
const ESCAPE = "document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))";

async function suite1() {
  const page = await open('dock');
  try {
    await page.evaluate(PRELUDE);
    const cap = () => cap0(page);

    // S0a 遮蔽：同 id（todo）的宿主面板被更低 priority 的本插件条目压住，页面上不该出现宿主面板。
    const winners = await page.evaluate("window.__h.winners('conversation.input.dock')");
    const hostPanel = await page.evaluate("Boolean(document.getElementById('host-todo'))");
    check('dock election: plugin entry shadows the host todo panel in the same cell', winners.length === 1 && winners[0].id === 'todo' && winners[0].priority === -1 && hostPanel === false, { winners, hostPanel });

    // S0b 英文界面：标签、aria 文案、总结标题都走 en 词典。
    await page.evaluate("window.__h.lang = 'en'");
    await page.evaluate("window.__scenario({ running: true, agents: [{ id: 'e1', running: true }] })");
    await sleep(80);
    let en = await cap();
    check('en: live capsule reads Active', en.label === 'Active' && en.aria === 'Agent activity: Active 1', en);
    await page.evaluate("window.__scenario({ running: true, agents: [{ id: 'e1', done: true }] })");
    await sleep(520);
    en = await cap();
    check('en: summary reads Done with an English dialog title', en.mode === 'summary' && en.label === 'Done' && en.title === 'Turn summary' && en.aria === 'Agent activity: Done 1', en);
    await page.evaluate("window.__h.lang = 'zh'");
    await page.evaluate('window.__scenario({ running: true })');
    await sleep(340);
    await page.evaluate('window.__scenario({ running: false })');
    await sleep(80);

    // S0 空闲、没有任何活动：不画。
    await page.evaluate('window.__scenario({ running: false })');
    await sleep(80);
    check('idle + nothing at all → no capsule', (await cap()).present === false);

    // S1 回合进行中，a1 在跑：live，入场动画。
    await page.evaluate("window.__scenario({ running: true, agents: [{ id: 'a1', running: true }] })");
    await sleep(60);
    let c = await cap();
    check('agent running → live capsule', c.present && c.mode === 'live' && c.phase === 'enter' && c.label === '活跃中' && c.count === '1' && c.faces.join() === 'running', c);
    const enter0 = await page.evaluate("window.__h.seek('#dock .dsc-presence', 'dsc-dock-in', 0)");
    const enter260 = await page.evaluate("window.__h.seek('#dock .dsc-presence', 'dsc-dock-in', 260)");
    check('enter keyframe @0ms = opacity 0, translateY(32px) scale(.96)', enter0 && enter0.opacity === '0' && enter0.transform === 'matrix(0.96, 0, 0, 0.96, 0, 32)', enter0);
    check('enter keyframe @260ms = fully shown', enter260 && enter260.opacity === '1' && (enter260.transform === 'none' || enter260.transform === 'matrix(1, 0, 0, 1, 0, 0)'), enter260);
    const timing = await page.evaluate("window.__h.animations('#dock .dsc-presence')");
    check('enter timing = 260ms cubic-bezier(.23,1,.32,1)', timing.some((a) => a.name === 'dsc-dock-in' && a.duration === 260 && a.ease === 'cubic-bezier(0.23, 1, 0.32, 1)'), timing);
    await page.shot('dock-01-live');

    // S2 两个在跑：计数 2。
    await page.evaluate("window.__scenario({ running: true, agents: [{ id: 'a1', running: true }, { id: 'a2', running: true }] })");
    await sleep(60);
    c = await cap();
    check('two running → count 2, no re-enter', c.count === '2' && c.faces.length === 2 && c.phase === 'enter', c);

    // S3 a1 完成、a2 还在跑：仍 live，计数 1。
    await page.evaluate("window.__scenario({ running: true, agents: [{ id: 'a1', done: true }, { id: 'a2', running: true }] })");
    await sleep(60);
    c = await cap();
    check('one done one running → live count 1', c.mode === 'live' && c.count === '1' && c.faces.join() === 'running', c);

    // S4 全部停下、回合还在跑：总结立刻出现（ZCode「当前轮全部结束」→ 已完成 N，不等回合收尾）。
    // live → summary 是顺序编排：旧胶囊先退场（180ms）新胶囊再进场。
    await page.evaluate("window.__scenario({ running: true, agents: [{ id: 'a1', done: true }, { id: 'a2', done: true }] })");
    await sleep(40);
    c = await cap();
    check('all agents done, turn still running → live capsule exits first', c.present && c.phase === 'exit' && c.presence === 'live' && c.inert === true, c);
    const exit0 = await page.evaluate("window.__h.seek('#dock .dsc-presence', 'dsc-dock-out', 0)");
    const exit180 = await page.evaluate("window.__h.seek('#dock .dsc-presence', 'dsc-dock-out', 180)");
    check('exit keyframe @0ms = shown', exit0 && exit0.opacity === '1', exit0);
    check('exit keyframe @180ms = opacity 0, translateY(32px) scale(.97)', exit180 && exit180.opacity === '0' && exit180.transform === 'matrix(0.97, 0, 0, 0.97, 0, 32)', exit180);
    await sleep(300);
    c = await cap();
    check('…then the summary lands without waiting for the turn to end', c.present && c.mode === 'summary' && c.phase === 'enter' && c.label === '已完成' && c.count === '2' && c.faces.join() === 'done,done', c);
    await page.evaluate("window.__h.seek('#dock .dsc-presence', 'dsc-dock-in', 260)");
    await page.shot('dock-02-summary');

    // S5 回合结束：总结原地不动（没有新的状态切换，不出场也不重播入场）。
    await page.evaluate("window.__scenario({ running: false, agents: [{ id: 'a1', done: true }, { id: 'a2', done: true }] })");
    await sleep(40);
    c = await cap();
    check('turn ended → the summary stays put (no exit)', c.mode === 'summary' && c.count === '2' && c.phase !== 'exit', c);
    await page.evaluate("window.__h.click('#dock .dsc-capsule')");
    await sleep(80);
    c = await cap();
    check('summary popover lists this turn only', c.popover && c.popover.includes('本轮共用了：子智能体 2 · 后台任务 0 · 工作流 0') && c.popover.includes('Task a1') && c.popover.includes('Task a2') && c.popover.includes('子智能体目录') && !c.popover.includes('更早完成'), c.popover);
    await page.shot('dock-03-summary-popover');
    await page.evaluate(ESCAPE);
    await sleep(60);

    // S6 下一轮发送（新回合、带真实用户消息）：总结不清——明细收进历史，胶囊停在「已完成 N」，
    // 浮层里只剩目录（ZCode：仅剩历史目录，无顶部空白分割线）。
    await page.evaluate(`window.__scenario({ running: true, turns: ${JSON.stringify(twoTurns())}, agents: [{ id: 'a1', done: true }, { id: 'a2', done: true }] })`);
    await sleep(340);
    c = await cap();
    check('next send keeps the summary: a1/a2 are history now, capsule stays 已完成 2', c.mode === 'summary' && c.label === '已完成' && c.count === '2' && c.phase !== 'exit', c);
    await page.evaluate("window.__h.click('#dock .dsc-capsule')");
    await sleep(80);
    c = await cap();
    check('history-only popover: directories, no per-turn summary line, no detail rows', c.popover && c.popover.includes('子智能体目录') && !c.popover.includes('本轮共用了') && !c.popover.includes('更早完成') && !c.popover.includes('Task '), c.popover);
    await page.shot('dock-05-history-only');
    await page.evaluate(ESCAPE);
    await sleep(60);

    // S7 没用智能体的一轮结束：上一份总结照旧在（跟待办胶囊一样常驻）。
    await page.evaluate(`(() => { const turns = ${JSON.stringify(twoTurns())}; turns[1].end = Date.now() - 500; window.__scenario({ running: false, turns, agents: [{ id: 'a1', done: true }, { id: 'a2', done: true }] }); })()`);
    await sleep(340);
    c = await cap();
    check('an agent-free turn ends → the earlier summary persists', c.mode === 'summary' && c.count === '2', c);

    // S8 只有命令在跑：命令不点亮胶囊（否则每跑一条命令胶囊就弹上来又沉下去）。
    await page.evaluate("window.__scenario({ running: true, commands: [{ running: true, detail: 'git status' }] })");
    await sleep(340);
    check('running command alone → no capsule (commands never light it)', (await cap()).present === false);
    // 胶囊因子智能体在场时，运行中的命令列在 live 浮层里。
    await page.evaluate("window.__scenario({ running: true, agents: [{ id: 'a7', running: true }], commands: [{ running: true, detail: 'git status' }] })");
    await sleep(80);
    c = await cap();
    check('agent + running command → live, count counts agents only', c.mode === 'live' && c.count === '1', c);
    await page.evaluate("window.__h.click('#dock .dsc-capsule')");
    await sleep(60);
    c = await cap();
    check('running command listed in live popover', c.popover && c.popover.includes('Bash') && c.popover.includes('git status'), c.popover);
    await page.evaluate("window.__h.click('#dock .dsc-capsule')");
    await page.evaluate("window.__scenario({ running: false, commands: [{ running: false, detail: 'git status' }] })");
    await sleep(340);
    check('finished commands alone → no summary', (await cap()).present === false);

    // S9 后台任务：在跑 live；完成后进总结；失败 → 失败。
    await page.evaluate("window.__scenario({ running: true, jobs: [{ id: 'j1', status: 'running' }] })");
    await sleep(60);
    c = await cap();
    check('live job → live capsule', c.mode === 'live' && c.count === '1', c);
    await page.evaluate("window.__scenario({ running: false, jobs: [{ id: 'j1', status: 'completed' }] })");
    // live → summary 是顺序编排：旧胶囊先退场（180ms）新胶囊再进场。
    await sleep(40);
    c = await cap();
    check('live → summary: old capsule exits first (no overlap)', c.phase === 'exit' && c.presence === 'live', c);
    await sleep(320);
    c = await cap();
    check('completed job after turn → summary 已完成 1', c.mode === 'summary' && c.phase === 'enter' && c.presence === 'summary' && c.label === '已完成' && c.count === '1', c);
    await page.evaluate("window.__scenario({ running: false, jobs: [{ id: 'j1', status: 'failed' }] })");
    await sleep(60);
    c = await cap();
    check('failed job → summary 失败', c.label === '失败', c);

    // S10 只有没正常收尾的子智能体 → 已停止。
    await page.evaluate('window.__scenario({ running: false })');
    await sleep(340);
    await page.evaluate("window.__scenario({ running: true, agents: [{ id: 'a9', running: true }] })");
    await sleep(60);
    await page.evaluate("window.__scenario({ running: false, agents: [{ id: 'a9', done: false }] })");
    await sleep(460);
    c = await cap();
    check('only stopped agents → summary 已停止', c.mode === 'summary' && c.label === '已停止' && c.count === '1', c);

    // S11 页面加载到一份跑过智能体的历史（刷新 / 重开旧会话）：总结直接在，不播入场
    // （ZCode AnimatePresence initial={false}）。
    await page.evaluate("window.__h.mount('blank')");
    await page.evaluate("window.__scenario({ running: false, agents: [{ id: 'old1', done: true }, { id: 'old2', done: true }] })");
    await page.evaluate("window.__h.mount('dock')");
    await sleep(80);
    c = await cap();
    const mountAnims = await page.evaluate("window.__h.animations('#dock .dsc-presence')");
    check('page load onto a finished agent turn → summary is there, no enter animation', c.mode === 'summary' && c.count === '2' && mountAnims.length === 0, { c, mountAnims });

    // S11b 子会话摘要还没到（结局未知）：回合还在跑就不算（多半是刚派发还没起跑），回合结束了按成功算。
    await page.evaluate("window.__scenario({ running: true, agents: [{ id: 'fresh1' }] })");
    await sleep(460);
    check('unknown outcome in an open turn → not counted yet', (await cap()).present === false);
    await page.evaluate("window.__scenario({ running: false, agents: [{ id: 'fresh1' }] })");
    await sleep(80);
    c = await cap();
    check('unknown outcome once the turn is closed → counted as completed', c.mode === 'summary' && c.label === '已完成' && c.count === '1' && c.faces.join() === 'done', c);

    // S12 同一帧里「最后一个子智能体完成」+「回合结束」：旧胶囊先退场再进总结，任何一帧都只有一枚。
    await page.evaluate("window.__scenario({ running: true, agents: [{ id: 'b1', running: true }] })");
    await sleep(520);
    await page.evaluate("window.__scenario({ running: false, agents: [{ id: 'b1', done: true }] })");
    await sleep(30);
    let same = await page.evaluate("({ count: document.querySelectorAll('#dock .dsc-presence').length, phase: document.querySelector('#dock .dsc-presence').dataset.phase, who: document.querySelector('#dock .dsc-presence').dataset.presence })");
    check('same-tick live→summary: old exits first, exactly one capsule in the row', same.count === 1 && same.phase === 'exit' && same.who === 'live', same);
    await sleep(220);
    same = await page.evaluate("({ count: document.querySelectorAll('#dock .dsc-presence').length })");
    check('same-tick live→summary: still one capsule mid-transition', same.count === 1, same);
    await sleep(320);
    c = await cap();
    check('same-tick live→summary: summary landed', c.mode === 'summary' && c.phase === 'enter' && c.label === '已完成', c);
    // 入场动画播完再截最终态（上面那张截在动画中途，胶囊还是半透明缩小的）。
    await page.evaluate("window.__h.seek('#dock .dsc-presence', 'dsc-dock-in', 260)");
    await page.shot('dock-04-summary');

    // S13 切走再切回（dock 重挂）：总结从持久数据推导，照旧在，且不重播入场。
    await page.evaluate("window.__h.mount('dock')");
    await sleep(80);
    c = await cap();
    const remountAnims = await page.evaluate("window.__h.animations('#dock .dsc-presence')");
    check('dock remount → summary persists without an enter animation', c.mode === 'summary' && c.count === '1' && remountAnims.length === 0, { c, remountAnims });

    // S14 浮层开着时胶囊退场：浮层跟着收起，不留悬空面板。
    await page.evaluate("window.__h.click('#dock .dsc-capsule')");
    await sleep(60);
    check('popover opens from summary capsule', Boolean((await cap()).popover));
    await page.evaluate('window.__scenario({ running: true })');
    await sleep(340);
    const gone = await page.evaluate("({ capsule: Boolean(document.querySelector('#dock .dsc-capsule')), popover: Boolean(document.querySelector('.dsc-popover')) })");
    check('capsule exits → popover closes with it', !gone.capsule && !gone.popover, gone);

    // S14b 浮层内容变高：水平位置冻结，底边仍贴着胶囊——不往下盖住胶囊和输入框。
    const many = Array.from({ length: 7 }, (item, index) => ({ running: false, detail: 'cmd-' + index, time: Date.now() - 60000 }));
    await page.evaluate(`window.__scenario({ running: true, jobs: [{ id: 'bg2', status: 'running', label: 'sleep 100' }], commands: ${JSON.stringify(many)} })`);
    await sleep(450);
    await page.evaluate(`window.__scenario({ running: false, jobs: [{ id: 'bg2', status: 'completed', label: 'sleep 100' }], commands: ${JSON.stringify(many)} })`);
    await sleep(750);
    await page.evaluate("window.__h.click('#dock .dsc-capsule')");
    await sleep(150);
    const before = await page.evaluate("({ pop: window.__h.rect('.dsc-popover'), cap: window.__h.rect('#dock .dsc-capsule') })");
    await page.evaluate("window.__h.clickText('.dsc-popover button', '命令目录')");
    await sleep(300);
    const after = await page.evaluate("({ pop: window.__h.rect('.dsc-popover'), cap: window.__h.rect('#dock .dsc-capsule') })");
    const gap = after.cap.top - (after.pop.top + after.pop.height);
    check('taller content keeps its bottom edge on the capsule (8px gap), left edge frozen', after.pop.height > before.pop.height + 20 && Math.abs(gap - 8) <= 1.5 && after.pop.left === before.pop.left, { before, after, gap });

    // S14c 触发器平移、尺寸不变（输入区上方多出一行）：已打开的浮层要跟着走。
    await page.evaluate("(() => { const sp = document.createElement('div'); sp.id = 'spacer'; sp.style.height = '120px'; document.body.insertBefore(sp, document.getElementById('root')); })()");
    await sleep(150);
    const moved = await page.evaluate("({ pop: window.__h.rect('.dsc-popover'), cap: window.__h.rect('#dock .dsc-capsule') })");
    const movedGap = moved.cap.top - (moved.pop.top + moved.pop.height);
    check('trigger translating without resizing → open popover follows it', Math.abs((moved.pop.top - after.pop.top) - 120) <= 1.5 && Math.abs(movedGap - 8) <= 1.5, { after, moved, movedGap });
    await page.evaluate("document.getElementById('spacer').remove()");
    await sleep(150);
    await page.evaluate(ESCAPE);
    await sleep(150);

    // S14d 胶囊入场动画进行中就点开：浮层最终贴着动画结束后的位置，而不是动画中途的某一帧。
    await page.evaluate("window.__scenario({ running: true, agents: [{ id: 'q1', running: true }] })");
    await sleep(520);
    await page.evaluate("window.__h.click('#dock .dsc-capsule')");
    await sleep(800);
    const mid = await page.evaluate("({ pop: window.__h.rect('.dsc-popover'), cap: window.__h.rect('#dock .dsc-capsule') })");
    const midGap = mid.cap.top - (mid.pop.top + mid.pop.height);
    check('opened mid-enter-animation → popover settles on the resting capsule position', Math.abs(midGap - 8) <= 1.5, { mid, midGap });
    await page.evaluate(ESCAPE);
    await sleep(150);

    // S20 切走期间跑过一轮（无人值守）：切回后新一轮的子智能体是本轮明细，上一轮成功的收进历史——
    // 数字 = 本轮成功 + 更早成功（ZCode completedActivityCount），明细只列本轮。
    await page.evaluate("window.__scenario({ running: true, agents: [{ id: 'a1', running: true }, { id: 'a2', running: true }] })");
    await sleep(520);
    await page.evaluate("window.__scenario({ running: false, agents: [{ id: 'a1', done: true }, { id: 'a2', done: true }] })");
    await sleep(750);
    c = await cap();
    check('precondition: summary of two before leaving', c.mode === 'summary' && c.count === '2', c);
    await page.evaluate("window.__h.mount('blank')");
    await sleep(100);
    await page.evaluate(`(() => { const now = Date.now(); window.__scenario({ running: false, turns: ${JSON.stringify(twoTurns())}, agents: [{ id: 'a1', done: true }, { id: 'a2', done: true }, { id: 'a9', done: true, createdAt: now - 10000 }] }); })()`);
    await page.evaluate("window.__h.mount('dock')");
    await sleep(750);
    c = await cap();
    check('unattended turn while away → count = this turn 1 + earlier 2', c.mode === 'summary' && c.count === '3', c);
    await page.evaluate("window.__h.click('#dock .dsc-capsule')");
    await sleep(80);
    c = await cap();
    check('…details list only the newer turn; earlier successes on their own line', c.popover && c.popover.includes('子智能体 1 · 后台任务 0 · 工作流 0') && c.popover.includes('更早完成：子智能体 2') && c.popover.includes('Task a9') && !c.popover.includes('Task a1') && !c.popover.includes('Task a2'), c.popover);
    await page.evaluate(ESCAPE);
    await sleep(60);

    // S23 离开期间只跑过命令：先把活动清空（一轮什么都没用），再离开；
    // 期间一条前台命令起落（任务开始于离开之后），切回后不该有任何胶囊。
    await page.evaluate('window.__scenario({ running: true })');
    await sleep(340);
    await page.evaluate('window.__scenario({ running: false })');
    await sleep(340);
    check('precondition: nothing to summarise before leaving', (await cap()).present === false);
    await page.evaluate("window.__h.mount('blank')");
    await sleep(300);
    await page.evaluate("(() => { const now = Date.now(); const startedAt = now - 200; window.__scenario({ running: false, commands: [{ running: false, detail: 'ls', time: startedAt + 50 }], jobs: [{ id: 'fgx', status: 'completed', label: 'ls', startedAt, finishedAt: now - 50 }] }); })()");
    await page.evaluate("window.__h.mount('dock')");
    await sleep(750);
    check('unattended turn with foreground commands only → no capsule on return', (await cap()).present === false);

    // S23b 离开前有旧总结，离开期间开了一个只跑命令的新回合：那是下一轮——旧明细收进历史，
    // 胶囊停在「已完成 1」（常驻，不作废）。
    await page.evaluate("window.__scenario({ running: true, agents: [{ id: 'b5', running: true }] })");
    await sleep(340);
    await page.evaluate("window.__scenario({ running: false, agents: [{ id: 'b5', done: true }] })");
    await sleep(750);
    check('precondition: one summarised agent before leaving', (await cap()).count === '1');
    await page.evaluate("window.__h.mount('blank')");
    await sleep(300);
    await page.evaluate(`(() => { const now = Date.now(); const startedAt = now - 200; window.__scenario({ running: false, turns: ${JSON.stringify(twoTurns())}, agents: [{ id: 'b5', done: true }], commands: [{ running: false, detail: 'ls', time: startedAt + 50, turn: 2 }], jobs: [{ id: 'fgx', status: 'completed', label: 'ls', startedAt, finishedAt: now - 50 }] }); })()`);
    await page.evaluate("window.__h.mount('dock')");
    await sleep(750);
    c = await cap();
    check('agent-free turn after a summary → history keeps 已完成 1 (not dropped)', c.mode === 'summary' && c.count === '1', c);

    // S24 被提升为后台的命令在离开期间结束 → 算进总结。时间线按真实情况：离开后起跑，
    // 调用 300ms 后超时结算，任务又继续跑了 5 秒以上（超过宽限期）才结束——所以这里要真等。
    await page.evaluate("window.__h.mount('blank')");
    await sleep(6600);
    await page.evaluate("(() => { const now = Date.now(); const startedAt = now - 6400; window.__scenario({ running: false, commands: [{ running: false, detail: 'npm test', time: startedAt + 300 }], jobs: [{ id: 'pr1', status: 'completed', label: 'npm test', startedAt, finishedAt: now - 100 }] }); })()");
    await page.evaluate("window.__h.mount('dock')");
    await sleep(750);
    c = await cap();
    check('promoted (timed-out) command that finished while away → counted as an activity', c.mode === 'summary' && c.count === '1' && c.faces.length === 0, c);

    // S22 前台调用的宽限窗口：刚结算的同命令任务不算活动；结算已久还在跑的（被提升为后台）算；后台调用算。
    await page.evaluate("window.__scenario({ running: true, commands: [{ running: false, detail: 'npm test', time: Date.now() - 1000 }], jobs: [{ id: 'fg9', status: 'running', label: 'npm test' }] })");
    await sleep(520);
    check('job of a call that settled a second ago → not an activity', (await cap()).present === false);
    await page.evaluate("window.__scenario({ running: true, commands: [{ running: false, detail: 'npm test', time: Date.now() - 20000 }], jobs: [{ id: 'fg9', status: 'running', label: 'npm test', startedAt: Date.now() - 30000 }] })");
    await sleep(80);
    c = await cap();
    check('job still running long after its call settled (promoted) → activity', c.mode === 'live' && c.count === '1', c);
    await page.evaluate("window.__scenario({ running: true, commands: [{ running: false, detail: 'sleep 100', background: true, time: Date.now() - 500 }], jobs: [{ id: 'bg3', status: 'running', label: 'sleep 100' }] })");
    await sleep(80);
    c = await cap();
    check('run_in_background call → its running job is an activity', c.mode === 'live' && c.count === '1', c);
    await page.evaluate('window.__scenario({ running: true })');
    await sleep(340);

    // S28 宽限到期自动转活动（名册静止）：同命令的前台调用 2 秒前结算，任务还在跑；
    // 不碰任何状态，约 3 秒后它自己变成活动。
    await page.evaluate("(() => { const now = Date.now(); window.__scenario({ running: true, commands: [{ running: false, detail: 'npm test', time: now - 2000 }], jobs: [{ id: 'g1', status: 'running', label: 'npm test', startedAt: now - 5000 }] }); })()");
    await sleep(1000);
    check('within the grace window the job is hidden', (await cap()).present === false);
    await sleep(3400);
    c = await cap();
    check('once the grace expires the job becomes an activity on its own (no roster update)', c.mode === 'live' && c.count === '1', c);
    await page.evaluate('window.__scenario({ running: true })');
    await sleep(340);

    // S29 后台调用优先认领：同命令的前台调用还开着 / 刚结算，但任务对得上一条 run_in_background 调用 → 算活动。
    await page.evaluate("(() => { const now = Date.now(); window.__scenario({ running: true, commands: [{ running: true, detail: 'npm test', time: now - 3000 }, { running: false, detail: 'npm test', background: true, time: now - 1000 }], jobs: [{ id: 'bgx', status: 'running', label: 'npm test', startedAt: now - 1200 }] }); })()");
    await sleep(80);
    c = await cap();
    check('run_in_background ack wins over an open foreground call with the same command', c.mode === 'live' && c.count === '1', c);
    await page.evaluate("(() => { const now = Date.now(); window.__scenario({ running: true, commands: [{ running: false, detail: 'npm test', time: now - 1000 }, { running: false, detail: 'npm test', background: true, time: now - 900 }], jobs: [{ id: 'bgy', status: 'running', label: 'npm test', startedAt: now - 1100 }] }); })()");
    await sleep(80);
    c = await cap();
    check('run_in_background ack wins over a just-settled foreground call with the same command', c.mode === 'live' && c.count === '1', c);
    await page.evaluate('window.__scenario({ running: true })');
    await sleep(340);

    // S30 名册里的空行不让整条 dock 退到兜底。
    await page.evaluate("window.__scenario({ running: true, jobs: [{ id: 'n1', status: 'running', label: 'sleep 100' }] }); window.__h.set({ rows: { s1: [null, { id: 'n1', label: 'sleep 100', kind: 'pwsh', status: 'running', startedAt: Date.now() - 8000 }] } })");
    await sleep(150);
    c = await cap();
    const fallback = await page.evaluate("Boolean(document.querySelector('[data-dsc-fallback]'))");
    check('null rows in the job roster are ignored (no fallback capsule)', !fallback && c.mode === 'live' && c.count === '1', { mode: c.mode, count: c.count, fallback });
    await page.evaluate('window.__scenario({ running: true })');
    await sleep(340);

    // S15 减弱动态效果：不出不退动画，直接出现 / 消失。
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await page.evaluate("window.__scenario({ running: true, agents: [{ id: 'c1', running: true }] })");
    await sleep(40);
    const still = await page.evaluate("window.__h.animations('#dock .dsc-presence')");
    check('reduced motion → no enter animation', still.length === 0, still);
    await page.evaluate('window.__scenario({ running: true })');
    await sleep(40);
    check('reduced motion → exit is immediate (no 180ms wait)', (await cap()).present === false);
    await page.send('Emulation.setEmulatedMedia', { features: [] });

    // S17 前台 shell 调用：宿主把它登记成一条任务（label = 命令，任务在调用起跑后随即登记），
    // 对话里对应的根工具调用还开着 → 不算活动。
    await page.evaluate("window.__scenario({ running: true, commands: [{ running: true, detail: 'git status' }], jobs: [{ id: 'fg1', status: 'running', label: 'git status', startedAt: Date.now() - 1900 }] })");
    await sleep(80);
    check('foreground shell job (paired with an open tool call) → no capsule', (await cap()).present === false);

    // S18 真后台任务 + 前台调用并存：只数后台那条，浮层也只列它。
    await page.evaluate("window.__scenario({ running: true, commands: [{ running: true, detail: 'git status' }], jobs: [{ id: 'fg1', status: 'running', label: 'git  status', startedAt: Date.now() - 1900 }, { id: 'bg1', status: 'running', label: 'sleep 100' }] })");
    await sleep(80);
    c = await cap();
    check('background job beside a foreground call → live counts the background job only', c.mode === 'live' && c.count === '1', c);
    await page.evaluate("window.__h.click('#dock .dsc-capsule')");
    await sleep(60);
    c = await cap();
    check('popover lists the background job, not the foreground one', c.popover && c.popover.includes('sleep 100') && !c.popover.includes('job fg1'), c.popover);
    await page.evaluate("window.__h.click('#dock .dsc-capsule')");
    await sleep(200);

    // S25 同一命令先后各跑一次：更早另起的后台任务在跑，之后同一命令的前台调用还开着 → 后台那条不能被前台调用吞掉。
    await page.evaluate("(() => { const now = Date.now(); window.__scenario({ running: true, commands: [{ running: true, detail: 'npm test', time: now - 1000 }], jobs: [{ id: 'bg9', status: 'running', label: 'npm test', startedAt: now - 8000 }] }); })()");
    await sleep(340);
    c = await cap();
    check('background job sharing its command with a later open foreground call → stays an activity', c.mode === 'live' && c.count === '1', c);

    // S26 两击确认的后台任务停止按钮：进入确认态时读屏文案也变成「确认停止」。
    await page.evaluate("window.__h.click('#dock .dsc-capsule')");
    await sleep(150);
    const stopBefore = await page.evaluate("(document.querySelector('.dsc-popover .dsc-stop') || {}).getAttribute ? document.querySelector('.dsc-popover .dsc-stop').getAttribute('aria-label') : null");
    await page.evaluate("document.querySelector('.dsc-popover .dsc-stop').click()");
    await sleep(60);
    const stopAfter = await page.evaluate("(document.querySelector('.dsc-popover .dsc-stop') || {}).getAttribute ? document.querySelector('.dsc-popover .dsc-stop').getAttribute('aria-label') : null");
    check('two-step stop: armed state announces 确认停止', stopBefore === '停止' && stopAfter === '确认停止', { stopBefore, stopAfter });
    await page.evaluate('window.__scenario({ running: true })');
    await sleep(340);

    // S27 窗口变窄：冻结的水平位置也要夹回视口内。
    await page.evaluate("window.__scenario({ running: true, jobs: [{ id: 'bg7', status: 'running', label: 'sleep 100' }] })");
    await sleep(400);
    await page.evaluate("window.__h.click('#dock .dsc-capsule')");
    await sleep(200);
    await page.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 700, deviceScaleFactor: 1, mobile: false });
    await sleep(250);
    const narrow = await page.evaluate("window.__h.rect('.dsc-popover')");
    check('narrowing the viewport re-clamps the frozen horizontal position', narrow && narrow.left >= 12 && narrow.left + narrow.width <= 360 - 12 + 0.5, narrow);
    await page.send('Emulation.setDeviceMetricsOverride', { width: 900, height: 700, deviceScaleFactor: 1, mobile: false });
    await page.evaluate(ESCAPE);
    await sleep(150);
    await page.evaluate('window.__scenario({ running: true })');
    await sleep(340);

    // S19 工作流运行自己登记的 workflow 任务：已由 workflow-run 节点表示，不重复计数。
    await page.evaluate("window.__scenario({ running: true, workflows: [{ status: 'running', name: 'Release' }], jobs: [{ id: 'wfjob', kind: 'workflow', status: 'running', label: 'Release' }] })");
    await sleep(80);
    c = await cap();
    check('workflow job + workflow-run node → counted once', c.mode === 'live' && c.count === '1', c);
    await page.evaluate('window.__scenario({ running: true })');
    await sleep(300);
  } finally {
    await finish(page);
  }
}

// S16 页面在回合中途加载：挂载时子智能体已在跑——照常 live，停下出总结。
async function suite2() {
  const page = await open('dock');
  try {
    await page.evaluate(PRELUDE.replace("window.__h.mount('dock');", ''));
    await page.evaluate("window.__scenario({ running: true, agents: [{ id: 'm1', running: true }] })");
    await page.evaluate("window.__h.mount('dock')");
    await sleep(60);
    let c = await cap0(page);
    check('mid-turn page load → live capsule for already-running agents', c.mode === 'live' && c.count === '1', c);
    await page.evaluate("window.__scenario({ running: false, agents: [{ id: 'm1', done: true }] })");
    await sleep(460);
    c = await cap0(page);
    check('mid-turn page load → summary once the agents stop', c.mode === 'summary' && c.count === '1', c);
  } finally {
    await finish(page);
  }
}

// S31 jobs 服务晚到 / 撤离：dock 只注册一次，条目自己重渲染（不重挂 → 不重放入场动画、不在垂死的 fiber 上留条目）。
async function suite3() {
  const page = await open('nojobs');
  try {
    await page.evaluate(PRELUDE);
    const cap = () => cap0(page);
    let c;
    await page.evaluate("window.__scenario({ running: true, jobs: [{ id: 'j1', status: 'running', label: 'sleep 100' }] })");
    await sleep(120);
    check('without the jobs service a running job shows no capsule', (await cap()).present === false);
    await page.evaluate("window.__h.set({ todos: [{ content: 'hold', status: 'pending' }] })");
    await sleep(120);
    await page.evaluate("(function () { window.__todoNode = document.querySelector('#dock .dsc-capsule'); return true; })()");
    await page.evaluate("window.__h.provide('jobs')");
    await sleep(400);
    c = await cap();
    const same = await page.evaluate("document.getElementById('dock').contains(window.__todoNode)");
    check('jobs arriving late lights the capsule', c.mode === 'live' && c.count === '1', c);
    check('…without remounting the dock (same todo capsule node)', same === true, { same });
    await page.evaluate("window.__h.withdraw('jobs')");
    await sleep(400);
    const sameAfter = await page.evaluate("document.getElementById('dock').contains(window.__todoNode)");
    check('jobs going away hides the capsule, still the same dock instance', (await cap()).present === false && sameAfter === true, { sameAfter });
  } finally {
    await finish(page, 'jobs late');
  }
}

// S32–S41 总结从持久数据推导：派发节点、失败派发、历史边界、系统续跑、滚出窗口、重新派发、旧宿主降级。
async function suite4() {
  const page = await open('dock');
  try {
    await page.evaluate(PRELUDE);
    const cap = () => cap0(page);
    const run = (body) => page.evaluate(`(() => { window.__scenario(Object.assign({ running: false, turns: ${JSON.stringify(twoTurns())} }, ${body})); })()`);
    let c;

    // S32 目录还没加载到：只凭对话里的 subagent_fork 派发回执（activation）也能算进本轮。
    await run("{ dispatches: [{ tool: 'subagent_fork', name: 'reviewer', time: Date.now() - 5000 }] }");
    await sleep(80);
    c = await cap();
    check('dispatch receipt without a catalog entry (subagent_fork) → counted once its turn is closed', c.mode === 'summary' && c.count === '1' && c.faces.join() === 'done', c);
    await page.evaluate("window.__h.click('#dock .dsc-capsule')");
    await sleep(80);
    c = await cap();
    check('anonymous dispatch row: labelled by name, no open action, no mode label', c.popover && c.popover.includes('reviewer') && !c.popover.includes('打开子智能体会话') && !c.popover.includes('模式未知') && c.popover.includes('已完成'), c.popover);
    await page.evaluate(ESCAPE);
    await sleep(60);

    // S33 派发即失败：失败 N + 哭丧脸 + 失败徽标；被中断的派发算已停止。
    await run("{ dispatches: [{ name: 'broken', failed: true, time: Date.now() - 5000 }] }");
    await sleep(80);
    c = await cap();
    check('failed dispatch → 失败 1 with a failed face', c.mode === 'summary' && c.label === '失败' && c.count === '1' && c.faces.join() === 'failed', c);
    const sad = await page.evaluate("({ expression: document.querySelector('#dock .dsc-capsule .dsc-face[data-state=failed]').dataset.expression, disc: getComputedStyle(document.querySelector('#dock .dsc-capsule .dsc-face[data-state=failed] > g:last-of-type > circle:nth-of-type(2)')).fill })");
    check('failed face: sad eyes + error-coloured badge (ZCode AgentResultBadge failed)', sad.expression === 'sad' && sad.disc === 'rgb(239, 68, 68)', sad);
    await page.shot('dock-06-failed-dispatch');
    await run("{ dispatches: [{ name: 'cancelled', failed: true, interrupted: true, time: Date.now() - 5000 }] }");
    await sleep(80);
    c = await cap();
    check('interrupted dispatch → 已停止 1', c.label === '已停止' && c.count === '1' && c.faces.join() === 'ended', c);

    // S34 本轮失败优先于更早的成功；更早的失败 / 停止不翻旧账。
    await run("{ agents: [{ id: 'ok1', done: true }, { id: 'bad1', done: false }], dispatches: [{ name: 'broken', failed: true, time: Date.now() - 5000 }] }");
    await sleep(80);
    c = await cap();
    check('this turn failed + earlier successes → 失败 1 (failure wins, only this turn’s failures count)', c.label === '失败' && c.count === '1', c);
    await run("{ agents: [{ id: 'ok1', done: true }, { id: 'bad1', done: false }] }");
    await sleep(80);
    c = await cap();
    check('an earlier stopped agent is not a failure any more; earlier success still counts → 已完成 1', c.label === '已完成' && c.count === '1', c);

    // S35 只剩历史目录：更早的子智能体全被停掉、没有成功 → 已完成 0，浮层只有目录。
    await run("{ agents: [{ id: 'bad1', done: false }] }");
    await sleep(80);
    c = await cap();
    check('only stopped history + a directory → 已完成 0 (not dropped, not 活跃)', c.mode === 'summary' && c.label === '已完成' && c.count === '0', c);
    await page.evaluate("window.__h.click('#dock .dsc-capsule')");
    await sleep(80);
    c = await cap();
    check('history-only popover → directory rows only', c.popover && c.popover.includes('子智能体目录') && !c.popover.includes('本轮共用了') && !c.popover.includes('更早完成') && !c.popover.includes('Task '), c.popover);
    await page.evaluate(ESCAPE);
    await sleep(60);

    // S36 仅终端历史（更早只有后台任务）：不画。
    await run("{ jobs: [{ id: 'old', status: 'completed', startedAt: Date.now() - 100000, finishedAt: Date.now() - 90000 }] }");
    await sleep(340);
    check('only an earlier background job → no capsule (Bash success belongs to its own turn)', (await cap()).present === false);

    // S37 系统续跑开的回合（没有真实用户消息）不推进边界：上一轮的明细还是本轮。
    await page.evaluate("(() => { const now = Date.now(); window.__scenario({ running: false, turns: [{ id: 1, user: true, start: now - 3600000, end: now - 30000, status: 'closed' }, { id: 2, start: now - 20000, end: now - 1000, status: 'closed' }], agents: [{ id: 'sys1', done: true }] }); })()");
    await sleep(80);
    c = await cap();
    check('system-continued turn without a user message → the earlier details stay current (已完成 1)', c.mode === 'summary' && c.count === '1', c);
    await page.evaluate("window.__h.click('#dock .dsc-capsule')");
    await sleep(80);
    c = await cap();
    check('…with the per-turn summary line still shown', c.popover && c.popover.includes('本轮共用了：子智能体 1') && c.popover.includes('Task sys1'), c.popover);
    await page.evaluate(ESCAPE);
    await sleep(60);

    // S38 重新派发上一轮的子智能体（同名续接）：它回到本轮明细，按最新结局算。
    await run("{ agents: [{ id: 'ok1', name: 'worker', done: false }], dispatches: [{ name: 'worker', time: Date.now() - 5000, turn: 2 }] }");
    await sleep(80);
    c = await cap();
    check('re-dispatching an earlier child this turn → back in this turn’s details with its latest outcome', c.label === '已停止' && c.count === '1', c);
    await page.evaluate("window.__h.click('#dock .dsc-capsule')");
    await sleep(80);
    c = await cap();
    check('…listed in the details (Task ok1)', c.popover && c.popover.includes('Task ok1'), c.popover);
    await page.evaluate(ESCAPE);
    await sleep(60);

    // S39 滚出对话窗口的历史：创建时间早于已加载最早回合 → 历史（成功计数，不进明细）。
    await page.evaluate("(() => { const now = Date.now(); window.__scenario({ running: false, turns: [{ id: 5, user: true, start: now - 20000, end: now - 1000, status: 'closed' }], agents: [{ id: 'ancient', done: true, createdAt: now - 86400000 }, { id: 'cur', done: true, createdAt: now - 10000 }] }); })()");
    await sleep(80);
    c = await cap();
    check('child created before the loaded window → history success (counted, not detailed)', c.mode === 'summary' && c.count === '2', c);
    await page.evaluate("window.__h.click('#dock .dsc-capsule')");
    await sleep(80);
    c = await cap();
    check('…details list the current one only, the ancient one on the earlier line', c.popover && c.popover.includes('Task cur') && !c.popover.includes('Task ancient') && c.popover.includes('更早完成：子智能体 1'), c.popover);
    await page.evaluate(ESCAPE);
    await sleep(60);

    // S40 窗口从回合中间开始（最早回合没有 start、找不到用户消息）：一切都算本轮。
    await page.evaluate("window.__scenario({ running: false, turns: [{ id: 9, end: Date.now() - 1000, status: 'closed' }], agents: [{ id: 'mid1', done: true }] })");
    await sleep(80);
    c = await cap();
    check('window starting mid-turn (no start, no user message) → everything is current', c.mode === 'summary' && c.count === '1', c);

    // S41 旧宿主：对话快照里没有时间线、没有 location → 一切都算本轮（降级而不是消失）。
    await page.evaluate("window.__h.reset({ sessions: window.__fx.agents([{ id: 'legacy', done: true }]).sessions, statuses: new Map([['s1', { running: false }]]), conversation: null, rows: {} })");
    await sleep(80);
    c = await cap();
    check('no timeline at all (older host) → still summarises as one turn', c.mode === 'summary' && c.count === '1', c);
  } finally {
    await finish(page, 'durable derivation');
  }
}

(async () => {
  await suite1();
  await suite2();
  await suite3();
  await suite4();
  process.exit(summary());
})().catch((error) => {
  console.error(error);
  process.exit(2);
});
