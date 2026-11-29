// 权限模式触发器配色：四种预设 + 未知预设 × 浅 / 深色；透传校验（hook / select / t 命名空间 / 布局）。
'use strict';
const { open, check, summary, sleep, finish } = require('./cdp.cjs');

const rgb = (hex) => {
  const value = hex.replace('#', '');
  const n = parseInt(value, 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
};
// ZCode theme-zai-light / theme-zai-dark 的 token 实值。
const EXPECT = {
  light: { 'danger-full-access': '#e07b00', 'workspace-write': '#0066dd', 'read-only': '#1e8a3e', 'auto': '#9e77ed' },
  dark: { 'danger-full-access': '#ff8a30', 'workspace-write': '#80beff', 'read-only': '#46bf72', 'auto': '#a888f2' },
};

(async () => {
  const page = await open('perm');
  try {
    await page.evaluate("window.__h.mount('perm')");
    const entries = await page.evaluate("window.__h.entries('conversation.input.permission')");
    check('permission seat registered in the same cell, priority above host, host locale', entries.length === 2 && entries.some((e) => e.priority === -2 && e.locale === 'permission.access' && e.id === undefined && e.key === undefined), entries);

    for (const theme of ['light', 'dark']) {
      await page.evaluate(`document.body.toggleAttribute('data-ds-dark-theme', ${theme === 'dark'})`);
      for (const [mode, hex] of Object.entries(EXPECT[theme])) {
        await page.evaluate(`window.__h.reset({ permissions: { currentValue: ${JSON.stringify(mode)} } })`);
        await sleep(40);
        const got = await page.evaluate("({ button: window.__h.color('#host-trigger'), icon: window.__h.color('#host-trigger .host-icon svg'), chevron: window.__h.color('#host-trigger .host-chevron'), wrap: getComputedStyle(document.querySelector('#modes .dsc-perm')).display, tone: document.querySelector('#modes .dsc-perm').dataset.dscPerm })");
        check(`[${theme}] ${mode} → ${hex} on text + icon, wrapper display:contents`, got.button === rgb(hex) && got.icon === rgb(hex) && got.wrap === 'contents' && got.tone !== 'default', got);
      }
      await page.shot('perm-' + theme, { x: 0, y: 0, width: 520, height: 140 });
    }

    // 未知预设：不着色，与未包装的参照按钮同色。
    await page.evaluate("document.body.removeAttribute('data-ds-dark-theme')");
    await page.evaluate("window.__h.reset({ permissions: { currentValue: 'custom-preset' } })");
    await sleep(40);
    let got = await page.evaluate("({ button: window.__h.color('#host-trigger'), ref: window.__h.color('#ref-trigger'), tone: document.querySelector('#modes .dsc-perm').dataset.dscPerm })");
    check('unknown preset → untouched host color', got.button === got.ref && got.tone === 'default', got);

    // 透传：hook 已绑、select 已带、t 绑在宿主命名空间、点击真的调到宿主的 select。
    const pass = await page.evaluate("({ catalog: document.querySelector('#host-trigger').dataset.catalog, select: document.querySelector('#host-trigger').dataset.hasSelect, ns: document.querySelector('#host-trigger').dataset.tNs, label: document.querySelector('#host-trigger').getAttribute('aria-label') })");
    check('host props passed through (usePermissionCatalog / select / t ns)', pass.catalog === 'ok' && pass.select === 'yes' && pass.ns === 'permission.access', pass);
    const calls = await page.evaluate("window.__h.reset({ permissions: { currentValue: 'read-only' } }), new Promise((r) => setTimeout(() => { document.querySelector('#host-trigger').click(); setTimeout(() => r(window.__h.calls.select), 20); }, 40))");
    check('click reaches host select(sessionId, preset)', JSON.stringify(calls) === JSON.stringify([['s1', 'read-only']]), calls);

    // 锁定：宿主的 :disabled 规则（label-dimmed）优先，着色被 :not(:disabled) 让开。
    await page.evaluate("window.__h.locked = true; window.__h.reset({ permissions: { currentValue: 'danger-full-access' } })");
    await sleep(40);
    const locked = await page.evaluate("({ disabled: document.querySelector('#host-trigger').disabled, color: window.__h.color('#host-trigger'), icon: window.__h.color('#host-trigger .host-icon svg') })");
    check('locked button is disabled and not tinted', locked.disabled === true && locked.color !== rgb('#e07b00') && locked.icon === locked.color, locked);
    await page.evaluate('window.__h.locked = false');

    // 宿主没有权限条目：与宿主一致，什么都不画。
    await page.evaluate("window.__h.dropHost(); window.__h.reset({ permissions: { currentValue: 'read-only' } })");
    await sleep(40);
    const empty = await page.evaluate("({ html: document.querySelector('#modes').innerHTML, hasButton: Boolean(document.querySelector('#host-trigger')) })");
    check('no host entry → renders nothing (same as host)', empty.hasButton === false && empty.html === '', empty);

    // 查询出错必须抛出去（让槽错误边界弃用本条目、宿主条目复位），而不是悄悄画空把控件弄丢。
    // 故障注入后 React 会注销这个 root，所以先换新 root 再测。
    await page.evaluate('window.__h.resetRoot(); window.__hBreakEntries = true; window.__hErrors = []');
    await page.evaluate("window.__h.mount('perm')");
    await sleep(150);
    const thrown = await page.evaluate('window.__hErrors');
    check('lookup failure throws out of the seat (abdicates) instead of rendering nothing', thrown.some((line) => line.includes('entries broken')), thrown);
    await page.evaluate('window.__hBreakEntries = false; window.__hErrors = []; window.__h.resetRoot(); window.__h.restoreHost()');
    await page.evaluate("window.__h.reset({ permissions: { currentValue: 'danger-full-access' } })");
    await page.evaluate("window.__h.mount('perm')");
    await sleep(100);
    const back = await page.evaluate("({ button: Boolean(document.querySelector('#host-trigger')), color: window.__h.color('#host-trigger') })");
    check('once the fault clears the tinted host trigger renders again', back.button && back.color === rgb('#e07b00'), back);

    // 查询返回非数组同样必须抛出（而不是当成「没有宿主条目」画空）。
    await page.evaluate("window.__h.resetRoot(); window.__hBreakEntries = 'nonarray'; window.__hErrors = []");
    await page.evaluate("window.__h.mount('perm')");
    await sleep(150);
    const nonArray = await page.evaluate('window.__hErrors');
    check('non-array lookup result throws out of the seat too', nonArray.some((line) => line.includes('non-array')), nonArray);
    await page.evaluate("window.__hBreakEntries = false; window.__hErrors = []");
  } finally {
    await finish(page);
  }
  process.exit(summary());
})().catch((error) => {
  console.error(error);
  process.exit(2);
});
