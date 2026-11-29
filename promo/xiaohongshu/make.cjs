#!/usr/bin/env node
'use strict';
// 小红书卡片生成器：把 assets/ 里的截图排成 6 张 1080×1440（3:4）的 PNG，输出到本目录。
//
//   node promo/xiaohongshu/make.cjs           全部重出
//   node promo/xiaohongshu/make.cjs --only 3  只重出 03
//   node promo/xiaohongshu/make.cjs --out <目录>  写到别的目录（比如 %TEMP%），用来试排或对比，不动正式产物
//
// 无 npm 依赖；脚本本身只用到 Node 20 的 API，但 test/cdp.cjs 依赖全局 WebSocket，实际要 Node ≥ 22（v22.21.1 上验证过）。
// 复用 test/cdp.cjs 的无头 Chrome（CDP）：每张卡先在 1080×1440 的页面里排好版，
// 自检（图片都加载、文字不溢出、都在 60px 边距内）通过后才截图；任何一项不过就直接报错退出，不留坏图。
// 文字用系统字体，图片以 base64 内联，所以结果只取决于本脚本、icon.svg 和 assets/ 里的源图。

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { open } = require('../../test/cdp.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const ASSETS = path.join(ROOT, 'assets');
const W = 1080;
const H = 1440;
const MARGIN = 60;
const STACK_GAP = 20; // 两张截图竖排的间距
const MAX_BYTES = 2_500_000; // 小红书单张 2.5 MB 的上限，按 10^6 算，留了余量
const FONT = '"Microsoft YaHei UI","Microsoft YaHei","PingFang SC","Noto Sans SC",sans-serif';
const INK = '#14161a';
const GREY = '#6b7280';
const FOOT = '#8b929e';
const LINE = '#e4e7ec';
const ACCENT = '#4d6bfe';

const CARDS = [
  { file: '01-cover.png', kind: 'cover' },
  {
    file: '02-model-picker.png',
    tag: '02 · 模型选择面板',
    page: '2/6',
    title: '双栏选模型，\n带思考强度滑杆',
    caption: '开着面板换模型、换档位，面板纹丝不动',
    images: ['model-picker-light.png', 'model-picker-dark.png'],
  },
  {
    file: '03-capsules.png',
    tag: '03 · 状态胶囊',
    page: '3/6',
    title: '状态胶囊：\n谁在跑、谁做完了',
    caption: '跑完变「已完成」，刷新页面也还在',
    images: ['capsule-live.png', 'capsule-summary.png'],
  },
  {
    file: '04-quota.png',
    tag: '04 · 额度圆环',
    page: '4/6',
    title: 'GLM Coding Plan\n额度圆环',
    caption: '5 小时窗口用了多少，绿 → 黄 → 红；悬停看详情',
    images: ['quota-ring-light.png', 'quota-ring-dark.png'],
  },
  {
    file: '05-subagents.png',
    tag: '05 · 子智能体卡片',
    page: '5/6',
    title: '每个子智能体\n都有一张会动的脸',
    // 标题说「会动的脸」，说明文字补卡片上还能看到什么：状态与用时。不重复标题。
    caption: '运行中、已完成、异常结束，卡片上直接看状态和用时',
    images: ['tool-cards.png'],
  },
  {
    file: '06-permission.png',
    tag: '06 · 权限配色',
    page: '6/6',
    title: '四种权限模式，\n四种颜色',
    caption: '完全权限橙 · 工作区内修改蓝 · 仅可查看绿 · 自动审查紫',
    images: ['permission-modes-light.png', 'permission-modes-dark.png'],
    footer: 'MIT 开源 · github.com/DanMo661/DSH-Zui',
  },
];

// ---- 读源图：顺便记下指纹（尺寸、修改时间、sha256 前 12 位），出图后打印，方便对上是哪一版素材 ----
const usedAssets = new Map();
function readTracked(absolute, kind) {
  const buf = fs.readFileSync(absolute);
  const stat = fs.statSync(absolute);
  const entry = usedAssets.get(absolute) || {
    size: kind === 'png' ? `${buf.readUInt32BE(16)}x${buf.readUInt32BE(20)}` : 'svg',
    mtime: stat.mtime.toTimeString().slice(0, 8),
    sha: crypto.createHash('sha256').update(buf).digest('hex').slice(0, 12),
  };
  usedAssets.set(absolute, entry);
  return `data:image/${kind};base64,` + buf.toString('base64');
}
const png = (file) => `<img src="${readTracked(path.join(ASSETS, file), 'png')}" alt="${file}">`;

const CSS = `
*,*::before,*::after{box-sizing:border-box}
html,body{margin:0;padding:0;width:${W}px;height:${H}px;overflow:hidden;background:#f5f6fa}
body{font-family:${FONT};color:${INK}}
.card{position:relative;width:${W}px;height:${H}px;overflow:hidden;background:#f5f6fa}
.bg{position:absolute;inset:0;overflow:hidden}
.blob{position:absolute;top:-320px;right:-260px;width:1000px;height:1000px;border-radius:50%;
  background:radial-gradient(circle at 50% 50%,rgba(77,107,254,.30) 0%,rgba(77,107,254,.14) 38%,rgba(77,107,254,0) 68%)}
.blob2{top:40px;right:300px;width:560px;height:560px;
  background:radial-gradient(circle at 50% 50%,rgba(136,92,245,.13) 0%,rgba(136,92,245,0) 68%)}
.content{position:absolute;inset:${MARGIN}px;display:flex;flex-direction:column}

.tag{align-self:flex-start;padding:10px 28px;border-radius:999px;background:#fff;border:1px solid ${LINE};
  font-size:34px;line-height:1.4;color:${INK};white-space:nowrap;box-shadow:0 6px 18px rgba(20,22,26,.05)}
/* 标题的行高比 YaHei 的字体度量盒（约 1.27em）矮，scrollHeight 会多出底下那截。上下垫等量 padding 让盒子真正装得下文字，
   外边距相应减掉同样的量：行距和视觉间距都没变，自检也不用放水。 */
.title{margin:16px 0 0;padding:6px 0;font-size:80px;line-height:1.2;font-weight:700;color:${INK}}
.caption{margin:4px 0 0;font-size:36px;line-height:1.4;color:${GREY};white-space:nowrap}
.panel{margin-top:28px;flex:1 1 0;min-height:0;display:flex;flex-direction:column;align-items:center;justify-content:center;
  gap:${STACK_GAP}px;padding:24px;background:#fff;border-radius:40px;box-shadow:0 24px 60px rgba(20,22,26,.08);overflow:hidden}
.panel img{display:block;flex:0 0 auto;height:auto;border-radius:18px}
.footer{margin-top:28px;display:flex;justify-content:space-between;align-items:baseline;
  font-size:28px;line-height:1.4;color:${FOOT};white-space:nowrap}
.footer-cta{justify-content:center}
.footer-cta span{color:${ACCENT}}

.cover .content{align-items:center;justify-content:space-between;text-align:center}
.cover-top{display:flex;flex-direction:column;align-items:center;align-self:stretch}
.icon{display:block;width:140px;height:140px;filter:drop-shadow(0 12px 26px rgba(77,107,254,.32))}
/* 同 .title：120px × 1.15 的行盒比字体度量盒矮，上下垫 8px。 */
.cover-title{margin:22px 0 0;padding:8px 0;font-size:120px;line-height:1.15;font-weight:700;color:${INK}}
.cover-sub{align-self:stretch;margin:14px 0 0;font-size:40px;line-height:1.4;color:${GREY};white-space:nowrap}
/* 封面主图是一条宽幅横带：容器定高，整张 hero 用 object-fit:cover 铺满，只露出中间 composer 那一条
   （composer 在源图里约占 y 37%–64%，47% 的定位让它上下都留一点空气）。 */
.cover-panel{width:900px;height:420px;padding:24px;background:#fff;border-radius:40px;box-shadow:0 24px 60px rgba(20,22,26,.08)}
.cover-panel img{display:block;width:100%;height:100%;object-fit:cover;object-position:50% 47%;border-radius:28px}
.pills{display:flex;gap:12px}
.pills span{display:inline-block;padding:14px 18px;border-radius:999px;background:#fff;border:1px solid ${LINE};
  font-size:30px;line-height:1.4;color:${INK};white-space:nowrap}
.cover-url{margin:26px 0 0;font-size:32px;line-height:1.4;color:${ACCENT}}
`;

const BLOB = '<div class="bg" data-deco><i class="blob"></i><i class="blob blob2"></i></div>';

function coverCard() {
  const icon = readTracked(path.join(ROOT, 'icon.svg'), 'svg+xml');
  return `<section class="card cover">
  ${BLOB}
  <div class="content">
    <div class="cover-top">
      <img class="icon" src="${icon}" alt="icon.svg" width="140" height="140">
      <h1 class="cover-title">给 DSH 换个<br>ZCode 同款界面</h1>
      <p class="cover-sub">DeepSeek Harness 界面增强包 · 开源 · 装完重启即生效</p>
    </div>
    <div class="cover-panel">${png('hero-light.png')}</div>
    <div class="cover-bottom">
      <div class="pills"><span>模型面板</span><span>状态胶囊</span><span>额度圆环</span><span>子智能体卡片</span><span>权限配色</span></div>
      <p class="cover-url">github.com/DanMo661/DSH-Zui</p>
    </div>
  </div>
</section>`;
}

function contentCard(card) {
  const footer = card.footer
    ? `<div class="footer footer-cta"><span>${card.footer}</span></div>`
    : `<div class="footer"><span>DSH-Zui · DeepSeek Harness 界面增强包</span><span>${card.page}</span></div>`;
  return `<section class="card">
  ${BLOB}
  <div class="content">
    <div class="tag">${card.tag}</div>
    <h1 class="title">${card.title.replace('\n', '<br>')}</h1>
    <p class="caption">${card.caption}</p>
    <div class="panel">${card.images.map((file) => png(file)).join('')}</div>
    ${footer}
  </div>
</section>`;
}

const pageHtml = (body) =>
  `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>${CSS}</style></head><body>${body}</body></html>`;

// ---- 页面内的函数（序列化后送进浏览器执行，不要引用 Node 侧的变量）----

// 等字体就绪、图片解码完、布局稳定两帧。
async function pageSettle() {
  await document.fonts.ready;
  await Promise.all([...document.querySelectorAll('img')].map((img) => img.decode().catch(() => null)));
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return true;
}

// 内容卡：截图等宽竖排（单张就是一整张）。宽度取「面板内宽」和「按剩余高度算出的宽」里较小的那个。
// 顺带把一行放不下的说明文字降到刚好放得下的最大整数号（从 36px 往下找）。
function pageFitContent(gap) {
  const panel = document.querySelector('.panel');
  if (!panel) return null;
  const imgs = [...panel.querySelectorAll('img')];
  const cs = getComputedStyle(panel);
  const innerW = panel.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const innerH = panel.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  const ratioSum = imgs.reduce((sum, img) => sum + img.naturalHeight / img.naturalWidth, 0);
  const w = Math.floor(Math.min(innerW, (innerH - gap * (imgs.length - 1)) / ratioSum));
  for (const img of imgs) {
    img.style.width = w + 'px';
    img.style.height = 'auto';
  }
  const caption = document.querySelector('.caption');
  let captionSize = 36;
  for (; captionSize > 24; captionSize -= 1) {
    caption.style.fontSize = captionSize + 'px';
    if (caption.scrollWidth <= caption.clientWidth + 0.5) break;
  }
  if (captionSize < 36) caption.style.lineHeight = 36 * 1.4 + 'px'; // 行盒高度不变，下面面板的起点和其他卡对齐
  return { innerW, innerH, w, captionSize };
}

// 封面：副标题 40px 一行放不下（会超出 60px 边距），就从 40 往下找刚好放得下的最大整数号。
function pageFitCover() {
  const sub = document.querySelector('.cover-sub');
  if (!sub) return null;
  let size = 40;
  for (; size > 24; size -= 1) {
    sub.style.fontSize = size + 'px';
    if (sub.scrollWidth <= sub.clientWidth + 0.5) break;
  }
  return { subSize: size, subWidth: Math.round(sub.scrollWidth) };
}

// 自检，返回问题列表（空数组 = 通过）：
//  1. 每张 img 都加载了（complete 且 naturalWidth > 0）
//  2. 没有任何元素的 scrollWidth/scrollHeight 超过 clientWidth/clientHeight（文字溢出自己的盒子或祖先的盒子）
//  3. 每个文本节点的实际占位都在所有祖先的 padding 盒里
//  4. 内容块的直接子元素都在 60px 边距盒内，且互不重叠
//  5. 竖排的截图等宽、间距 20px、都在面板的 padding 盒里
function pageAudit(margin, stackGap) {
  const problems = [];
  const root = document.querySelector('.card');
  if (!root) return ['no .card'];
  const box = root.getBoundingClientRect();
  if (box.width !== root.offsetWidth || box.height !== root.offsetHeight) {
    problems.push(`card is scaled: ${box.width}x${box.height} vs ${root.offsetWidth}x${root.offsetHeight}`);
  }

  for (const img of root.querySelectorAll('img')) {
    if (!(img.complete && img.naturalWidth > 0)) problems.push(`img not loaded: ${img.alt || '?'}`);
  }
  for (const el of root.querySelectorAll('*')) {
    if (el.closest('[data-deco]') || el.tagName === 'IMG') continue;
    const { clientWidth: cw, clientHeight: ch, scrollWidth: sw, scrollHeight: sh } = el;
    if (sw > cw + 1 || sh > ch + 1) {
      problems.push(`overflow <${el.tagName.toLowerCase()} class="${el.className}"> scroll ${sw}x${sh} > client ${cw}x${ch}`);
    }
  }
  const inside = (r, b, cs, slackY) => {
    const left = b.left + parseFloat(cs.borderLeftWidth);
    const right = b.right - parseFloat(cs.borderRightWidth);
    const top = b.top + parseFloat(cs.borderTopWidth);
    const bottom = b.bottom - parseFloat(cs.borderBottomWidth);
    return r.left >= left - 1 && r.right <= right + 1 && r.top >= top - slackY && r.bottom <= bottom + slackY;
  };
  // 横向不许超 1px；纵向留 0.2 字号，因为行高小于字体度量时行盒本来就比字体度量盒矮一点。
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const el = node.parentElement;
    if (!node.nodeValue.trim() || el.closest('[data-deco]')) continue;
    const slackY = parseFloat(getComputedStyle(el).fontSize) * 0.2;
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const r of range.getClientRects()) {
      if (r.width === 0 || r.height === 0) continue;
      for (let anc = el; anc && anc !== root.parentElement; anc = anc.parentElement) {
        if (anc.hasAttribute('data-deco')) continue;
        if (!inside(r, anc.getBoundingClientRect(), getComputedStyle(anc), slackY)) {
          problems.push(`text "${node.nodeValue.trim().slice(0, 18)}" leaves <${anc.tagName.toLowerCase()} class="${anc.className}">`);
          break;
        }
      }
    }
  }
  const content = root.querySelector('.content');
  if (content) {
    const cb = content.getBoundingClientRect();
    const kids = [...content.children].map((el) => ({ el, r: el.getBoundingClientRect() }));
    for (const { el, r } of kids) {
      if (r.left < cb.left - 0.5 || r.right > cb.right + 0.5 || r.top < cb.top - 0.5 || r.bottom > cb.bottom + 0.5) {
        problems.push(`child <${el.tagName.toLowerCase()} class="${el.className}"> leaves the ${margin}px margin box`);
      }
    }
    for (let i = 1; i < kids.length; i += 1) {
      if (kids[i].r.top < kids[i - 1].r.bottom - 0.5) problems.push(`children ${kids[i - 1].el.className} and ${kids[i].el.className} overlap`);
    }
  }
  const panel = root.querySelector('.panel');
  if (panel) {
    const pb = panel.getBoundingClientRect();
    const cs = getComputedStyle(panel);
    const rects = [...panel.querySelectorAll('img')].map((img) => img.getBoundingClientRect());
    rects.forEach((r, i) => {
      // 图片是实心矩形，纵向也不留余量。
      if (!inside(r, pb, cs, 0)) problems.push(`screenshot ${i + 1} leaves the panel`);
      if (i && Math.abs(r.width - rects[0].width) > 0.5) problems.push(`screenshots differ in width: ${rects[0].width} vs ${r.width}`);
      if (i && Math.abs(r.top - rects[i - 1].bottom - stackGap) > 0.5) problems.push(`screenshot gap is ${r.top - rects[i - 1].bottom}, expected ${stackGap}`);
    });
  }
  return problems;
}

// 关键盒子的位置 [left, top, width, height]，打印出来方便人工核对。
function pageMetrics() {
  const box = (el) => {
    const b = el.getBoundingClientRect();
    return [b.left, b.top, b.width, b.height].map(Math.round);
  };
  const r = (sel) => {
    const el = document.querySelector(sel);
    return el ? box(el) : null;
  };
  const title = document.querySelector('.title, .cover-title');
  let titleLines = 0;
  if (title) {
    const range = document.createRange();
    range.selectNodeContents(title);
    titleLines = [...range.getClientRects()].filter((b) => b.width > 1).length;
  }
  return {
    tag: r('.tag'),
    title: title ? box(title) : null,
    titleLines,
    caption: r('.caption') || r('.cover-sub'),
    panel: r('.panel') || r('.cover-panel'),
    screenshots: [...document.querySelectorAll('.panel img')].map(box),
    footer: r('.footer') || r('.pills'),
  };
}

// ---- Node 侧 ----

function pngInfo(file) {
  const buf = fs.readFileSync(file);
  if (buf.readUInt32BE(0) !== 0x89504e47 || buf.toString('ascii', 1, 4) !== 'PNG') throw new Error(`${file} is not a PNG`);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), bytes: buf.length };
}

async function main() {
  const arg = (name) => {
    const at = process.argv.indexOf(name);
    return at > -1 ? process.argv[at + 1] : undefined;
  };
  const onlyArg = arg('--only');
  const only = onlyArg === undefined ? null : String(Number(onlyArg)).padStart(2, '0');
  if (onlyArg !== undefined && !/^\d{2}$/.test(only)) throw new Error('--only expects a card number, e.g. --only 3');
  const outArg = arg('--out');
  if (outArg !== undefined && !outArg) throw new Error('--out expects a directory');
  const outDir = outArg === undefined ? __dirname : path.resolve(outArg);
  const cards = CARDS.filter((card) => !only || card.file.startsWith(only));
  if (!cards.length) throw new Error(`no card matches --only ${only}`);

  const page = await open('shots', { scale: 1 });
  const rows = [];
  try {
    await page.send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
    // about:blank 是一张干净的白纸：不带测试台的脚本，只有下面写进去的卡片。
    await page.send('Page.navigate', { url: 'about:blank' });
    for (const card of cards) {
      const html = pageHtml(card.kind === 'cover' ? coverCard() : contentCard(card));
      await page.evaluate(`(() => { document.open(); document.write(${JSON.stringify(html)}); document.close(); return true; })()`);
      await page.evaluate(`(${pageSettle})()`);
      await page.evaluate(`(${pageSettle})()`); // 字体就绪可能再改一次排版，多等一拍
      const fit = card.kind === 'cover' ? await page.evaluate(`(${pageFitCover})()`) : await page.evaluate(`(${pageFitContent})(${STACK_GAP})`);
      await page.evaluate(`(${pageSettle})()`);
      const problems = await page.evaluate(`(${pageAudit})(${MARGIN}, ${STACK_GAP})`);
      const metrics = await page.evaluate(`(${pageMetrics})()`);
      const out = path.join(outDir, card.file);
      if (problems.length) {
        // 自检不过就不截图：免得目录里留下一张坏图。
        throw new Error(`${card.file} layout problems:\n  - ${problems.join('\n  - ')}`);
      }
      const { data } = await page.send('Page.captureScreenshot', {
        format: 'png',
        clip: { x: 0, y: 0, width: W, height: H, scale: 1 },
      });
      fs.mkdirSync(outDir, { recursive: true });
      fs.writeFileSync(out, Buffer.from(data, 'base64'));
      const info = pngInfo(out);
      if (info.width !== W || info.height !== H) throw new Error(`${card.file} is ${info.width}x${info.height}, expected ${W}x${H}`);
      if (info.bytes >= MAX_BYTES) throw new Error(`${card.file} is ${(info.bytes / 1e6).toFixed(2)} MB, over the 2.5 MB limit`);
      rows.push({ file: card.file, ...info, fit, metrics });
    }
  } finally {
    await page.close();
  }

  for (const row of rows) {
    const m = row.metrics;
    console.log(`${row.file}  ${row.width}x${row.height}  ${(row.bytes / 1024).toFixed(0)} KB`);
    console.log(`  fit ${JSON.stringify(row.fit)}`);
    console.log(`  tag ${m.tag} title ${m.title} (${m.titleLines} lines) caption ${m.caption} panel ${m.panel}`);
    console.log(`  screenshots ${JSON.stringify(m.screenshots)} bottom row ${m.footer}`);
  }
  console.log('\nsource files used:');
  for (const [file, meta] of usedAssets) {
    console.log(`  ${path.relative(ROOT, file)}  ${meta.size}  ${meta.mtime}  ${meta.sha}`);
  }
  console.log(`\n${rows.length}/${CARDS.length} cards written to ${outDir}`);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
