// 模型座位（面板）：触发器、打开后的角色与焦点、选中负载、滑杆渐变、切换 Toast 的 3 秒计时。
// 回归点：Toast 的 effect 曾依赖每次渲染都换新的内联回调，流式期间 3 秒计时被反复重置。
'use strict';
const { open, check, summary, sleep, finish } = require('./cdp.cjs');

(async () => {
  const page = await open('model', { port: 9381 });
  try {
    await page.evaluate("window.__h.mount('model')");
    await sleep(100);
    const trig = await page.evaluate("({ text: document.querySelector('#model .dsc-modeltrigger').textContent, aria: document.querySelector('#model .dsc-modeltrigger').getAttribute('aria-label') })");
    check('trigger shows current model + effort', trig.text.includes('GLM-5.4') && trig.text.includes('Max') && trig.aria.includes('GLM-5.4') && trig.aria.includes('Max'), trig);

    await page.evaluate("document.querySelector('#model .dsc-modeltrigger').focus(); document.querySelector('#model .dsc-modeltrigger').click()");
    await sleep(350);
    const panel = await page.evaluate(`(() => {
      const p = document.querySelector('.dsc-popover');
      if (!p) return null;
      const box = (el) => ({ role: el.getAttribute('role'), sel: el.getAttribute('aria-selected'), chk: el.getAttribute('aria-checked'), text: el.textContent });
      const fill = p.querySelector('.dsc-slider-fill');
      const before = fill ? getComputedStyle(fill, '::before') : null;
      return {
        wide: p.classList.contains('dsc-popover--wide'),
        focused: document.activeElement === p,
        tabIndex: p.getAttribute('tabindex'),
        providers: Array.from(p.querySelectorAll('.dsc-modelpop-side [role=option]')).map(box),
        group: p.querySelector('.dsc-modelpop-main').getAttribute('role'),
        groupLabel: p.querySelector('.dsc-modelpop-main').getAttribute('aria-label'),
        radios: Array.from(p.querySelectorAll('[role=radio]')).map(box),
        slider: Boolean(p.querySelector('.dsc-slider')),
        bubbles: p.querySelectorAll('.dsc-slider-bubble').length,
        team: Boolean(p.querySelector('.dsc-switch')),
        gradient: before ? { opacity: before.opacity, image: before.backgroundImage } : null,
        highspeed: fill ? fill.dataset.highspeed : null,
      };
    })()`);
    check('panel opens as a wide dialog that takes focus', panel && panel.wide && panel.focused && panel.tabIndex === '-1', panel && { wide: panel.wide, focused: panel.focused });
    check('provider list is a listbox with aria-selected; active provider selected', panel && panel.providers.length === 3 && panel.providers.map((p) => p.role).join() === 'option,option,option' && panel.providers[1].sel === 'true' && panel.providers.every((p) => p.chk === null), panel && panel.providers);
    check('model rows are radios inside a labelled radiogroup, current model checked', panel && panel.group === 'radiogroup' && panel.radios.length === 2 && panel.radios[0].chk === 'true' && panel.radios[1].chk === 'false', panel && { group: panel.group, label: panel.groupLabel, radios: panel.radios });
    check('max effort shows the blue→green gradient layer with bubbles; slider + team switch present', panel && panel.gradient && panel.gradient.opacity === '1' && /oklch/.test(panel.gradient.image) && panel.gradient.image.includes('rgb(59, 130, 246)') && panel.gradient.image.includes('rgb(34, 197, 94)') && panel.bubbles > 0 && panel.slider && panel.team, panel && { gradient: panel.gradient, bubbles: panel.bubbles, slider: panel.slider, team: panel.team });

    // README 配图（假数据，干净背景）：GLM-5.4 · Max。
    await page.shot('readme-model-full');

    // 键盘焦点环：用真实的 Tab 键把焦点移到 range 输入上（:focus-visible 只认键盘焦点），
    // 环应画在外层容器上（输入自己不画）。
    await page.evaluate("document.querySelectorAll('.dsc-popover [role=radio]')[1].focus()");
    for (const type of ['keyDown', 'keyUp']) {
      await page.send('Input.dispatchKeyEvent', { type, key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    }
    await sleep(80);
    const ring = await page.evaluate("(function () { const r = document.querySelector('.dsc-slider-range'); const s = getComputedStyle(document.querySelector('.dsc-slider')); return { active: document.activeElement === r, outline: s.outlineStyle, width: s.outlineWidth, rangeOutline: getComputedStyle(r).outlineStyle }; })()");
    check('keyboard focus on the slider draws a focus ring on its container', ring.active && ring.outline !== 'none' && parseFloat(ring.width) > 0 && ring.rangeOutline === 'none', ring);
    await page.evaluate("document.querySelector('.dsc-popover').focus()");

    // 选 GLM-5.3-FlashX：目标模型支持同一档位 → 负载带上当前档位；面板保持打开。
    await page.evaluate("document.querySelectorAll('.dsc-popover [role=radio]')[1].click()");
    await sleep(400);
    const picks = await page.evaluate('window.__h.calls.model');
    check('choosing a model submits provider + model + the retained effort', JSON.stringify(picks) === JSON.stringify([{ provider: 'deepseek-official', model: 'glm-5.3-flashx', reasoningEffort: 'max' }]), picks);
    const after = await page.evaluate("({ open: Boolean(document.querySelector('.dsc-popover')), toast: (document.querySelector('.dsc-switchtoast') || {}).textContent || null, highspeed: (document.querySelector('.dsc-slider-fill') || {}).dataset ? document.querySelector('.dsc-slider-fill').dataset.highspeed : null })");
    check('panel stays open; toast announces the switch; FlashX switches the slider to the highspeed variant', after.open && after.toast === '已从 GLM-5.4 切换至 GLM-5.3-FlashX' && after.highspeed === 'true', after);

    // Toast 计时：期间每 250ms 用真实的状态更新强制整棵树重渲染（切 window.__h.lang 不会触发渲染，等于没测），
    // 3 秒后必须消失。用渲染计数证明重渲染确实发生了。
    const born = Date.now();
    const rendersBefore = await page.evaluate('window.__hModelRenders');
    for (let i = 0; i < 9; i += 1) {
      await sleep(250);
      await page.evaluate(`window.__h.reset({ todos: [{ content: 'tick ${i}', status: 'pending' }] })`);
    }
    await sleep(1200);
    const gone = await page.evaluate("({ toast: Boolean(document.querySelector('.dsc-switchtoast')), renders: window.__hModelRenders })");
    gone.elapsed = Date.now() - born;
    check('re-renders really happened during the toast window', gone.renders - rendersBefore >= 6, { before: rendersBefore, after: gone.renders });
    check('toast disappears ~3s after the switch despite re-renders', gone.toast === false && gone.elapsed >= 3000 && gone.elapsed < 4200, gone);

    // Escape 关闭面板，焦点还给触发器。
    await page.evaluate("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
    await sleep(120);
    const closed = await page.evaluate("({ open: Boolean(document.querySelector('.dsc-popover')), focusBack: document.activeElement === document.querySelector('#model .dsc-modeltrigger') })");
    check('Escape closes the panel and returns focus to the trigger', !closed.open && closed.focusBack, closed);

    // 普通重渲染不弹 Toast。
    await page.evaluate("window.__h.reset({ todos: [{ content: 'x', status: 'pending' }] })");
    await sleep(80);
    check('no toast on plain re-renders', (await page.evaluate("Boolean(document.querySelector('.dsc-switchtoast'))")) === false);
  } finally {
    await finish(page, 'model');
  }
  process.exit(summary());
})().catch((error) => {
  console.error(error);
  process.exit(2);
});
