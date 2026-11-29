// 生成 README 配图（assets/*.png，两份 README 引用的 12 个文件名）。用法：node test/shots.cjs [名字过滤 …]
//
// 统一画布：宽高比 5:3、同一圆角与内边距、浅色 #f7f8fa / 深色 #14161a 的中性底（圆角外透明，README 的明暗主题下都不露白边）。
// 每张图都是插件本体在离线测试台里用示例数据渲染的：没有真实会话、没有 key、没有个人路径。
// 页面时钟钉在一个固定时刻，配上固定的额度重置时间——耗时、「更新于」、重置日期每次生成都一样，重新出图不产生无谓 diff。
//
// 插件市场的展示图也在这里出：node test/shots.cjs showcase → docs/preview.svg（英文）、docs/preview.zh.svg（中文）。
'use strict';
const fs = require('fs');
const path = require('path');
const { open, sleep } = require('./cdp.cjs');

const ASSETS = path.join(__dirname, '..', 'assets');
const SCALE = 2; // 位图倍率：CSS 像素坐标不变，位图翻倍。
const PAD = 40; // 画布内边距（CSS px，四边相同）。
const RADIUS = 24; // 画布圆角。
const RATIO = 5 / 3; // 画布宽高比。
const BG = { light: '#f7f8fa', dark: '#14161a' };
const THUMB = 'rgba(13,13,13,.18)'; // 示意的滚动条滑块。
const LIMIT = 150 * 1024; // 每张 PNG 的上限。
const FIXED = Date.parse('2026-11-29T14:32:00+08:00'); // 页面时钟钉在这里（时区见 withPage）。
const q = JSON.stringify;
// README.md / README.en.md 里引用的文件名（不带 .png），收尾时逐个核对。
const FILES = ['hero-light', 'hero-dark', 'model-picker-light', 'model-picker-dark', 'quota-ring-light', 'quota-ring-dark', 'capsule-live', 'capsule-summary', 'capsule-directory', 'tool-cards', 'permission-modes-light', 'permission-modes-dark'];

// ---- 示例数据（全是编的）----
const LINES = ['帮我把 README 的配图重新出一遍，统一成 5:3 的卡片，浅色深色各一套。', '出完逐张检查留白和截断，再跑一遍测试。'];
const TODOS = [
  { content: '列出现有配图的问题', status: 'completed' },
  { content: '定统一画布的尺寸和配色', status: 'completed' },
  { content: '重写出图脚本', status: 'in_progress' },
  { content: '逐张检查明暗两套', status: 'pending' },
  { content: '跑全量测试', status: 'pending' },
];
// 子智能体的任务名要短：浮层最宽 340px，运行名册一行放不下就会被省略号截掉（「检查模型面板 · 可续接 · 运行中 · 1分12秒」刚好）。
const REVIEWER = { id: 'a1', label: 'reviewer', title: '检查模型面板' };
const TESTER = { id: 'a2', label: 'tester', title: '验证额度面板' };
const COMMAND = { name: 'pwsh', detail: 'pnpm run test' };
const LEVELS = ['minimal', 'low', 'medium', 'high', 'max'].map((id, index) => ({ id, name: ['Minimal', 'Low', 'Medium', 'High', 'Max'][index] }));
const QUOTA = {
  ok: true,
  configured: true,
  quota: {
    limits: [
      { type: 'TOKENS_LIMIT', unit: 3, number: 5, percentage: 34, nextResetTime: Date.parse('2026-11-30T02:30:00+08:00') },
      { type: 'TOKENS_LIMIT', unit: 6, number: 1, percentage: 12, nextResetTime: Date.parse('2026-12-06T00:00:00+08:00') },
      { type: 'TIME_LIMIT', unit: 5, number: 1, percentage: 3, nextResetTime: Date.parse('2026-12-31T00:00:00+08:00') },
    ],
    level: 'pro',
  },
  fetchedAt: FIXED,
  cached: false,
};

// ---- 页面侧工具：钉时钟、铺画布、量主角、定格动画 ----
const STAGE = `(() => {
  Date.now = () => ${FIXED};
  const style = document.createElement('style');
  style.id = '__shot-style';
  style.textContent = [
    'html,body{background:transparent!important}',
    'body{padding:0;margin:0}',
    '#root{width:auto}',
    // 出图时按「减少动效」模拟：脸不眨眼、入场不播、转圈不停转，帧帧一样。静止态要和动效里的常态一致：
    // 最高档的气泡照画（由 still() 定格），进行中的转圈不压暗。
    '@media (prefers-reduced-motion:reduce){.dsc-slider-bubbles{display:block!important}.dsc-todo-spin{opacity:1!important}}',
    // 输入卡片离开测试台的白底之后要有一点浮起来的投影（测试台的卡片只有一圈内描边）。
    // 深色下不加投影：近黑的影子落在近黑的底上只剩几级色阶，会看成一圈一圈的灰带，靠描边区分就够了。
    '.composer-card{box-shadow:inset 0 0 0 1px var(--dsw-alias-border-l2),0 1px 2px rgba(13,13,13,.04),0 12px 32px rgba(13,13,13,.08)}',
    'body[data-ds-dark-theme] .composer-card{box-shadow:inset 0 0 0 1px var(--dsw-alias-border-l3)}',
  ].join('');
  document.head.appendChild(style);
  window.__shot = {
    theme(name) { document.body.toggleAttribute('data-ds-dark-theme', name === 'dark'); },
    hide(selector, hidden) { document.querySelectorAll(selector).forEach((el) => { el.style.visibility = hidden ? 'hidden' : ''; }); },
    // 主角的包围盒：各选择器第一处的矩形并集（浮层 portal 到 body，所以要一起量）。
    box(selectors) {
      let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
      for (const selector of selectors) {
        const el = document.querySelector(selector);
        if (!el || !el.getClientRects().length || getComputedStyle(el).visibility === 'hidden') continue;
        const r = el.getBoundingClientRect();
        x0 = Math.min(x0, r.left); y0 = Math.min(y0, r.top); x1 = Math.max(x1, r.right); y1 = Math.max(y1, r.bottom);
      }
      return x0 === Infinity ? null : { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
    },
    // 画布：一块圆角底色铺在主角下面（z-index:-1 = 普通流内容之下、透明页面底之上；浮层 z-index 更高，照旧盖在上面）。
    canvas(rect, background) {
      let el = document.getElementById('__shot-canvas');
      if (!el) { el = document.createElement('div'); el.id = '__shot-canvas'; document.body.insertBefore(el, document.body.firstChild); }
      el.style.cssText = 'position:fixed;z-index:-1;box-sizing:border-box;border-radius:${RADIUS}px;background:' + background + ';left:' + rect.x + 'px;top:' + rect.y + 'px;width:' + rect.width + 'px;height:' + rect.height + 'px';
    },
    // 把所有还在跑的 CSS 动画定格到指定毫秒（无限循环的滑杆气泡等）。
    still(ms = 0) { for (const animation of document.getAnimations()) { animation.pause(); animation.currentTime = ms; } },
    // 主角整体放大（主视觉用）：CSS zoom 等比放大，内部比例不变。
    zoom(factor) { document.getElementById('stage').style.zoom = factor; },
  };
})()`;

/** 画布 = 主角包围盒 + 四边 PAD，短的一边居中补白到 5:3；宽度取 5 的倍数，高度正好是宽度的 3/5。 */
function canvasOf(box, minWidth = 0, pad = PAD) {
  const needW = Math.max(box.width + pad * 2, minWidth);
  const needH = Math.max(box.height + pad * 2, (needW * 3) / 5);
  const width = Math.ceil((needH * RATIO) / 5) * 5;
  const height = (width * 3) / 5;
  return { x: Math.round(box.x + box.width / 2 - width / 2), y: Math.round(box.y + box.height / 2 - height / 2), width, height };
}

const report = [];
const only = process.argv.slice(2);
const wanted = (name) => only.length === 0 || only.some((part) => name.includes(part));

/** 截一张：before（出图前的最后一步）→ 定格 → 量主角 → 铺画布 → 只截画布那块（位图 SCALE 倍）→ 写进 assets/。
 *  pad：画布内边距（主角被 zoom 放大时按同一倍率放大，留白和文字的比例才与其他图一致）。 */
async function shoot(page, name, selectors, theme, { minWidth = 0, pad = PAD, still = 0, before } = {}) {
  if (before) await before(page);
  await page.evaluate(`window.__shot.still(${still})`);
  const box = await page.evaluate(`window.__shot.box(${q(selectors)})`);
  if (!box) throw new Error(name + ': subject not found (' + selectors.join(', ') + ')');
  // 示例文字被省略号截掉算出图事故（改短文案），不许带着半行字发出去。
  const clipped = await page.evaluate(`(() => {
    const out = [];
    for (const selector of ${q(selectors)}) {
      const root = document.querySelector(selector);
      if (!root) continue;
      for (const el of root.querySelectorAll('*')) {
        if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).textOverflow === 'ellipsis') out.push(el.className + ': ' + el.textContent);
      }
    }
    return out;
  })()`);
  if (clipped.length) throw new Error(name + ': sample text clipped with an ellipsis: ' + clipped.join(' | '));
  const canvas = canvasOf(box, minWidth, pad);
  await page.evaluate(`window.__shot.canvas(${q(canvas)}, ${q(BG[theme])})`);
  const { data } = await page.send('Page.captureScreenshot', { format: 'png', clip: { ...canvas, scale: 1 } });
  // 示意的滚动条只属于刚截的那张，不能留到下一张里。
  await page.evaluate("(() => { const bar = document.getElementById('__h-scrollbar'); if (bar) bar.remove(); })()");
  // Chrome 自己的 PNG 编码器已经够紧（逐行选 filter 再压一遍只能再省几个百分点），直接落盘；超了 LIMIT 在结尾报出来。
  const png = Buffer.from(data, 'base64');
  fs.mkdirSync(ASSETS, { recursive: true });
  fs.writeFileSync(path.join(ASSETS, name + '.png'), png);
  const px = png.readUInt32BE(16) + '×' + png.readUInt32BE(20);
  report.push({ name, css: canvas.width + '×' + canvas.height, px, bytes: png.length });
  console.log('assets/' + name + '.png  ' + canvas.width + '×' + canvas.height + ' css → ' + px + ' px  ' + Math.round(png.length / 1024) + ' KB');
}

async function withPage(run) {
  const page = await open('shots', { scale: SCALE });
  try {
    // 视口放大到足够放下最大的画布和浮层；页面底色透明（圆角外才是透明的）；时区、语言、动效偏好都钉住，换机器出图也一样。
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 1100, deviceScaleFactor: SCALE, mobile: false });
    await page.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
    await page.send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Shanghai' });
    await page.send('Emulation.setLocaleOverride', { locale: 'zh-CN' });
    await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await page.evaluate(STAGE);
    await page.evaluate("window.__h.lang = 'zh'");
    // 共享 fixture（__fx.agents / __scenario），但不让它替我们挂场景。
    await page.evaluate(require('./fixtures.cjs').replace("window.__h.mount('dock');", ''));
    return await run(page);
  } finally {
    await page.close();
  }
}

// 示例模型目录照真机搭（用 UIA 读过真实面板）：provider 依次是 DeepSeek 账号 / DeepSeek / zai-coding-cn，
// 当前 provider 下列 GLM-5.3、GLM-5.3-Flash、GLM-5.3-FlashX、GLM-5.4，模型名后面没有徽标。
// GLM 型号只出现在 zai-coding-cn 下；DeepSeek 的两个 provider 下是 DeepSeek-V4-Pro / DeepSeek-V4.1-Flash（宿主内置目录里的两个官方型号）。
const DEEPSEEK_MODELS = ['DeepSeek-V4-Pro', 'DeepSeek-V4.1-Flash'].map((name, index) => ({ id: index === 0 ? 'deepseek-v4-pro' : 'deepseek-flash', name, reasoning: { efforts: LEVELS, defaultEffort: 'medium' } }));
const GLM_MODELS = [['glm-5.3', 'GLM-5.3'], ['glm-5.3-flash', 'GLM-5.3-Flash'], ['glm-5.3-flashx', 'GLM-5.3-FlashX'], ['glm-4.6', 'GLM-5.4']].map(([id, name]) => ({ id, name, reasoning: { efforts: LEVELS, defaultEffort: 'medium' } }));

/** 整份换成上面的示例目录。 */
async function directory(page) {
  await page.evaluate(`window.__h.setGroups(${q([
    { id: 'deepseek-account', name: 'deepseek-account', models: DEEPSEEK_MODELS },
    { id: 'deepseek-official', name: 'DeepSeek', models: DEEPSEEK_MODELS },
    { id: 'zai-coding-cn', name: 'zai-coding-cn', models: GLM_MODELS },
    { id: 'local-ollama', name: 'Ollama', models: [{ id: 'qwen3:8b', name: 'Qwen3 8B' }] },
  ])})`);
}

// ---- 插件市场展示图（docs/preview.svg、docs/preview.zh.svg）----
// 市场详情页只收一张自包含的 SVG（640×300），里面就一张 2 倍位图。拼三块，全是测试台里的真界面：
// 底部输入区全貌（上方一行胶囊，卡片底行是权限档位 / 额度圆环 / 模型触发器），右上模型选择面板
// （右缘贴着模型触发器，像刚点开；去掉团队开关那一行），左上四个权限档位竖排。浅色主题、圆角外透明，明暗页面都能看。
const DOCS = path.join(__dirname, '..', 'docs');
const SHOWCASE = { width: 640, height: 300, top: 32, side: 24, bottom: 24, gap: 12, stripZoom: 0.76 };
const LINES_EN = ['Redo the README screenshots as 5:3 cards, in a light and a dark set.', 'Check each one for padding and clipping, then run the tests.'];

/** 只截主角、不铺画布：连 margin 以内的投影一起截（位图 SCALE 倍）。返回 data URL 和 CSS 像素的尺寸。 */
async function grab(page, selectors, margin) {
  const box = await page.evaluate(`window.__shot.box(${q(selectors)})`);
  if (!box) throw new Error('showcase: subject not found (' + selectors.join(', ') + ')');
  const rect = { x: Math.round(box.x) - margin, y: Math.round(box.y) - margin, width: Math.round(box.width) + margin * 2, height: Math.round(box.height) + margin * 2 };
  const { data } = await page.send('Page.captureScreenshot', { format: 'png', clip: { ...rect, scale: 1 } });
  return { url: 'data:image/png;base64,' + data, width: rect.width, height: rect.height, margin };
}

// 组版在页面里用 canvas 做：各块按 CSS 像素摆到 640×300 的画布上，位图 SCALE 倍。
const COMPOSE = `(async (spec) => {
  const images = await Promise.all(spec.parts.map((part) => new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('showcase: a capture failed to decode'));
    img.src = part.url;
  })));
  const canvas = document.createElement('canvas');
  canvas.width = spec.width * spec.scale;
  canvas.height = spec.height * spec.scale;
  const context = canvas.getContext('2d');
  context.scale(spec.scale, spec.scale);
  spec.parts.forEach((part, index) => context.drawImage(images[index], part.x, part.y, part.width, part.height));
  return canvas.toDataURL('image/png');
})`;

function writePreview(name, url) {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="300" viewBox="0 0 640 300"><image width="640" height="300" href="' + url + '"/></svg>\n';
  fs.mkdirSync(DOCS, { recursive: true });
  fs.writeFileSync(path.join(DOCS, name), svg);
  console.log('docs/' + name + '  ' + Math.round(svg.length / 1024) + ' KB');
}

async function showcase(page, lang) {
  const side = SHOWCASE.side;
  await page.evaluate(`window.__h.lang = ${q(lang)}; window.__shot.theme('light')`);
  await directory(page);

  // 1) 输入区全貌：主视觉那套示例数据，缩到 0.76 倍，贴着底边摆。
  await page.evaluate(`(() => {
    const base = window.__fx.agents([Object.assign({}, ${q(REVIEWER)}, { running: true }), Object.assign({}, ${q(TESTER)}, { running: true })]);
    window.__h.reset({ sessions: base.sessions, statuses: new Map([['s1', { running: true }]].concat(base.pairs)), todos: ${q(TODOS)}, permissions: { currentValue: 'danger-full-access' } });
    window.__h.fetch.set('/api/dsh-pulse/quota', { json: ${q(QUOTA)} });
  })()`);
  await page.evaluate(`window.__h.lang = ${q(lang)}; window.__h.model({ provider: 'zai-coding-cn', model: 'glm-4.6', reasoningEffort: 'max' }); window.__h.composerSpec = { width: 780, lines: ${q(lang === 'en' ? LINES_EN : LINES)} }; window.__h.mount('composer')`);
  await page.waitFor("Boolean(document.querySelector('.dsc-quota .dsc-quota-arc'))");
  await page.evaluate(`window.__shot.zoom(${SHOWCASE.stripZoom})`);
  await sleep(250);
  await page.evaluate('window.__shot.still(1800)');
  const STRIP = 28; // 输入卡片的投影向外留的边。
  const strip = await grab(page, ['#composer'], STRIP);
  const stripTop = SHOWCASE.height - SHOWCASE.bottom - (strip.height - STRIP * 2); // 主角（胶囊行 + 卡片）的上缘
  const parts = [{ ...strip, x: side - STRIP, y: stripTop - STRIP }];
  await page.evaluate('window.__shot.zoom(1)');

  // 2) 模型选择面板：右缘贴着模型触发器的右缘，底边离输入区 12，上缘留 32；高度不够就等比缩小。
  await mountComposer(page, { width: 780, dock: false }, { permissions: { currentValue: 'workspace-write' } }, { provider: 'zai-coding-cn', model: 'glm-4.6', reasoningEffort: 'max' });
  const anchor = await page.evaluate("(() => { const t = document.querySelector('#standard .dsc-modeltrigger').getBoundingClientRect(); const c = document.querySelector('#composer').getBoundingClientRect(); return (t.right - c.left) / c.width; })()");
  await page.evaluate("(() => { const trigger = document.querySelector('#standard .dsc-modeltrigger'); trigger.focus(); trigger.click(); })()");
  await sleep(600);
  await page.evaluate("window.__shot.hide('#composer', true); document.querySelector('.dsc-teamrow').style.display = 'none'; window.__shot.still(1800)");
  const band = stripTop - SHOWCASE.gap - SHOWCASE.top; // 输入区上方那条水平带的高度
  const natural = await page.evaluate("document.querySelector('.dsc-popover').getBoundingClientRect().height");
  await page.evaluate(`document.querySelector('.dsc-popover').style.zoom = ${Math.min(1, band / natural)}`);
  await sleep(150);
  const PANEL = 36; // 浮层的投影更大，留的边也更大。
  const picker = await grab(page, ['.dsc-popover'], PANEL);
  const pickerRight = side + anchor * 780 * SHOWCASE.stripZoom;
  parts.push({ ...picker, x: pickerRight - (picker.width - PANEL * 2) - PANEL, y: stripTop - SHOWCASE.gap - (picker.height - PANEL * 2) - PANEL });

  // 3) 四个权限档位竖排（像展开的档位菜单）：摆在左上，与面板同一条水平带里垂直居中。
  await page.evaluate(`window.__h.lang = ${q(lang)}; window.__h.reset(); window.__h.mount('permgrid')`);
  await page.evaluate("document.getElementById('permgrid').style.cssText += ';grid-template-columns:auto;gap:6px'; window.__shot.zoom(0.9)");
  await sleep(300);
  const pills = await grab(page, ['#permgrid'], 6);
  parts.push({ ...pills, x: side - 6, y: SHOWCASE.top + (band - (pills.height - 12)) / 2 - 6 });
  await page.evaluate('window.__shot.zoom(1)');

  // 量的是主角本身（不含投影留的边）：投影出画布无妨，主角不能出画布，左边一列也不能压到面板上。
  const [stripPart, pickerPart, pillPart] = parts;
  if (pillPart.x + pillPart.width - pillPart.margin > pickerPart.x + pickerPart.margin) throw new Error('showcase: the permission column overlaps the model picker');
  if (parts.some((part) => part.x + part.margin < 0 || part.y + part.margin < 0 || part.x + part.width - part.margin > SHOWCASE.width || part.y + part.height - part.margin > SHOWCASE.height)) throw new Error('showcase: a part falls off the canvas: ' + JSON.stringify(parts.map(({ url, ...rest }) => rest)));
  const url = await page.evaluate(COMPOSE + '(' + q({ width: SHOWCASE.width, height: SHOWCASE.height, scale: SCALE, parts }) + ')');
  return writePreview(lang === 'en' ? 'preview.svg' : 'preview.zh.svg', url);
}

/** 清状态、切模型、挂 composer 场景（见 harness.js 的 Composer）。 */
async function mountComposer(page, spec, state, model) {
  await page.evaluate(`(() => { window.__h.reset(${q(state)}); window.__h.model(${q(model)}); window.__h.composerSpec = ${q(spec)}; window.__h.mount('composer'); })()`);
  await sleep(250);
}

// ---- 各张图 ----

/** 主视觉：完整的输入区——上方 [处理中 2/5][活跃中 2]，卡片里两行示例文字，底行左 [＋][完全权限]，右 [34%][GLM-5.4 Max ⌄][↑]。 */
async function hero(page, theme) {
  await page.evaluate(`window.__shot.theme(${q(theme)})`);
  await page.evaluate(`(() => {
    const base = window.__fx.agents([Object.assign({}, ${q(REVIEWER)}, { running: true }), Object.assign({}, ${q(TESTER)}, { running: true })]);
    window.__h.reset({ sessions: base.sessions, statuses: new Map([['s1', { running: true }]].concat(base.pairs)), todos: ${q(TODOS)}, permissions: { currentValue: 'danger-full-access' } });
    window.__h.fetch.set('/api/dsh-pulse/quota', { json: ${q(QUOTA)} });
  })()`);
  await page.evaluate("window.__h.model({ provider: 'zai-coding-cn', model: 'glm-4.6', reasoningEffort: 'max' }); window.__h.composerSpec = { width: 780, lines: " + q(LINES) + " }; window.__h.mount('composer')");
  await page.waitFor("Boolean(document.querySelector('.dsc-quota .dsc-quota-arc'))");
  // 主角等比放大 1.25 倍：780 的卡片在 1200 宽的画布里占八成，README 缩到 49% 宽时文字还认得出。
  await page.evaluate('window.__shot.zoom(1.25)');
  await sleep(250);
  await shoot(page, 'hero-' + theme, ['#composer'], theme, { minWidth: 1200, pad: PAD * 1.25 });
  await page.evaluate('window.__shot.zoom(1)');
}

/** 模型选择面板：双栏 provider / 模型、思考强度滑杆在最高档（蓝→绿渐变 + 气泡）、团队协作开关。当前是 zai-coding-cn 下的 GLM-5.4。只截面板本身。 */
async function picker(page, theme) {
  await page.evaluate(`window.__shot.theme(${q(theme)})`);
  await mountComposer(page, { width: 780, dock: false }, { permissions: { currentValue: 'workspace-write' } }, { provider: 'zai-coding-cn', model: 'glm-4.6', reasoningEffort: 'max' });
  await page.evaluate("(() => { const trigger = document.querySelector('#standard .dsc-modeltrigger'); trigger.focus(); trigger.click(); })()");
  await sleep(600);
  await page.evaluate("window.__shot.hide('#composer', true)");
  await shoot(page, 'model-picker-' + theme, ['.dsc-popover'], theme, { still: 1800 });
}

/** 额度面板打开：5 小时 34% / 每周 12% / 工具 3%，下面是输入区底行，露出圆环和模型触发器。 */
async function quota(page, theme) {
  await page.evaluate(`window.__shot.theme(${q(theme)})`);
  await page.evaluate("window.__h.fetch.clear(); window.__h.fetch.set('/api/dsh-pulse/quota', { json: " + q(QUOTA) + " })");
  await mountComposer(page, { width: 460, dock: false }, { permissions: { currentValue: 'read-only' } }, { provider: 'zai-coding-cn', model: 'glm-4.6', reasoningEffort: 'max' });
  await page.waitFor("Boolean(document.querySelector('.dsc-quota .dsc-quota-arc'))");
  await sleep(250);
  await page.evaluate("(() => { const ring = document.querySelector('#standard .dsc-quota'); ring.focus(); ring.click(); })()");
  await page.waitFor("document.querySelectorAll('.dsc-popover .dsc-quota-row').length === 3");
  await sleep(500);
  await shoot(page, 'quota-ring-' + theme, ['#composer', '.dsc-popover'], theme);
}

/** 胶囊 + 浮层：只留 dock 行，点开活动胶囊。timing：{ 子智能体 id: 秒 } 改写耗时（fixture 里运行中一律 5 秒、已完成一律 42 秒）。 */
async function capsule(page, name, spec, options = {}) {
  await page.evaluate("window.__shot.theme('light')");
  await page.evaluate(`window.__scenario(${q(spec)})`);
  if (options.timing) {
    await page.evaluate(`(() => {
      const sessions = window.__fx.agents(${q(spec.agents)}).sessions;
      for (const [id, seconds] of Object.entries(${q(options.timing)})) {
        const timing = sessions.byId[id].projectionValues.subagentTiming;
        if (timing.active) { timing.active.since = Date.now() - seconds * 1000; timing.active.through = timing.active.since; } else timing.settledMs = seconds * 1000;
      }
      window.__h.set({ sessions });
    })()`);
  }
  await page.evaluate("window.__h.composerSpec = { dock: true, card: false }; window.__h.mount('composer')");
  await sleep(300);
  await page.evaluate("window.__h.click('#dock .dsc-capsule')");
  await sleep(350);
  if (options.after) await options.after(page);
  await shoot(page, name, ['#dock .dsc-capsule', '.dsc-popover'], 'light', options);
}

/** 子智能体目录：9 个示例智能体，列表限高 7 行、在列表内滚动（滑块是示意，见 harness.js 的 scrollbar）。
 *  reviewer / tester / porter 与其他图是同一批示例智能体（同 id → 同一种头像颜色）。 */
async function directoryShot(page) {
  const list = [
    { id: 'a1', label: 'reviewer', done: true, mode: 'one-shot' },
    { id: 'b1', label: 'implementer', done: true },
    { id: 'a2', label: 'tester', done: true },
    { id: 'a3', label: 'porter', done: false },
    { id: 'b2', label: 'scout', done: true },
    { id: 'b3', label: 'writer', done: true },
    { id: 'b4', label: 'auditor', done: true, mode: 'one-shot' },
    { id: 'b5', label: 'debugger', running: true },
    { id: 'b6', label: 'optimizer', done: true },
  ];
  await capsule(
    page,
    'capsule-directory',
    { running: true, agents: list },
    {
      timing: { b5: 96 },
      async after(page) {
        // 只有 scout 底下还有一层（收着）：其余标成叶子，行首不出展开箭头。
        await page.evaluate(`(() => {
          const direct = window.__fx.agents(${q(list)}).sessions;
          const projections = { s1: direct.projectionsBySession.s1 };
          for (const agent of ${q(list)}) projections[agent.id] = { values: { subagentCatalog: agent.id === 'b2' ? [{ id: 'n1', label: 'linker', mode: 'continuable' }, { id: 'n2', label: 'reader', mode: 'one-shot' }] : [] } };
          window.__h.set({ sessions: { projectionsBySession: projections, byId: direct.byId } });
        })()`);
        await sleep(200);
        await page.evaluate("document.querySelector('.dsc-popover [data-dsc-directory=subagents]').click()");
        await sleep(350);
      },
      async before(page) {
        const thumb = await page.evaluate(`window.__h.scrollbar('.dsc-popover ul.dsc-scroll', ${q(THUMB)})`);
        if (!thumb) throw new Error('capsule-directory: the directory list does not overflow');
      },
    },
  );
}

/** 对话流里三张子智能体卡片竖排：运行中 / 已完成 / 异常结束。 */
async function toolCards(page) {
  const cards = [
    { id: REVIEWER.id, name: REVIEWER.label, title: REVIEWER.title, state: 'running', seconds: 48 },
    { id: TESTER.id, name: TESTER.label, title: TESTER.title, state: 'done', seconds: 63 },
    { id: 'a3', name: 'porter', title: '移植额度圆环', state: 'ended', seconds: 8 },
  ];
  await page.evaluate("window.__shot.theme('light')");
  await page.evaluate(`(() => {
    const cards = ${q(cards)};
    const catalog = cards.map((card, index) => ({ id: card.id, label: card.name, mode: 'continuable', name: card.name, createdAt: ${FIXED} - 60000 + index }));
    const byId = {};
    const statuses = [['s1', { running: true }]];
    cards.forEach((card) => {
      byId[card.id] = { running: card.state === 'running', title: card.title, projectionValues: { subagentTiming: card.state === 'running'
        ? { settledMs: 0, active: { since: ${FIXED} - card.seconds * 1000, through: ${FIXED} - card.seconds * 1000 }, lastTurnCompleted: undefined }
        : { settledMs: card.seconds * 1000, active: null, lastTurnCompleted: card.state === 'done' } } };
      if (card.state === 'running') statuses.push([card.id, { running: true }]);
    });
    window.__h.reset({ sessions: { projectionsBySession: { s1: { values: { subagentCatalog: catalog } } }, byId }, statuses: new Map(statuses) });
    window.__h.cards = cards.map((card) => ({ phase: 'result', block: { args: { text: (key) => ({ name: card.name, description: card.title, prompt: '按清单逐项过一遍，把问题列成表。' })[key] }, meta: { kind: 'activation', name: card.name } } }));
    window.__h.mount('tools');
  })()`);
  await sleep(400);
  await shoot(page, 'tool-cards', ['#toolstack'], 'light');
}

/** 四个档位的权限触发器排成两行两列：完全权限橙 / 工作区内修改蓝 / 仅可查看绿 / 自动审查紫。主角小，放大 1.5 倍出图。 */
async function permModes(page, theme) {
  await page.evaluate(`window.__shot.theme(${q(theme)})`);
  await page.evaluate("window.__h.reset(); window.__h.mount('permgrid')");
  await page.evaluate('window.__shot.zoom(1.5)');
  await sleep(300);
  await shoot(page, 'permission-modes-' + theme, ['#permgrid'], theme, { pad: PAD * 1.5 });
  await page.evaluate('window.__shot.zoom(1)');
}

(async () => {
  // 输入区一家的图共用一页（模型目录改过一次就都在）。
  if (['hero', 'model-picker', 'quota-ring'].some(wanted)) {
    await withPage(async (page) => {
      await directory(page);
      for (const theme of ['light', 'dark']) {
        if (wanted('hero')) await hero(page, theme);
        if (wanted('model-picker')) await picker(page, theme);
        if (wanted('quota-ring')) await quota(page, theme);
      }
    });
  }
  if (['capsule', 'tool-cards'].some(wanted)) {
    await withPage(async (page) => {
      if (wanted('capsule-live')) await capsule(page, 'capsule-live', { running: true, agents: [{ ...REVIEWER, running: true }, { ...TESTER, running: true }], commands: [{ ...COMMAND, running: true }] }, { timing: { a1: 72, a2: 48 } });
      if (wanted('capsule-summary')) await capsule(page, 'capsule-summary', { running: false, agents: [{ ...REVIEWER, done: true }, { ...TESTER, done: true }], commands: [{ ...COMMAND, running: false }] }, { timing: { a1: 75, a2: 42 } });
      if (wanted('capsule-directory')) await directoryShot(page);
      if (wanted('tool-cards')) await toolCards(page);
    });
  }
  if (wanted('permission-modes')) {
    await withPage(async (page) => {
      for (const theme of ['light', 'dark']) await permModes(page, theme);
    });
  }
  if (wanted('showcase')) {
    await withPage(async (page) => {
      for (const lang of ['en', 'zh']) await showcase(page, lang);
    });
    // 市场建议全部语言变体加起来不超过 1 MiB（单张的硬上限是 5 MiB）。
    const total = ['preview.svg', 'preview.zh.svg'].reduce((sum, name) => sum + fs.statSync(path.join(DOCS, name)).size, 0);
    console.log('showcase variants total ' + Math.round(total / 1024) + ' KB');
  }
  // 收尾核对：README 引用的每个文件都在、都在上限以内（带过滤参数跑时只核对这次出的）。
  const names = only.length ? report.map((item) => item.name) : FILES;
  const over = [];
  for (const name of names) {
    const file = path.join(ASSETS, name + '.png');
    if (!fs.existsSync(file)) {
      console.log('MISSING: assets/' + name + '.png');
      over.push(name);
      continue;
    }
    const bytes = fs.statSync(file).size;
    if (bytes > LIMIT) {
      console.log('OVER 150 KB: assets/' + name + '.png  ' + Math.round(bytes / 1024) + ' KB');
      over.push(name);
    }
  }
  console.log('\n' + names.length + ' image(s) expected in assets/, ' + (over.length ? over.length + ' missing or over 150 KB' : 'all present and within 150 KB'));
  if (over.length) process.exit(1);
})().catch((error) => {
  console.error(error);
  process.exit(2);
});
