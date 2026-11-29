// 生成 README 配图：live（活跃中 + 运行名册）与 summary（已完成总结）两张，裁到内容区，背景干净。
'use strict';
const { open, sleep } = require('./cdp.cjs');

const PRELUDE = require('./fixtures.cjs');

(async () => {
  const page = await open('shots', { port: 9379, scale: 2 });
  try {
    await page.evaluate(PRELUDE);
    // live：两个在跑、一个本轮已完成。
    await page.evaluate("window.__scenario({ running: true, agents: [{ id: 'a1', running: true, title: 'Review the model picker' }, { id: 'a2', running: true, title: 'Port the dock transition' }, { id: 'a3', done: true, title: 'Grep ZCode sources' }], commands: [{ running: true, name: 'pwsh', detail: 'node --check client.js' }] })");
    await sleep(500);
    await page.evaluate("window.__h.seek('#dock .dsc-presence', 'dsc-dock-in', 260)");
    await page.evaluate("window.__h.click('#dock .dsc-capsule')");
    await sleep(400);
    await page.shot('readme-live-full');
    // summary：回合结束。
    await page.evaluate("window.__h.click('#dock .dsc-capsule')");
    await page.evaluate("window.__scenario({ running: false, agents: [{ id: 'a1', done: true, title: 'Review the model picker' }, { id: 'a2', done: true, title: 'Port the dock transition' }, { id: 'a3', done: true, title: 'Grep ZCode sources' }], commands: [{ running: false, name: 'pwsh', detail: 'node --check client.js' }] })");
    await sleep(700);
    await page.evaluate("window.__h.seek('#dock .dsc-presence', 'dsc-dock-in', 260)");
    await page.shot('readme-summary-capsule-full');
    await page.evaluate("window.__h.click('#dock .dsc-capsule')");
    await sleep(400);
    await page.shot('readme-summary-full');
    const rects = await page.evaluate("({ popover: window.__h.rect('.dsc-popover'), capsule: window.__h.rect('#dock .dsc-capsule') })");
    console.log(JSON.stringify(rects));
  } finally {
    await page.close();
  }
  // 模型面板（假数据）：GLM-5.4 · Max，蓝→绿渐变 + 气泡 + 团队开关。
  const model = await open('model', { port: 9380, scale: 2 });
  try {
    await model.evaluate("window.__h.lang = 'zh'; window.__h.mount('model')");
    await sleep(150);
    await model.evaluate("document.querySelector('#model .dsc-modeltrigger').click()");
    await sleep(900);
    console.log(JSON.stringify(await model.evaluate("({ popover: window.__h.rect('.dsc-popover'), trigger: window.__h.rect('#model .dsc-modeltrigger') })")));
    await model.shot('readme-model-full');
  } finally {
    await model.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(2);
});
