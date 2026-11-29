// 活动胶囊生命周期：idle → live → 回合收尾空档 → summary → 下一轮清除；含出退场动画定格取证。
'use strict';
const { open, check, summary, sleep, finish } = require('./cdp.cjs');

const PRELUDE = require('./fixtures.cjs');

const cap0 = (page) => page.evaluate('window.__cap()');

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
    await page.evaluate("window.__scenario({ running: false, agents: [{ id: 'e1', done: true }] })");
    await sleep(460);
    en = await cap();
    check('en: summary reads Done with an English dialog title', en.mode === 'summary' && en.label === 'Done' && en.title === 'Turn summary' && en.aria === 'Agent activity: Done 1', en);
    await page.evaluate("window.__h.lang = 'zh'");
    await page.evaluate('window.__scenario({ running: true })');
    await sleep(340);
    await page.evaluate('window.__scenario({ running: false })');
    await sleep(80);

    // S0 空闲、本轮没活动：不画。
    await page.evaluate('window.__scenario({ running: false })');
    await sleep(80);
    check('idle + nothing this turn → no capsule', (await cap()).present === false);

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

    // S4 全部停下、回合还没收尾：胶囊退场，空档什么都不画。
    await page.evaluate("window.__scenario({ running: true, agents: [{ id: 'a1', done: true }, { id: 'a2', done: true }] })");
    await sleep(40);
    c = await cap();
    check('all agents done, turn still running → exiting', c.present && c.phase === 'exit' && c.inert === true, c);
    const exit0 = await page.evaluate("window.__h.seek('#dock .dsc-presence', 'dsc-dock-out', 0)");
    const exit180 = await page.evaluate("window.__h.seek('#dock .dsc-presence', 'dsc-dock-out', 180)");
    check('exit keyframe @0ms = shown', exit0 && exit0.opacity === '1', exit0);
    check('exit keyframe @180ms = opacity 0, translateY(32px) scale(.97)', exit180 && exit180.opacity === '0' && exit180.transform === 'matrix(0.97, 0, 0, 0.97, 0, 32)', exit180);
    await sleep(300);
    check('after exit → capsule unmounted', (await cap()).present === false);

    // S5 回合结束：总结胶囊弹上来。
    await page.evaluate("window.__scenario({ running: false, agents: [{ id: 'a1', done: true }, { id: 'a2', done: true }] })");
    await sleep(60);
    c = await cap();
    check('turn ended → summary capsule', c.present && c.mode === 'summary' && c.phase === 'enter' && c.label === '已完成' && c.count === '2' && c.faces.join() === 'done,done', c);
    await page.evaluate("window.__h.seek('#dock .dsc-presence', 'dsc-dock-in', 260)");
    await page.shot('dock-02-summary');
    await page.evaluate("window.__h.click('#dock .dsc-capsule')");
    await sleep(80);
    c = await cap();
    check('summary popover lists this turn only', c.popover && c.popover.includes('本轮共用了：子智能体 2 · 后台任务 0 · 工作流 0') && c.popover.includes('Task a1') && c.popover.includes('Task a2') && c.popover.includes('子智能体目录'), c.popover);
    await page.shot('dock-03-summary-popover');
    await page.evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
    await sleep(60);

    // S6 下一轮发送：总结退场消失。
    await page.evaluate('window.__scenario({ running: true })');
    await sleep(300);
    check('next send clears the summary', (await cap()).present === false);

    // S7 没用智能体的一轮结束：不出现总结。
    await page.evaluate('window.__scenario({ running: false })');
    await sleep(80);
    check('turn without agents → no summary', (await cap()).present === false);

    // S8 只有命令在跑：命令不点亮胶囊（否则每跑一条命令胶囊就弹上来又沉下去）。
    await page.evaluate("window.__scenario({ running: true, commands: [{ running: true, detail: 'git status' }] })");
    await sleep(80);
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
    await sleep(300);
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
    await sleep(300);
    await page.evaluate("window.__scenario({ running: true, agents: [{ id: 'a9', running: true }] })");
    await sleep(60);
    await page.evaluate("window.__scenario({ running: false, agents: [{ id: 'a9', done: false }] })");
    await sleep(360);
    c = await cap();
    check('only stopped agents → summary 已停止', c.mode === 'summary' && c.label === '已停止' && c.count === '1', c);

    // S11 页面刷新（账本清空）：空闲的会话即使历史上有子智能体也不画。
    await page.evaluate("window.__scenario({ running: false, agents: [{ id: 'old1', done: true }, { id: 'old2', done: true }] })");
    await sleep(300);
    check('fresh mount with old history only → no capsule', (await cap()).present === false);

    // S12 同一帧里「最后一个子智能体完成」+「回合结束」：旧胶囊先退场再进总结，任何一帧都只有一枚。
    await page.evaluate("window.__scenario({ running: true, agents: [{ id: 'b1', running: true }] })");
    await sleep(340);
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

    // S13 切走再切回（dock 重挂）：账本在，总结还在。
    await page.evaluate("window.__h.mount('dock')");
    await sleep(80);
    c = await cap();
    check('dock remount keeps the turn ledger → summary persists', c.mode === 'summary' && c.count === '1', c);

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
    await page.evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
    await sleep(150);

    // S14d 胶囊入场动画进行中就点开：浮层最终贴着动画结束后的位置，而不是动画中途的某一帧。
    await page.evaluate("window.__scenario({ running: true, agents: [{ id: 'q1', running: true }] })");
    await sleep(230);
    await page.evaluate("window.__h.click('#dock .dsc-capsule')");
    await sleep(800);
    const mid = await page.evaluate("({ pop: window.__h.rect('.dsc-popover'), cap: window.__h.rect('#dock .dsc-capsule') })");
    const midGap = mid.cap.top - (mid.pop.top + mid.pop.height);
    check('opened mid-enter-animation → popover settles on the resting capsule position', Math.abs(midGap - 8) <= 1.5, { mid, midGap });
    await page.evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
    await sleep(150);

    // S20 切走期间跑过一整轮（无人值守）：切回后旧总结作废，只算离开之后的新一轮。
    await page.evaluate("window.__scenario({ running: true, agents: [{ id: 'a1', running: true }, { id: 'a2', running: true }] })");
    await sleep(450);
    await page.evaluate("window.__scenario({ running: false, agents: [{ id: 'a1', done: true }, { id: 'a2', done: true }] })");
    await sleep(750);
    c = await cap();
    check('precondition: summary of two before leaving', c.mode === 'summary' && c.count === '2', c);
    await page.evaluate("window.__h.mount('blank')");
    await sleep(100);
    await page.evaluate("window.__scenario({ running: false, agents: [{ id: 'a1', done: true }, { id: 'a2', done: true }, { id: 'a9', done: true, createdAt: Date.now() }] })");
    await page.evaluate("window.__h.mount('dock')");
    await sleep(750);
    c = await cap();
    check('unattended turn while away → only the newer turn is summarised', c.mode === 'summary' && c.count === '1' && c.faces.join() === 'done', c);

    // S23 离开期间只跑过命令：先把账本清空（一轮没用智能体的回合），再离开；
    // 期间一条前台命令起落（任务开始于离开之后），切回后不该有任何胶囊。
    // （旧版用例的残留总结让「已完成 1」两种解释都成立，等于空测——这里要求切回后什么都没有。）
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

    // S23b 离开前有旧总结，离开期间只跑过命令：那也是新一轮，旧总结作废。
    await page.evaluate("window.__scenario({ running: true, agents: [{ id: 'b5', running: true }] })");
    await sleep(400);
    await page.evaluate("window.__scenario({ running: false, agents: [{ id: 'b5', done: true }] })");
    await sleep(750);
    check('precondition: one summarised agent before leaving', (await cap()).count === '1');
    await page.evaluate("window.__h.mount('blank')");
    await sleep(300);
    await page.evaluate("(() => { const now = Date.now(); const startedAt = now - 200; window.__scenario({ running: false, agents: [{ id: 'b5', done: true }], commands: [{ running: false, detail: 'ls', time: startedAt + 50 }], jobs: [{ id: 'fgx', status: 'completed', label: 'ls', startedAt, finishedAt: now - 50 }] }); })()");
    await page.evaluate("window.__h.mount('dock')");
    await sleep(750);
    check('unattended foreground-only turn → the stale summary is dropped', (await cap()).present === false);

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
    await sleep(340);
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
    await page.evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
    await sleep(150);
    await page.evaluate('window.__scenario({ running: true })');
    await sleep(340);

    // S19 工作流运行自己登记的 workflow 任务：已由 workflow-run 节点表示，不重复计数。
    await page.evaluate("window.__scenario({ running: true, workflows: [{ status: 'running', name: 'Release' }], jobs: [{ id: 'wfjob', kind: 'workflow', status: 'running', label: 'Release' }] })");
    await sleep(80);
    c = await cap();
    check('workflow job + workflow-run node → counted once', c.mode === 'live' && c.count === '1', c);
    await page.evaluate("window.__scenario({ running: true })");
    await sleep(300);
  } finally {
    await finish(page);
  }
}

// S16 页面在回合中途加载：挂载时子智能体已在跑——照常记进账本，回合结束出总结。
async function suite2() {
  const page = await open('dock', { port: 9378 });
  try {
    await page.evaluate(PRELUDE.replace("window.__h.mount('dock');", ''));
    await page.evaluate("window.__scenario({ running: true, agents: [{ id: 'm1', running: true }] })");
    await page.evaluate("window.__h.mount('dock')");
    await sleep(60);
    let c = await cap0(page);
    check('mid-turn page load → live capsule for already-running agents', c.mode === 'live' && c.count === '1', c);
    await page.evaluate("window.__scenario({ running: false, agents: [{ id: 'm1', done: true }] })");
    await sleep(360);
    c = await cap0(page);
    check('mid-turn page load → summary once the turn ends', c.mode === 'summary' && c.count === '1', c);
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

(async () => {
  await suite1();
  await suite2();
  await suite3();
  process.exit(summary());
})().catch((error) => {
  console.error(error);
  process.exit(2);
});
