// 模型座位（面板）：触发器、打开后的角色与焦点、选中负载、滑杆渐变（普通 / 高速档）、切换 Toast 的 3 秒计时、
// 面板打开期间切换模型 / 档位的逐帧稳定性（真机几何：触发器贴右）。
// 回归点：① Toast 的 effect 曾依赖每次渲染都换新的内联回调，流式期间 3 秒计时被反复重置；
// ② 高速档渐变起点曾用 DSH 的 brand 变量（发黑），且非最高档仍是绿底；
// ③ 提交期间整列原生 disabled 变灰并丢焦点；浮层定位经 React 状态再渲染，面板变高的那一帧底边脱开；
//    浮层宽度钉住因为原地改 state 对象从未生效；锚点横向平移时浮层不跟随。
'use strict';
const { open, check, summary, sleep, finish } = require('./cdp.cjs');

const { motion } = require('./motion.cjs');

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

    // ---- 面板打开期间切换模型 / 档位的稳定性（真机几何）----
    // 真机上触发器在 composer 底行右侧、紧挨发送按钮：贴右——文字一变宽，右边沿不动、左边沿移动。
    // 宿主 ModelDirectory.select 至少推两次快照：先置 pending（提交期间），再落 current / 清 pending。
    // 视口放到 1200 宽：浮层不被右沿夹住（被夹住时 left 本来就不动，位移为 0 的断言会假通过）。
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 800, deviceScaleFactor: 1, mobile: false });
    const GLM = "{ provider: 'deepseek-official', model: 'glm-5.4', reasoningEffort: 'max' }";
    const FLASHX = "{ provider: 'deepseek-official', model: 'glm-5.3-flashx', reasoningEffort: 'max' }";
    const openPanel = async (current = GLM) => {
      await page.evaluate(`window.__h.model(${current}); window.__h.mount('model')`);
      await sleep(150);
      await page.evaluate("document.querySelector('#model .dsc-modeltrigger').focus(); document.querySelector('#model .dsc-modeltrigger').click()");
      await sleep(350);
    };
    const sample = async (action, ms = 1300) => motion(await page.evaluate(`window.__h.frames(() => { ${action} }, ${ms})`));
    // 「纹丝不动」= 浮层左沿 / 宽度 / 底边间距逐帧不变、浮层到触发器右沿的距离不变、行从不变灰、
    // 浮层里不出现原生 disabled。
    const still = (label, m, extra) => check(label, m.popLeft === 0 && m.popWidth === 0 && m.gapError === 0 && m.edgeOffset === 0 && m.dimFrames === 0 && m.nativeDisabled === 0 && (extra ? extra(m) : true), m);
    const rigid = (m) => m.popTop === 0;
    // 触发器贴右：右沿与字形槽的几何不随文字变化。
    const rightAnchored = (m) => m.trigRight.min === m.trigRight.max && m.glyphWidth.min === m.glyphWidth.max && m.trigHeight.min === m.trigHeight.max;
    const keptRow = (m) => m.focus.length === 1 && m.focus[0] === 'row';
    await openPanel();
    const geo = await page.evaluate("({ pop: window.__h.rect('.dsc-popover'), trig: window.__h.rect('#model .dsc-modeltrigger'), send: window.__h.rect('#send'), vw: innerWidth })");
    check('panel floats above the trigger; the trigger sits right before the send button (right-anchored) and the panel is unclamped (a horizontal shift would be visible)', geo.pop.left > 12 && geo.pop.left + geo.pop.width < geo.vw - 13 && Math.abs(geo.trig.top - (geo.pop.top + geo.pop.height) - 8) <= 1 && Math.abs(geo.send.left - (geo.trig.left + geo.trig.width) - 12) <= 1, geo);

    // 切到名字更长的模型（GLM-5.4 → GLM-5.3-FlashX，触发器向左变宽）；行先聚焦再点，提交期间焦点不能丢。
    // 提交在途时再点另一行：必须被点击守卫拦住，不重复提交。
    await page.evaluate("window.__modelSelectDelay = 400; window.__modelSelectOrder = 'current-first'");
    const submitsBefore = await page.evaluate('window.__h.calls.model.length');
    const widen = await sample("const row = document.querySelectorAll('.dsc-popover [role=radio]')[1]; row.focus(); row.click(); setTimeout(() => document.querySelectorAll('.dsc-popover [role=radio]')[0].click(), 100);");
    still('model switch (longer name): popover stays put, no row dims, focus stays on the row, trigger stays right-anchored', widen, (m) => rigid(m) && rightAnchored(m) && keptRow(m) && m.trigWidth.max > m.trigWidth.min);
    check('a click on another row while the submit is pending is ignored (no duplicate submit)', (await page.evaluate('window.__h.calls.model.length')) === submitsBefore + 1, await page.evaluate('window.__h.calls.model.slice(-2)'));
    // 切回名字更短的模型（触发器变窄）；回执先到、投影后到。
    await page.evaluate("window.__modelSelectOrder = 'clear-first'");
    const narrow = await sample("const row = document.querySelectorAll('.dsc-popover [role=radio]')[0]; row.focus(); row.click();");
    still('model switch back (shorter name), receipt before projection: popover stays put, no row dims, focus stays on the row', narrow, (m) => rigid(m) && rightAnchored(m) && keptRow(m));
    // 切换档位（Max → High）：滑杆上按一次方向键。档位名紧跟模型名（不再占固定宽度）：触发器贴右、高度不变，
    // 宽度随文字变化并有过渡；浮层与行照旧纹丝不动。
    const effort = await sample("window.__h.pressRange('.dsc-popover .dsc-slider-range', 3)");
    still('effort switch (Max → High): popover stays put, no row dims, trigger stays right-anchored while its width follows the label', effort, (m) => rigid(m) && rightAnchored(m));
    const hug = await page.evaluate("(() => { const n = document.querySelector('#model .dsc-mrow-name').getBoundingClientRect(); const e = document.querySelector('#model .dsc-modelseat-effort'); const r = e.getBoundingClientRect(); return { gap: r.left - n.right, ghost: Boolean(document.querySelector('.dsc-modelseat-effort-ghost')), text: e.textContent }; })()");
    check('the effort label hugs the model name (6px gap, no reserved width)', !hug.ghost && hug.text === 'High' && hug.gap >= 5 && hug.gap <= 7, hug);
    const effortCalls = await page.evaluate('window.__h.calls.model.slice(-3)');
    check('effort switch submits the new level for the current model', JSON.stringify(effortCalls[2]) === JSON.stringify({ provider: 'deepseek-official', model: 'glm-5.4', reasoningEffort: 'high' }), effortCalls);
    // 真机根因（用户截图）：切换后宿主会后台重拉模型列表（status='loading'，列表还在），面板顶上多出
    // 「正在刷新模型列表…」一行，把列表顶下去再弹回来。已有列表时这一行不能出现，面板高度逐帧不变。
    await page.evaluate("window.__modelSelectReload = 600");
    const reload = await sample("document.querySelectorAll('.dsc-popover [role=radio]')[1].focus(); document.querySelectorAll('.dsc-popover [role=radio]')[1].click(); setTimeout(() => { window.__reloadProbe = { status: window.__modelState.status, refreshing: document.querySelector('.dsc-popover').textContent.includes('正在刷新模型列表') }; }, 650);", 1500);
    const probe = await page.evaluate('window.__reloadProbe');
    check('after a switch the host reloads the model list in the background (simulated: status=loading while the list is still there)', probe && probe.status === 'loading', probe);
    check('…the panel shows no “正在刷新模型列表…” row and keeps its height on every frame (the real cause of the shake)', probe && probe.refreshing === false && rigid(reload) && reload.popHeight.min === reload.popHeight.max && reload.popWidth === 0, { probe, popTop: reload.popTop, popHeight: reload.popHeight });
    await page.evaluate('window.__modelSelectReload = 0');
    // 切到没有档位的模型（换 provider 页签 → Qwen3 8B：模型列变窄、底部滑杆整块消失）——
    // 面板变矮时底边每一帧都仍贴着触发器，宽度与左沿不随内容变。
    await openPanel();
    const shrink = await sample("document.querySelectorAll('.dsc-popover [role=option]')[2].click(); setTimeout(() => { const row = document.querySelector('.dsc-popover [role=radio]'); row.focus(); row.click(); }, 100);");
    check('switching to a model without effort levels shrinks the panel; its bottom edge stays on the trigger every frame, width and left edge unchanged', shrink.popHeight.max > shrink.popHeight.min + 20 && shrink.popLeft === 0 && shrink.popWidth === 0 && shrink.gapError === 0 && shrink.edgeOffset === 0 && shrink.dimFrames === 0 && shrink.nativeDisabled === 0 && shrink.focus[shrink.focus.length - 1] === 'row', shrink);

    // composer 整体平移（窗口缩放、侧栏开合把卡片挪走）：浮层要跟着触发器走，到右沿的距离不变。
    await openPanel();
    const follow = await sample("document.getElementById('model').style.left = '124px';", 400);
    check('composer translating horizontally → open panel follows the trigger, keeping its distance to the right edge', Math.abs(follow.end.trigRight - 50) <= 1 && Math.abs(follow.end.popLeft - follow.end.trigRight) <= 1 && follow.edgeOffset === 0 && follow.gapError === 0 && follow.popWidth === 0, follow);

    // ---- 高速档滑杆（ZCode composer-thought-slider）----
    // GLM FlashX / Highspeed：填充条在所有档位都是 blue-500（#3b82f6）；只有最高档叠 blue-500 → purple-500
    // （#a855f7，oklab）渐变层。起点必须是字面值 blue-500——用 DSH 的 brand 变量会发黑（用户反馈）。
    const BLUE = 'rgb(59, 130, 246)';
    const PURPLE = 'rgb(168, 85, 247)';
    const GREEN = 'rgb(34, 197, 94)';
    const sliderLook = () => page.evaluate(`(() => {
      const fill = document.querySelector('.dsc-popover .dsc-slider-fill');
      const before = getComputedStyle(fill, '::before');
      return { base: getComputedStyle(fill).backgroundColor, highspeed: fill.dataset.highspeed, max: fill.dataset.max, opacity: before.opacity, image: before.backgroundImage };
    })()`);
    const gradient = (image, from, to) => /^linear-gradient\(90deg in oklab, /.test(image) && image.indexOf(from) >= 0 && image.indexOf(to) > image.indexOf(from);
    await page.evaluate('window.__modelSelectDelay = 0');
    await openPanel(FLASHX);
    const atMax = await sliderLook();
    check('highspeed model at max: blue→purple gradient layer (oklab) over a blue fill', atMax.base === BLUE && atMax.highspeed === 'true' && atMax.max === 'true' && atMax.opacity === '1' && gradient(atMax.image, BLUE, PURPLE) && atMax.image.indexOf(GREEN) < 0, atMax);
    await page.evaluate("window.__h.pressRange('.dsc-popover .dsc-slider-range', 3)");
    await sleep(300);
    const belowMax = await sliderLook();
    check('highspeed model below max: solid blue-500 fill, gradient layer hidden', belowMax.base === BLUE && belowMax.highspeed === 'true' && belowMax.max === undefined && belowMax.opacity === '0', belowMax);
    await page.evaluate("window.__h.pressRange('.dsc-popover .dsc-slider-range', 1)");
    await sleep(300);
    const low = await sliderLook();
    check('highspeed model two levels down: still blue-500', low.base === BLUE && low.highspeed === 'true' && low.opacity === '0', low);
    // 普通模型不变：非最高档绿底、无 highspeed 标记。
    await openPanel();
    await page.evaluate("window.__h.pressRange('.dsc-popover .dsc-slider-range', 2)");
    await sleep(300);
    const plain = await sliderLook();
    check('regular model keeps its green fill below max (unchanged)', plain.base === GREEN && plain.highspeed === undefined && plain.opacity === '0', plain);
  } finally {
    await finish(page, 'model');
  }
  process.exit(summary());
})().catch((error) => {
  console.error(error);
  process.exit(2);
});
