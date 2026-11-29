// 对话流里的子智能体工具卡：到场动画（.wf-arrive 移植）+ 瓦片脸动作（startFaceMotion 移植）。
'use strict';
const { open, check, summary, sleep, finish } = require('./cdp.cjs');

(async () => {
  const page = await open('tool');
  try {
    // 派发瞬间：phase = start。
    await page.evaluate(`
      window.__h.phase = 'start';
      window.__h.block = { args: { text: (k) => ({ name: 'reviewer', description: 'Review the model picker', prompt: 'Check the picker end to end' })[k] }, meta: {} };
      window.__h.reset({ sessions: { projectionsBySession: {}, byId: {} } });
      window.__h.mount('tool');
    `);
    await sleep(60);
    let card = await page.evaluate("({ cls: document.querySelector('#tool .dsc-toolcard').className, title: window.__h.text('#tool .dsc-title'), face: document.querySelector('#tool .dsc-face').dataset.state, expr: document.querySelector('#tool .dsc-face').dataset.expression })");
    check('dispatch → card arrives (dsc-arrive) with running scanning face', /dsc-arrive/.test(card.cls) && card.title === '子智能体 · reviewer' && card.face === 'running' && card.expr === 'pill', card);
    const timing = await page.evaluate("window.__h.animations('#tool .dsc-toolcard')");
    check('arrive timing = 200ms cubic-bezier(.22,.61,.36,1)', timing.some((a) => a.name === 'dsc-arrive' && a.duration === 200 && a.ease === 'cubic-bezier(0.22, 0.61, 0.36, 1)'), timing);
    const arrive0 = await page.evaluate("window.__h.seek('#tool .dsc-toolcard', 'dsc-arrive', 0)");
    const arrive200 = await page.evaluate("window.__h.seek('#tool .dsc-toolcard', 'dsc-arrive', 200)");
    check('arrive keyframe @0ms = opacity 0, translateY(4px)', arrive0 && arrive0.opacity === '0' && arrive0.transform === 'matrix(1, 0, 0, 1, 0, 4)', arrive0);
    check('arrive keyframe @200ms = shown', arrive200 && arrive200.opacity === '1' && (arrive200.transform === 'none' || arrive200.transform === 'matrix(1, 0, 0, 1, 0, 0)'), arrive200);
    await page.evaluate("window.__h.seek('#tool .dsc-toolcard', 'dsc-arrive', 200)");
    await page.shot('tool-01-running', { x: 0, y: 0, width: 720, height: 120 });

    // 脸的动作：眨眼 + 左右巡视是必经动作；换表情（morph → focused / confused）是概率动作，只记录。
    const log = await page.evaluate("window.__h.faceLog('#tool .dsc-face', 9000)");
    const motions = log.events.slice(1).map((e) => e.split(' ')[1].split('/')[0]);
    check('running face blinks', motions.includes('blink'), log.events);
    check('running face glances left/right (x = -4px)', log.events.some((e) => e.endsWith('/-4px')), log.events);
    const exprs = new Set(log.events.slice(1).map((e) => e.split(' ')[1].split('/')[1]));
    check('running face returns to pill between actions', exprs.has('pill'), Array.from(exprs));
    console.log('     face motion log (9s): ' + log.events.length + ' transitions; expressions seen: ' + Array.from(exprs).join(',') + (log.events.some((e) => e.includes('morph')) ? ' (morph observed ✓)' : ' (no morph in this sample — probabilistic)'));

    // 子智能体在跑时脸上始终有动作（不是静止的）：10 秒内 data-motion 至少变化 4 次。
    check('face keeps moving while running (≥4 transitions / 9s)', log.events.length >= 4, log.events.length);

    // 完成：历史里的卡是完成态挂载——不播到场动画，脸静止（happy + 对勾徽标）。
    await page.evaluate(`
      window.__h.phase = 'result';
      window.__h.block = { args: { text: (k) => ({ name: 'reviewer', description: 'Review the model picker', prompt: 'Check the picker end to end' })[k] }, meta: { subagentId: 'child-1' } };
      window.__h.reset({ sessions: { projectionsBySession: {}, byId: { 'child-1': { running: false, title: 'Picker review', projectionValues: { subagentTiming: { settledMs: 63000, active: null, lastTurnCompleted: true } } } } } });
      window.__h.mount('tool');
    `);
    await sleep(60);
    card = await page.evaluate("({ cls: document.querySelector('#tool .dsc-toolcard').className, face: document.querySelector('#tool .dsc-face').dataset.state, expr: document.querySelector('#tool .dsc-face').dataset.expression, motion: document.querySelector('#tool .dsc-face').dataset.motion, circles: document.querySelectorAll('#tool .dsc-face circle').length, sub: window.__h.text('#tool .dsc-sub') })");
    const anims = await page.evaluate("window.__h.animations('#tool')");
    // 三点 + 徽标（垫底圆 + 对勾圆）= 5 个 circle：完成徽标在。
    check('history row (completed) → no arrive animation, static happy face + check badge', !/dsc-arrive/.test(card.cls) && card.face === 'done' && card.expr === 'happy' && card.motion === 'idle' && card.circles === 5 && anims.length === 0, { card, anims });
    await page.shot('tool-02-done', { x: 0, y: 0, width: 720, height: 120 });

    // 没正常收尾：pill 眼 + 方块徽标，静止。
    await page.evaluate("window.__h.reset({ sessions: { projectionsBySession: {}, byId: { 'child-1': { running: false, title: 'Picker review', projectionValues: { subagentTiming: { settledMs: 8000, active: null, lastTurnCompleted: false } } } } } })");
    await sleep(60);
    card = await page.evaluate("({ face: document.querySelector('#tool .dsc-face').dataset.state, expr: document.querySelector('#tool .dsc-face').dataset.expression, state: document.querySelector('#tool .dsc-toolcard').dataset.state })");
    check('aborted agent → ended face (pill + square badge), static', card.face === 'ended' && card.expr === 'pill' && card.state === 'ended', card);
  } finally {
    await finish(page);
  }
  process.exit(summary());
})().catch((error) => {
  console.error(error);
  process.exit(2);
});
