// 静态自查（可当门禁：有真实发现时非零退出）。
// 检查：zh/en 字典 key 对齐；代码里用到的字典 key 都存在；没有没人用的字典 key；
// JS 里引用的 dsc-* 类名都在 CSS 里有定义（或属于已知的运行期拼接 / data 属性）。
'use strict';
const fs = require('fs');
const path = require('path');
const source = fs.readFileSync(process.env.ZUI_CLIENT || path.join(__dirname, '..', 'client.js'), 'utf8');

const problems = [];
const notes = [];

// ---- 字典 ----
function dict(lang) {
  const start = source.indexOf(lang + ': {', source.indexOf('const DICTS = {'));
  const end = source.indexOf('\n    },', start);
  return new Set([...source.slice(start, end).matchAll(/'([^']+)':\s*'/g)].map((match) => match[1]));
}
const zh = dict('zh');
const en = dict('en');
for (const key of zh) if (!en.has(key)) problems.push(`dictionary key only in zh: ${key}`);
for (const key of en) if (!zh.has(key)) problems.push(`dictionary key only in en: ${key}`);

const cssStart = source.indexOf('const CSS = [');
const cssEnd = source.indexOf("].join('');", cssStart);
const dictStart = source.indexOf('const DICTS = {');
const dictEnd = source.indexOf('const CSS = [');
const js = source.slice(0, dictStart) + source.slice(dictEnd, cssStart) + source.slice(cssEnd);
// 代码里出现的一切 'x.y' 形态字面量（t('x.y')、label: 'x.y'、'prefix.' + … 都算）。
const literals = new Set([...js.matchAll(/'([a-z][A-Za-z]*(?:\.[A-Za-z-]*)*)+'/g)].map((match) => match[1]));
for (const key of zh) {
  if (literals.has(key)) continue;
  const prefix = key.slice(0, key.lastIndexOf('.') + 1);
  if (literals.has(prefix)) continue; // 动态 key：t('todo.' + status)
  problems.push(`dictionary key never referenced: ${key}`);
}
// 用到但不存在：只看 t('…') 的完整字面量参数；以点结尾的是动态前缀（t('todo.' + status)），已由上面的存在性检查覆盖。
for (const match of js.matchAll(/\bt\('([^']+)'/g)) {
  if (match[1].endsWith('.')) continue;
  if (!zh.has(match[1])) problems.push(`t() references a missing key: ${match[1]}`);
}

// ---- CSS 类 ----
const css = source.slice(cssStart, cssEnd);
// 以 . 开头或独立出现的 dsc-* 名；--dsc-* 自定义属性不算类。
const defined = new Set([...css.matchAll(/(?<![-\w])(dsc-[a-z0-9-]+)/g)].map((match) => match[1]));
const keyframes = new Set([...css.matchAll(/@keyframes\s+(dsc-[a-z0-9-]+)/g)].map((match) => match[1]));
// JS 里引用的类名；--dsc-* 自定义属性（setProperty('--dsc-face-x')）不算。
const referenced = new Set([...js.matchAll(/(?<![-\w])(dsc-[a-z0-9-]+)/g)].map((match) => match[1]));
// 运行期拼接的前缀：'dsc-lamp dsc-lamp--' + x
const prefixes = [...js.matchAll(/(dsc-[a-z0-9-]*-)' \+/g)].map((match) => match[1]);
const dataAttrs = new Set([...js.matchAll(/data-(dsc-[a-z0-9-]+)/g)].map((match) => 'dsc-' + match[1].slice(4)));
const knownNonClasses = new Set(['dsc-x', 'dsc-status']);
for (const name of referenced) {
  if (defined.has(name) || prefixes.some((prefix) => name.startsWith(prefix))) continue;
  if (dataAttrs.has(name) || name.startsWith('dsc-anchor') || knownNonClasses.has(name)) continue;
  notes.push(`class referenced in JS without a CSS rule (hook-only marker?): ${name}`);
}
for (const name of defined) {
  if (keyframes.has(name) || referenced.has(name) || prefixes.some((prefix) => name.startsWith(prefix))) continue;
  problems.push(`CSS class never referenced in JS: ${name}`);
}

for (const note of notes) console.log('note  ' + note);
for (const problem of problems) console.log('FAIL  ' + problem);
console.log(`\nzh=${zh.size} en=${en.size} cssClasses=${defined.size} problems=${problems.length} notes=${notes.length}`);
process.exit(problems.length === 0 ? 0 : 1);
