// GLM Coding Plan 额度圆环与面板：只在 Coding Plan 路由下出现、两条路由的先后与回退、环的数字与弧长、
// 三档颜色、面板的行与重置时间格式、stale / 错误 / 未配置各态、盒子恒定与面板不横移、用量页入口、
// 悬停 / 聚焦 / 点击三种打开方式、刷新节奏（活跃 / 闲置 / 隐藏 / 失败退避）。
// 路由由 harness 的 window.fetch 替身接管（__h.fetch.set），绝不落到真实网络。
'use strict';
const { open, check, summary, sleep, finish } = require('./cdp.cjs');
const { motion } = require('./motion.cjs');

const PRIMARY = '/api/dsh-pulse/quota';
const FALLBACK = '/api/glm-quota';
const RING = '#model .dsc-quota';
const C = 2 * Math.PI * 10;
const GREEN = 'rgb(34, 197, 94)';
const AMBER = 'rgb(245, 158, 11)';
const RED = 'rgb(239, 68, 68)';
const SECONDARY = 'rgb(97, 102, 107)';
const NEUTRAL = 'rgb(15, 17, 21)';
const USAGE_URL = 'https://bigmodel.cn/coding-plan/personal/usage';

// ---- payload 构造（与 Host 半边下发的同形）----
const limit = (type, unit, number, percentage, nextResetTime) => ({ type, unit, number, percentage, ...(nextResetTime === undefined ? {} : { nextResetTime }) });
const five = (percentage, nextResetTime) => limit('TOKENS_LIMIT', 3, 5, percentage, nextResetTime);
const weekly = (percentage, nextResetTime) => limit('TOKENS_LIMIT', 6, 1, percentage, nextResetTime);
const tool = (percentage, nextResetTime) => limit('TIME_LIMIT', 5, 1, percentage, nextResetTime);
const ok = (limits, extra = {}) => ({
  ok: true,
  configured: true,
  quota: { limits, level: extra.level },
  fetchedAt: extra.fetchedAt === undefined ? Date.now() : extra.fetchedAt,
  cached: extra.cached !== false,
  ...(extra.stale ? { stale: true, lastError: extra.lastError } : {}),
});
const fail = (error) => ({ ok: false, configured: true, error, fetchedAt: Date.now() });
const unconfigured = () => ({ ok: false, configured: false, error: 'credential "ZAI_CODING_CN_API_KEY" is not configured', fetchedAt: Date.now() });
/** payload → 替身规格：裸 payload（带 ok 字段）自动包成 { json }；{ status } / { reject } / { hold, then } 原样。 */
const spec = (value) => (value && typeof value === 'object' && typeof value.ok === 'boolean' ? { json: value } : value);
const at = (year, month, day, hour, minute) => new Date(year, month - 1, day, hour, minute, 0).getTime();
const clockOf = (ms) => new Date(ms).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const same = (actual, expected) => JSON.stringify(actual) === JSON.stringify(expected);
const near = (a, b, tolerance = 0.01) => Math.abs(a - b) <= tolerance;

// ---- 页面内取证 ----
const READ_RING = `(() => {
  const el = document.querySelector(${JSON.stringify(RING)});
  if (!el) return null;
  const svg = el.querySelector('.dsc-quota-ring');
  const arc = svg.querySelector('.dsc-quota-arc');
  const num = el.querySelector('.dsc-quota-num');
  const live = num.querySelector('span:not(.dsc-quota-num-ghost)');
  const box = el.getBoundingClientRect();
  const trigger = document.querySelector('#model .dsc-modeltrigger').getBoundingClientRect();
  const track = svg.querySelector('circle');
  const arcStyle = arc ? getComputedStyle(arc) : null;
  return {
    shown: live ? live.textContent : '', aria: el.getAttribute('aria-label'), title: el.getAttribute('title'),
    tone: el.dataset.tone || null, state: el.dataset.state, dim: el.dataset.dim || null, expanded: el.getAttribute('aria-expanded'),
    width: box.width, height: box.height, left: box.left, right: box.right,
    beforeTrigger: box.right <= trigger.left + 0.01,
    used: svg.dataset.used === undefined ? null : Number(svg.dataset.used),
    dasharray: arc ? arc.getAttribute('stroke-dasharray') : null,
    dashoffset: arc ? Number(arc.getAttribute('stroke-dashoffset')) : null,
    stroke: arcStyle ? arcStyle.stroke : null,
    arcOpacity: arcStyle ? arcStyle.opacity : null,
    arcCap: arc ? arc.getAttribute('stroke-linecap') : null,
    arcTurn: arc ? arc.getAttribute('transform') : null,
    view: svg.getAttribute('viewBox'), size: svg.getBoundingClientRect().width,
    color: getComputedStyle(el).color, numColor: getComputedStyle(num).color, numDisplay: getComputedStyle(num).display,
    ringOpacity: getComputedStyle(svg).opacity,
    track: { r: track.getAttribute('r'), stroke: getComputedStyle(track).strokeWidth, opacity: getComputedStyle(track).opacity },
  };
})()`;
const READ_PANEL = `(() => {
  const p = document.querySelector('.dsc-popover');
  if (!p) return null;
  const status = p.querySelector('.dsc-quota-status, .dsc-quota-error');
  const badge = p.querySelector('.dsc-quota-head .dsc-badge');
  const link = p.querySelector('.dsc-quota-link');
  const refresh = p.querySelector('.dsc-quota-refresh');
  return {
    label: p.getAttribute('aria-label'),
    title: p.querySelector('.dsc-quota-head .dsc-title').textContent,
    badge: badge ? badge.textContent : null,
    status: status ? status.textContent : null,
    statusStale: status ? status.dataset.stale || null : null,
    statusTitle: status ? status.getAttribute('title') : null,
    statusColor: status ? getComputedStyle(status).color : null,
    errorRole: status ? status.getAttribute('role') : null,
    rows: Array.from(p.querySelectorAll('.dsc-quota-row')).map((row) => {
      const value = row.querySelector('.dsc-quota-value');
      const fill = row.querySelector('.dsc-quota-fill');
      const reset = row.querySelector('.dsc-quota-reset');
      return { id: row.dataset.window, label: row.querySelector('.dsc-quota-label').textContent, value: value.textContent, valueColor: getComputedStyle(value).color, fill: fill.style.width, fillColor: getComputedStyle(fill).backgroundColor, reset: reset ? reset.textContent : null };
    }),
    link: link ? { text: link.textContent, href: link.getAttribute('href'), target: link.getAttribute('target'), rel: link.getAttribute('rel') } : null,
    refresh: refresh ? { busy: refresh.dataset.busy || null, disabled: refresh.getAttribute('aria-disabled'), svg: Boolean(refresh.querySelector('svg')), label: refresh.getAttribute('aria-label') } : null,
    rect: p.getBoundingClientRect().toJSON(),
  };
})()`;

const ringOf = (page) => page.evaluate(READ_RING);
const panelOf = (page) => page.evaluate(READ_PANEL);
const fetches = async (page, from = 0) => (await page.evaluate('window.__h.calls.fetch')).slice(from);
const urls = (calls) => calls.map((call) => call.url);
/** 相邻两次请求的时间差（页面时钟，毫秒）。 */
const gaps = (calls) => calls.map((call, index) => (index === 0 ? null : call.at - calls[index - 1].at)).filter((gap) => gap !== null);
const isOpen = (page) => page.evaluate("Boolean(document.querySelector('.dsc-popover'))");
const focusedOn = (page, selector) => page.evaluate(`document.activeElement === document.querySelector(${JSON.stringify(selector)})`);

/** 设好两条路由、把当前会话切到 Coding Plan 的 provider、重新挂载模型座位。 */
async function boot(page, { primary, fallback, provider = 'zai-coding-cn', model = 'glm-4.6' } = {}) {
  // 先把模型座位卸掉再换 provider：否则旧树会带着新 provider 先渲染一次，多打一轮请求。
  await page.evaluate("window.__h.mount('blank')");
  await sleep(80);
  await page.evaluate(`(() => {
    window.__h.calls.fetch.length = 0;
    window.__h.fetch.clear();
    window.__h.fetch.set(${JSON.stringify(PRIMARY)}, ${JSON.stringify(spec(primary === undefined ? { status: 404 } : primary))});
    window.__h.fetch.set(${JSON.stringify(FALLBACK)}, ${JSON.stringify(spec(fallback === undefined ? { status: 404 } : fallback))});
    window.__h.codingProvider();
    window.__h.model({ provider: ${JSON.stringify(provider)}, model: ${JSON.stringify(model)} });
    window.__h.mount('model');
  })()`);
  await page.waitFor("Boolean(document.querySelector('#model .dsc-modelseat'))");
  await sleep(160);
}
const openPanel = async (page) => {
  await page.evaluate(`(() => { const ring = document.querySelector(${JSON.stringify(RING)}); ring.focus(); ring.click(); })()`);
  await sleep(300);
};
const closePanel = async (page) => {
  await page.evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
  await sleep(120);
};
const boxOf = ({ width, height, left, right }) => ({ width, height, left, right });

(async () => {
  const page = await open('model');
  try {
    // ---- 出现条件与两条路由 ----
    await page.evaluate("window.__h.mount('model')");
    await sleep(400);
    check('non–Coding-Plan provider → no ring and zero requests', (await ringOf(page)) === null && (await fetches(page)).length === 0);

    await boot(page, { fallback: ok([five(34, at(2026, 12, 1, 14, 5))]) });
    let ring = await ringOf(page);
    check('primary 404 → falls back to /api/glm-quota (in that order) and shows the data', ring && ring.shown === '34%' && same(urls(await fetches(page)), [PRIMARY, FALLBACK]), { ring, calls: urls(await fetches(page)) });

    await boot(page, { primary: { status: 200, text: '<html>gateway</html>' }, fallback: ok([five(12)]) });
    ring = await ringOf(page);
    check('primary answering non-JSON (HTML 200) → also falls back', ring && ring.shown === '12%' && same(urls(await fetches(page)), [PRIMARY, FALLBACK]), urls(await fetches(page)));

    await boot(page, { primary: ok([five(34)]), fallback: ok([five(99)]) });
    let calls = await fetches(page);
    ring = await ringOf(page);
    check('primary available → the fallback route is never requested; asks for JSON', calls.length === 1 && calls[0].url === PRIMARY && calls[0].accept === 'application/json' && ring.shown === '34%', { calls, ring });

    await boot(page, {});
    await sleep(200);
    check('both routes 404 → no ring', (await ringOf(page)) === null && (await fetches(page)).length === 2);
    await boot(page, { primary: { status: 200, text: '<html>' }, fallback: { status: 200, text: '<html>' } });
    await sleep(200);
    check('both routes non-JSON → no ring', (await ringOf(page)) === null);

    await boot(page, { primary: unconfigured(), fallback: unconfigured() });
    await sleep(200);
    check('configured:false on both routes → no ring', (await ringOf(page)) === null && (await fetches(page)).length === 2);
    await boot(page, { primary: unconfigured(), fallback: ok([five(21)]) });
    ring = await ringOf(page);
    check('configured:false on the primary only → the fallback still serves the data', ring && ring.shown === '21%' && same(urls(await fetches(page)), [PRIMARY, FALLBACK]), ring);

    // ---- 环：数字 = 5 小时已用，弧长一致，几何借 ZCode context 环 ----
    const fetchedAt = at(2026, 11, 29, 14, 32);
    await boot(page, { primary: ok([five(34, at(2026, 11, 29, 14, 5)), weekly(12), tool(3)], { fetchedAt }) });
    ring = await ringOf(page);
    check(
      'ring number = 5-hour used percent (not weekly / tool); arc length = used share of the circumference',
      ring && ring.shown === '34%' && ring.used === 34 && ring.dasharray === C + ' ' + C && near(ring.dashoffset, C * (1 - 0.34)) && ring.aria === 'GLM 额度：5 小时窗口已用 34%',
      ring,
    );
    check(
      'ring geometry borrowed from the ZCode context ring: viewBox 24 / r 10 / stroke 4, track at .25, arc at .7, round caps, from 12 o’clock, 18px, sitting before the trigger',
      ring && ring.view === '0 0 24 24' && ring.track.r === '10' && ring.track.stroke === '4px' && ring.track.opacity === '0.25' && ring.arcOpacity === '0.7' && ring.arcCap === 'round' && ring.arcTurn === 'rotate(-90 12 12)' && ring.size === 18 && ring.height === 28 && ring.width > 18 && ring.beforeTrigger,
      ring && { view: ring.view, track: ring.track, arc: [ring.arcOpacity, ring.arcCap, ring.arcTurn], size: ring.size, height: ring.height },
    );
    await boot(page, { primary: ok([five(0)]) });
    ring = await ringOf(page);
    check('0% used → number 0%, no arc (a round cap would leave a dot)', ring && ring.shown === '0%' && ring.dashoffset === null && ring.dasharray === null, ring);
    await boot(page, { primary: ok([five(150.4)]) });
    ring = await ringOf(page);
    check('over-100 / fractional percentages clamp to 0–100 integers', ring && ring.shown === '100%' && ring.dashoffset === 0, ring);

    // ---- 三档颜色（<60 绿、60–85 黄、≥85 红）----
    const toneCases = [[34, 'ok', GREEN, SECONDARY], [59, 'ok', GREEN, SECONDARY], [60, 'warn', AMBER, AMBER], [84, 'warn', AMBER, AMBER], [85, 'error', RED, RED], [100, 'error', RED, RED]];
    for (const [pct, tone, stroke, number] of toneCases) {
      await boot(page, { primary: ok([five(pct)]) });
      ring = await ringOf(page);
      check(`tone at ${pct}% → ${tone}: ring stroke ${stroke}, number ${number === stroke ? 'follows' : 'stays neutral'}`, ring && ring.tone === tone && ring.stroke === stroke && ring.numColor === number, ring && { tone: ring.tone, stroke: ring.stroke, numColor: ring.numColor });
    }

    // ---- 面板：三行与重置时间格式 ----
    const now = new Date();
    const tomorrow = (hour, minute) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, hour, minute, 0).getTime();
    const crossDay = tomorrow(2, 30);
    await boot(page, {
      primary: ok(
        [tool(3, at(2027, 1, 1, 0, 0)), five(34, crossDay), { type: 'FOO_LIMIT', unit: 3, number: 5, percentage: 77 }, weekly(12, at(2026, 12, 1, 0, 0))],
        { level: 'pro', fetchedAt },
      ),
    });
    await openPanel(page);
    let panel = await panelOf(page);
    check(
      'panel lists 5 hours / weekly / tools in that order regardless of response order; unknown limit types are ignored',
      panel && same(panel.rows.map((row) => [row.id, row.label, row.value, row.fill]), [['fiveHour', '5 小时', '34%', '34%'], ['weekly', '每周', '12%', '12%'], ['tool', '工具（月）', '3%', '3%']]) && panel.label === 'GLM 额度' && panel.title === 'GLM 额度',
      panel,
    );
    check('reset formats: 5-hour → HH:mm even when it lands after midnight; weekly / tools → M月D日 only', panel && same(panel.rows.map((row) => row.reset), ['02:30 重置', '12月1日 重置', '1月1日 重置']), panel && panel.rows.map((row) => row.reset));
    check('status line reads 更新于 HH:mm (h23); level badge capitalised', panel && panel.status === '更新于 ' + clockOf(fetchedAt) && panel.statusStale === null && panel.badge === 'Pro', panel && { status: panel.status, badge: panel.badge });
    await closePanel(page);
    for (const [hour, minute, text] of [[0, 15, '00:15'], [12, 0, '12:00'], [23, 59, '23:59']]) {
      await boot(page, { primary: ok([five(34, tomorrow(hour, minute))]) });
      await openPanel(page);
      panel = await panelOf(page);
      check(`5-hour reset at ${text} → ${text} (hourCycle h23: no 24:00, no AM/PM)`, panel && panel.rows[0].reset === text + ' 重置', panel && panel.rows[0]);
      await closePanel(page);
    }

    await page.evaluate("window.__h.lang = 'en'");
    await boot(page, { primary: ok([five(34, crossDay), weekly(12, at(2026, 12, 1, 0, 0))], { level: 'max', fetchedAt }) });
    await openPanel(page);
    panel = await panelOf(page);
    ring = await ringOf(page);
    check(
      'en: labels, reset phrases, status line, badge and aria all read English',
      panel && panel.title === 'GLM quota' && same(panel.rows.map((row) => [row.label, row.reset]), [['5 hours', 'Resets 02:30'], ['Weekly', 'Resets Dec 1']]) && panel.status === 'Updated ' + new Date(fetchedAt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) && panel.badge === 'Max' && ring.aria === 'GLM quota: 34% of the 5-hour window used',
      { panel, aria: ring && ring.aria },
    );
    await closePanel(page);
    await page.evaluate("window.__h.lang = 'zh'");

    // ---- 缺什么就不画什么 ----
    await boot(page, { primary: ok([five(34, crossDay)]) });
    await openPanel(page);
    panel = await panelOf(page);
    check('missing weekly / tool windows → those rows are not rendered (no empty cards)', panel && same(panel.rows.map((row) => row.id), ['fiveHour']), panel && panel.rows);
    await closePanel(page);
    await boot(page, { primary: ok([five(undefined, crossDay), weekly('12.4')]) });
    await openPanel(page);
    panel = await panelOf(page);
    check('missing percentage → -- with an empty bar (reset line kept); missing reset time → no reset line; fractional percent is rounded', panel && panel.rows.length === 2 && panel.rows[0].value === '--' && panel.rows[0].fill === '0%' && panel.rows[0].reset === '02:30 重置' && panel.rows[1].value === '12%' && panel.rows[1].reset === null, panel && panel.rows);
    await closePanel(page);
    await boot(page, { primary: ok([five(34), weekly(70), tool(90)], { level: '' }) });
    await openPanel(page);
    panel = await panelOf(page);
    check('panel bars and numbers follow the same thresholds (green / amber / red); empty level → no badge', panel && same(panel.rows.map((row) => [row.fillColor, row.valueColor]), [[GREEN, NEUTRAL], [AMBER, AMBER], [RED, RED]]) && panel.badge === null, panel && panel.rows.map((row) => [row.fillColor, row.valueColor]));
    await closePanel(page);
    await boot(page, { primary: ok([{ type: 'FOO_LIMIT', unit: 9, number: 9, percentage: 50 }]) });
    await sleep(200);
    check('ok payload with no recognised window → nothing to show, no ring', (await ringOf(page)) === null);
    await boot(page, { primary: ok([weekly(12), tool(3)]) });
    ring = await ringOf(page);
    check('weekly / tool only → a neutral ring without a number (the 5-hour window is the ring’s subject)', ring && ring.shown === '' && ring.tone === null && ring.dashoffset === null && ring.dim === null && ring.aria === 'GLM 额度', ring);

    // ---- stale / 错误 ----
    await boot(page, { primary: ok([five(34, crossDay), weekly(12)], { fetchedAt, cached: true, stale: true, lastError: 'upstream HTTP 500' }) });
    ring = await ringOf(page);
    await openPanel(page);
    panel = await panelOf(page);
    check('stale payload → ring shows as usual (not dimmed, number kept)', ring && ring.shown === '34%' && ring.dim === null && ring.state === 'ok' && ring.stroke === GREEN, ring);
    check('stale payload → panel swaps the status line for 数据可能过期 · 缓存于 HH:mm (warn colour) and carries lastError as its tooltip', panel && panel.status === '数据可能过期 · 缓存于 ' + clockOf(fetchedAt) && panel.statusStale === 'true' && panel.statusTitle === 'upstream HTTP 500' && panel.statusColor === AMBER, panel && { status: panel.status, title: panel.statusTitle });
    await closePanel(page);
    for (const [label, route, message] of [
      ['upstream failure', fail('upstream HTTP 503'), 'upstream HTTP 503'],
      ['HTTP 500', { status: 500, text: 'Internal Error' }, 'HTTP 500'],
      ['network error', { reject: 'Failed to fetch' }, 'Failed to fetch'],
    ]) {
      await boot(page, { primary: route });
      ring = await ringOf(page);
      check(`error with no snapshot (${label}) → dim ring + “!”, title = the error, no arc`, ring && ring.state === 'error' && ring.dim === 'true' && ring.ringOpacity === '0.45' && ring.shown === '!' && ring.title === '额度查询失败：' + message && ring.dashoffset === null, ring && { state: ring.state, shown: ring.shown, title: ring.title });
      await openPanel(page);
      panel = await panelOf(page);
      check(`…its panel shows the ${label} as an alert, with refresh and the usage-page link`, panel && panel.errorRole === 'alert' && panel.status === '额度查询失败：' + message && panel.rows.length === 0 && panel.refresh.svg && panel.link.text === '打开官方用量页', panel);
      await closePanel(page);
      check(`a failed primary (${label}) does not fall back to the second route (same upstream)`, (await fetches(page)).every((call) => call.url === PRIMARY), urls(await fetches(page)));
    }

    // ---- 盒子恒定、面板不横移 ----
    await page.evaluate(`window.__h.fetch.clear(); window.__h.fetch.set(${JSON.stringify(PRIMARY)}, { hold: true, then: ${JSON.stringify(spec(ok([five(34, crossDay), weekly(12), tool(3)], { level: 'pro' })))} })`);
    await page.evaluate("window.__h.mount('model')");
    await page.waitFor(`Boolean(document.querySelector(${JSON.stringify(RING)}))`);
    const loading = await ringOf(page);
    const released = await page.evaluate(`window.__h.fetch.release(${JSON.stringify(PRIMARY)})`);
    await page.waitFor(`Boolean(document.querySelector(${JSON.stringify(RING + ' .dsc-quota-arc')}))`);
    const loaded = await ringOf(page);
    check('loading (first fetch in flight) → dim ring without a number, in a box exactly as wide as with one', released === 1 && loading.state === 'loading' && loading.dim === 'true' && loading.shown === '' && loading.ringOpacity === '0.45' && loading.aria === 'GLM 额度' && loaded.shown === '34%' && same(boxOf(loading), boxOf(loaded)), { loading: boxOf(loading), loaded: boxOf(loaded) });
    // 挂起的规格用完即换回普通应答（否则打开面板的那次请求也会被挂住）。
    await page.evaluate(`window.__h.fetch.set(${JSON.stringify(PRIMARY)}, ${JSON.stringify(spec(ok([five(34, crossDay), weekly(12), tool(3)], { level: 'pro' })))})`);
    const before = await ringOf(page);
    const triggerBefore = await page.evaluate("window.__h.rect('#model .dsc-modeltrigger')");
    await openPanel(page);
    const opened = await ringOf(page);
    const geo = await page.evaluate(`(() => {
      const box = (selector) => { const r = document.querySelector(selector).getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height, right: r.right }; };
      return { vw: innerWidth, ring: box(${JSON.stringify(RING)}), pop: box('.dsc-popover'), trig: box('#model .dsc-modeltrigger'), send: box('#send') };
    })()`);
    check('ring box identical before / after opening; ring sits right before the trigger, trigger right before the send button', same(boxOf(before), boxOf(opened)) && opened.expanded === 'true' && same(triggerBefore, await page.evaluate("window.__h.rect('#model .dsc-modeltrigger')")) && near(geo.send.left - geo.trig.right, 12, 1) && near(geo.trig.left - geo.ring.right, 2, 1), { before: boxOf(before), opened: boxOf(opened), geo });
    check('panel floats 8px above the ring, centred on it, inside the viewport', near(geo.ring.top - (geo.pop.top + geo.pop.height), 8, 1) && near(geo.pop.left + geo.pop.width / 2, geo.ring.left + geo.ring.width / 2, 1) && geo.pop.left >= 12 && geo.pop.right <= geo.vw - 12, geo);
    // 数字 34% → 9%（少一位）→ 100%（三位）：刷新期间逐帧取证，面板左沿 / 宽度不许动，圆环盒子不许变。
    await page.evaluate(`(() => { let n = 0; window.__h.fetch.set(${JSON.stringify(PRIMARY)}, () => ${JSON.stringify([spec(ok([five(9, crossDay), weekly(12), tool(3)])), spec(ok([five(100, crossDay), weekly(12), tool(3)]))])}[n++ % 2]); })()`);
    const still = (m) => m.popLeft === 0 && m.popWidth === 0 && m.glyphWidth.min === m.glyphWidth.max && m.trigWidth.min === m.trigWidth.max && m.gapError === 0;
    const first = motion(await page.evaluate(`window.__h.frames(() => { document.querySelector('.dsc-popover .dsc-quota-refresh').click(); }, 900, ${JSON.stringify(RING)}, '.dsc-quota-row')`));
    const afterNine = await ringOf(page);
    const second = motion(await page.evaluate(`window.__h.frames(() => { document.querySelector('.dsc-popover .dsc-quota-refresh').click(); }, 900, ${JSON.stringify(RING)}, '.dsc-quota-row')`));
    const afterHundred = await ringOf(page);
    check('digit count changes (34% → 9% → 100%) while open: ring box unchanged, panel does not shift horizontally, bottom edge stays on the ring', afterNine.shown === '9%' && afterHundred.shown === '100%' && same(boxOf(before), boxOf(afterNine)) && same(boxOf(before), boxOf(afterHundred)) && still(first) && still(second), { shown: [afterNine.shown, afterHundred.shown], box: boxOf(before), nine: boxOf(afterNine), hundred: boxOf(afterHundred), first: { popLeft: first.popLeft, popWidth: first.popWidth, glyphWidth: first.glyphWidth, trigWidth: first.trigWidth, gapError: first.gapError }, second: { popLeft: second.popLeft, popWidth: second.popWidth, glyphWidth: second.glyphWidth, trigWidth: second.trigWidth, gapError: second.gapError } });
    // 窄 composer（行宽 ≤ 420px）：只留环不显示数字，盒子照旧恒定，面板仍在视口内。
    await page.send('Emulation.setDeviceMetricsOverride', { width: 430, height: 700, deviceScaleFactor: 1, mobile: false });
    await sleep(250);
    const narrow = await ringOf(page);
    const narrowPanel = await panelOf(page);
    await page.evaluate(`window.__h.fetch.set(${JSON.stringify(PRIMARY)}, ${JSON.stringify(spec(ok([five(7, crossDay), weekly(12), tool(3)])))})`);
    await page.evaluate("document.querySelector('.dsc-popover .dsc-quota-refresh').click()");
    await sleep(500);
    const narrowAfter = await ringOf(page);
    check('narrow composer (≤ 420px row): number hidden, ring-only box, same box after the data changes; panel stays inside the viewport', narrow.numDisplay === 'none' && narrow.width < before.width && near(narrow.width, 27, 1) && same(boxOf(narrow), boxOf(narrowAfter)) && narrowPanel.rect.left >= 12 && narrowPanel.rect.right <= 430 - 12, { wide: boxOf(before), narrow: boxOf(narrow), narrowAfter: boxOf(narrowAfter), pop: narrowPanel.rect });
    // 很长的模型名 + 窄窗口：触发器照旧向左变宽（超长名字溢出卡片是既有行为，与改动前一致，这里不管）；
    // 圆环盒子不变、仍完整在触发器左侧。
    const LONG_NAME = 'GLM-4.6-Plus-Preview-Extra-Long-Model-Name';
    const ringBeforeName = await ringOf(page);
    await page.evaluate(`window.__h.renameModel('zai-coding-cn', 'glm-4.6', ${JSON.stringify(LONG_NAME)})`);
    await sleep(200);
    const longName = await page.evaluate("(() => { const trig = document.querySelector('#model .dsc-modeltrigger').getBoundingClientRect(); const ring = document.querySelector('" + RING + "').getBoundingClientRect(); return { trigWidth: trig.width, trigLeft: trig.left, ringLeft: ring.left, ringRight: ring.right, ringWidth: ring.width, vw: innerWidth }; })()");
    check('long model name in a narrow window → the trigger widens leftwards, the ring box is unchanged and stays right before it', longName.trigWidth > 140 && longName.ringRight <= longName.trigLeft + 0.01 && near(longName.ringWidth, ringBeforeName.width, 0.01) && longName.ringLeft >= 0 && longName.ringRight <= longName.vw, longName);
    await page.evaluate("window.__h.renameModel('zai-coding-cn', 'glm-4.6', 'GLM-4.6')");
    await page.send('Emulation.setDeviceMetricsOverride', { width: 900, height: 700, deviceScaleFactor: 1, mobile: false });
    await sleep(250);

    // ---- 面板里的动作 ----
    await boot(page, { primary: ok([five(34, crossDay), weekly(12), tool(3)]) });
    const count0 = (await fetches(page)).length;
    await openPanel(page);
    const count1 = (await fetches(page)).length;
    await page.evaluate(`window.__h.fetch.set(${JSON.stringify(PRIMARY)}, { hold: true, then: ${JSON.stringify(spec(ok([five(35, crossDay), weekly(12), tool(3)])))} })`);
    await page.evaluate("document.querySelector('.dsc-popover .dsc-quota-refresh').click()");
    await sleep(200);
    const busyPanel = await panelOf(page);
    const busyRing = await ringOf(page);
    const held = await page.evaluate(`window.__h.fetch.release(${JSON.stringify(PRIMARY)})`);
    await sleep(300);
    const refreshCalls = await fetches(page, count1);
    const afterRelease = await panelOf(page);
    check('opening the panel requests once (no force); the refresh button requests with ?force=1 and spins while in flight', count1 - count0 === 1 && refreshCalls.length === 1 && refreshCalls[0].url === PRIMARY + '?force=1' && refreshCalls[0].force === true && held === 1 && busyPanel.refresh.busy === 'true' && busyPanel.refresh.disabled === 'true' && busyPanel.refresh.label === '刷新' && busyRing.shown === '34%' && busyRing.dim === null && afterRelease.refresh.busy === null && afterRelease.rows[0].value === '35%', { onOpen: count1 - count0, refresh: urls(refreshCalls), held, busy: busyPanel && busyPanel.refresh, busyRing: busyRing && { shown: busyRing.shown, dim: busyRing.dim }, after: afterRelease && { busy: afterRelease.refresh.busy, value: afterRelease.rows[0] && afterRelease.rows[0].value } });
    await page.shot('quota-panel');
    const linksBefore = await page.evaluate('window.__h.calls.links.length');
    await page.evaluate("document.querySelector('.dsc-popover .dsc-quota-link').click()");
    await sleep(150);
    const links = await page.evaluate('window.__h.calls.links');
    check('“打开官方用量页” is the same link as dsh-glm-quota-dock (new tab, noopener) and closes the panel', links.length === linksBefore + 1 && same(links[links.length - 1], { href: USAGE_URL, target: '_blank', rel: 'noopener' }) && !(await isOpen(page)), links.slice(linksBefore));

    // ---- 悬停 / 聚焦 / 点击（用户定的手感：一放就显，移开 0.1s 就收，点没点过面板内容都一样）----
    const hover = (type, target = RING) => page.evaluate(`(() => { document.querySelector(${JSON.stringify(target)}).dispatchEvent(new MouseEvent('${type}', { bubbles: true, relatedTarget: document.body })); })()`);
    await hover('mouseover');
    await sleep(30);
    check('hover opens the panel immediately (no delay), without moving focus', (await isOpen(page)) && !(await focusedOn(page, '.dsc-popover')));
    await hover('mouseout');
    await sleep(50);
    check('moving away: still open at 50ms (grace, so the pointer can cross the 8px gap)', await isOpen(page));
    await sleep(110);
    check('…closed within ~100ms of leaving', !(await isOpen(page)));
    // 在面板里点过也算悬停态：移开照样 0.1s 收。指针先进面板（取消圆环那侧的计时），再点面板里的刷新按钮。
    // 面板的鼠标事件绑在内容根节点 .dsc-quota-pop 上（不是 portal 的 .dsc-popover），事件要派发到它。
    await hover('mouseover');
    await sleep(40);
    await hover('mouseover', '.dsc-quota-pop');
    await page.evaluate("document.querySelector('.dsc-popover .dsc-quota-refresh').click()");
    await sleep(60);
    const afterClickInside = await isOpen(page);
    await hover('mouseout', '.dsc-quota-pop');
    await sleep(190);
    check('clicking inside the panel does not pin it: it stays open while hovered and closes ~100ms after the pointer leaves', afterClickInside && !(await isOpen(page)), { afterClickInside });
    // 指针不在圆环上时点一下：打开并把焦点移进面板（触屏 / 键盘的稳定入口）。
    await page.evaluate(`document.querySelector(${JSON.stringify(RING)}).click()`);
    await sleep(250);
    const clicked = { expanded: await page.evaluate(`document.querySelector(${JSON.stringify(RING)}).getAttribute('aria-expanded')`), focusInPanel: await page.evaluate('Boolean(document.activeElement && document.activeElement.closest(".dsc-popover"))') };
    check('clicking the ring (no pointer on it) opens it and moves focus in', clicked.expanded === 'true' && clicked.focusInPanel, clicked);
    await hover('mouseover');
    await sleep(40);
    await hover('mouseout');
    await sleep(190);
    check('pointer back on the ring returns it to hover behaviour → closes ~100ms after leaving again', !(await isOpen(page)));
    await page.evaluate(`document.querySelector(${JSON.stringify(RING)}).click()`);
    await sleep(40);
    await page.evaluate(`document.querySelector(${JSON.stringify(RING)}).click()`);
    await sleep(150);
    check('clicking the ring toggles: open, then closed', !(await isOpen(page)));

    // 焦点先落在别处，再按 Tab 挪到圆环上（圆环若已有焦点，再 focus 不会派发 focus 事件）。
    await page.evaluate("document.querySelector('#model .dsc-modeltrigger').focus()");
    await sleep(60);
    await page.evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })); document.querySelector(${JSON.stringify(RING)}).focus()`);
    await sleep(300);
    check('keyboard (Tab) focus opens the panel and leaves focus on the ring', (await isOpen(page)) && (await focusedOn(page, RING)));
    await page.evaluate("document.querySelector('#model .dsc-modeltrigger').focus()");
    await sleep(150);
    check('tabbing off the ring closes the focus-opened panel', !(await isOpen(page)));
    await page.evaluate(`(() => { const ring = document.querySelector(${JSON.stringify(RING)}); ring.focus(); ring.click(); })()`);
    await sleep(300);
    await page.evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
    await sleep(250);
    check('Escape closes a click-opened panel, returns focus to the ring and does not reopen it', !(await isOpen(page)) && (await focusedOn(page, RING)));

    // ---- 切走 provider：圆环消失，请求停下 ----
    await boot(page, { primary: ok([five(34)]) });
    const beforeSwitch = (await fetches(page)).length;
    check('ring present under a Coding-Plan provider', Boolean(await ringOf(page)));
    await page.evaluate("window.__h.model({ provider: 'deepseek-official', model: 'glm-5.4' })");
    await sleep(150);
    const afterSwitch = (await ringOf(page)) === null;
    await sleep(600);
    check('switching to a non–Coding-Plan provider removes the ring and stops the requests', afterSwitch && (await fetches(page)).length === beforeSwitch, { beforeSwitch, after: (await fetches(page)).length });
    await page.evaluate("window.__h.model({ provider: 'zai-coding-cn', model: 'glm-4.6' })");
    await sleep(200);
    check('switching back → ring again with a fresh request', Boolean(await ringOf(page)) && (await fetches(page)).length === beforeSwitch + 1);

    // ---- 刷新节奏（快进定时器：60s→150ms，退避 30/60/120/300s→75/150/300/750ms，闲置 5min→750ms）----
    await page.evaluate('window.__h.fastTimers(400)');
    await boot(page, { primary: ok([five(34)]) });
    await sleep(1400);
    const active = gaps(await fetches(page));
    check('active + visible: polls on the 60s cadence (≈ every 150ms sped up)', active.length >= 5 && active.every((gap) => gap >= 110 && gap <= 260), active);
    await page.evaluate('window.__h.visibility("hidden")');
    const hiddenStart = (await fetches(page)).length;
    await sleep(700);
    const hiddenCount = (await fetches(page)).length;
    await page.evaluate('window.__h.visibility("visible")');
    await sleep(250);
    const shownCount = (await fetches(page)).length;
    check('hidden → polling stops; visible again → one immediate poll, then the cadence resumes', hiddenCount === hiddenStart && shownCount >= hiddenCount + 1, { hidden: hiddenCount - hiddenStart, afterVisible: shownCount - hiddenCount });
    await page.evaluate('window.__h.clockShift(6 * 60000)');
    const idleStart = (await fetches(page)).length;
    await sleep(2400);
    const idle = gaps(await fetches(page, idleStart));
    check('idle for 5+ minutes → slows to the 5-minute cadence (≈ every 750ms sped up)', idle.length >= 1 && idle.length <= 4 && idle.every((gap) => gap >= 600), idle);
    await page.evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))");
    await sleep(120);
    const woke = (await fetches(page)).length;
    await sleep(700);
    const awake = gaps(await fetches(page, woke - 1));
    check('activity after idle → an immediate poll and back to the active cadence', woke > idleStart + idle.length && awake.length >= 2 && awake.every((gap) => gap <= 260), { immediate: woke - (idleStart + idle.length), gaps: awake });
    await page.evaluate(`window.__h.fetch.set(${JSON.stringify(PRIMARY)}, { json: ${JSON.stringify(fail('upstream HTTP 503'))} })`);
    const failStart = (await fetches(page)).length;
    await sleep(3400);
    const failing = gaps(await fetches(page, failStart));
    // 连续失败的间隔依次落进 75 / 150 / 300 / 750ms 的区间（放宽调度抖动），之后维持 750ms。
    const bands = [[40, 140], [110, 220], [250, 380], [690, 860]];
    check('failures back off 30s → 60s → 120s → 300s (→ 75/150/300/750ms sped up) and stay at 300s', failing.length >= 5 && bands.every(([low, high], index) => failing[index] >= low && failing[index] <= high) && failing.slice(3).every((gap) => gap >= 690 && gap <= 860), failing);
    ring = await ringOf(page);
    check('…the ring keeps its last good data through the failures (no dim, no “!”)', ring && ring.shown === '34%' && ring.dim === null && ring.state === 'ok', ring);
    await page.evaluate(`window.__h.fetch.set(${JSON.stringify(PRIMARY)}, ${JSON.stringify(spec(ok([five(41)])))})`);
    await page.waitFor(`document.querySelector(${JSON.stringify(RING + ' .dsc-quota-ring')}).dataset.used === '41'`, 5000);
    const recoverStart = (await fetches(page)).length;
    await sleep(500);
    const recovered = gaps(await fetches(page, recoverStart));
    check('success clears the backoff → active cadence again', recovered.length >= 1 && recovered.every((gap) => gap <= 260), recovered);
    await page.evaluate('window.__h.clockShift(0)');
  } finally {
    await finish(page, 'quota');
  }
  process.exit(summary());
})().catch((error) => {
  console.error(error);
  process.exit(2);
});
