// 生成 README 配图：live（活跃中 + 运行名册）、summary（已完成总结）、模型面板、额度圆环，裁到内容区，背景干净。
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
  // 额度圆环 + 面板（假数据）：GLM Coding Plan 路由，5 小时 34% / 每周 12% / 工具 3%，面板打开。
  const quota = await open('model', { port: 9382, scale: 2 });
  try {
    await quota.evaluate("window.__h.lang = 'zh'; window.__h.mount('blank')");
    await sleep(80);
    await quota.evaluate(`(() => {
      const limit = (type, unit, number, percentage, nextResetTime) => ({ type, unit, number, percentage, nextResetTime });
      const now = new Date();
      const at = (days, hour, minute) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour, minute, 0).getTime();
      window.__h.fetch.set('/api/dsh-pulse/quota', { json: { ok: true, configured: true, quota: { limits: [limit('TOKENS_LIMIT', 3, 5, 34, at(1, 2, 30)), limit('TOKENS_LIMIT', 6, 1, 12, at(3, 0, 0)), limit('TIME_LIMIT', 5, 1, 3, at(12, 0, 0))], level: 'pro' }, fetchedAt: Date.now(), cached: false } });
      window.__h.codingProvider();
      window.__h.model({ provider: 'zai-coding-cn', model: 'glm-4.6' });
      window.__h.mount('model');
    })()`);
    await sleep(400);
    await quota.evaluate("(() => { const ring = document.querySelector('#model .dsc-quota'); ring.focus(); ring.click(); })()");
    await sleep(600);
    const rects = await quota.evaluate("({ popover: window.__h.rect('.dsc-popover'), send: window.__h.rect('#send'), card: window.__h.rect('#card') })");
    console.log(JSON.stringify(rects));
    await quota.shot('readme-quota-full');
    // 配图裁到 composer 的右下角：面板 + [圆环][触发器][发送按钮]。
    const clip = {
      x: Math.floor(rects.popover.left - 12),
      y: Math.floor(rects.popover.top - 12),
      width: Math.ceil(rects.send.left + rects.send.width - rects.popover.left + 24),
      height: Math.ceil(rects.card.top + rects.card.height - rects.popover.top + 6),
    };
    await quota.shot('readme-quota', clip);
  } finally {
    await quota.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(2);
});
