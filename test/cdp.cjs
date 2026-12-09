// 离线测试台的 CDP 驱动：起无头 Chrome、开测试页、暴露 evaluate / sleep / shot / close。
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

// 浏览器：环境变量 ZUI_CHROME 指定的可执行文件，否则依次找常见安装位置。
function findChrome() {
  if (process.env.ZUI_CHROME) return process.env.ZUI_CHROME;
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ];
  return candidates.find((candidate) => fs.existsSync(candidate));
}
const CHROME = findChrome();
if (!CHROME) {
  console.error('no Chrome/Edge found: set ZUI_CHROME to the browser executable');
  process.exit(2);
}
const HARNESS_DIR = __dirname;
const SHOTS = path.join(HARNESS_DIR, 'shots');

async function launch() {
  // 每次启动用独立的 profile 目录，调试端口由 Chrome 自选（0）——两份测试台并发跑时不会抢端口、
  // 也不会连到别人的浏览器上。实际端口从 profile 目录的 DevToolsActivePort 读出。
  const profile = path.join(HARNESS_DIR, 'profile-' + process.pid + '-' + Date.now());
  const child = spawn(
    CHROME,
      [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      '--hide-scrollbars',
      '--force-device-scale-factor=1',
      '--window-size=900,700',
      '--allow-file-access-from-files',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  // 浏览器退出后删掉这次用的临时 profile（Chrome 释放文件句柄要一小会儿，所以重试几拍）。
  const removeProfile = async () => {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      try {
        fs.rmSync(profile, { recursive: true, force: true });
        return;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    }
  };
  const portFile = path.join(profile, 'DevToolsActivePort');
  let port;
  for (let attempt = 0; attempt < 150 && !port; attempt += 1) {
    try {
      const text = fs.readFileSync(portFile, 'utf8').split('\n');
      if (text[0] && Number(text[0]) > 0) port = Number(text[0]);
    } catch {
      /* 文件还没写出来 */
    }
    if (!port) await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (!port) throw new Error('chrome did not publish its debugging port');
  let version;
  for (let attempt = 0; attempt < 150 && !version; attempt += 1) {
    try {
      version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  if (!version) throw new Error('chrome did not expose the debugging port');
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error('CDP websocket failed'));
  });
  const pending = new Map();
  let nextId = 1;
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    const waiter = pending.get(message.id);
    if (!waiter) return;
    pending.delete(message.id);
    if (message.error) waiter.reject(new Error(message.error.message));
    else waiter.resolve(message.result);
  };
  const send = (method, params = {}, sessionId) =>
    new Promise((resolve, reject) => {
      const id = nextId;
      nextId += 1;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
  return {
    send,
    child,
    async close() {
      try {
        await Promise.race([send('Browser.close'), new Promise((resolve) => setTimeout(resolve, 1500))]);
      } catch {
        /* browser already gone */
      }
      try {
        child.kill();
      } catch {
        /* already exited */
      }
      await removeProfile();
    },
  };
}

async function open(scenario, { cacheBust = true, scale = 1 } = {}) {
  const browser = await launch();
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
  const s = (method, params) => browser.send(method, params, sessionId);
  await s('Page.enable');
  await s('Runtime.enable');
  // scale=2 用于出 README 配图（位图翻倍，CSS 像素坐标不变）。
  await s('Emulation.setDeviceMetricsOverride', { width: 900, height: 700, deviceScaleFactor: scale, mobile: false });
  // 被测插件路径可用 ZUI_CLIENT 指向任意副本（审计时测的是新 clone 出来的那一份）。
  const source = process.env.ZUI_CLIENT || path.join(HARNESS_DIR, '..', 'client.js');
  const client = 'file:///' + source.replace(/\\/g, '/') + (cacheBust ? '?v=' + Date.now() : '');
  await s('Page.addScriptToEvaluateOnNewDocument', { source: `window.__CLIENT_URL=${JSON.stringify(client)};` });
  // hash = nojobs：harness 在插件加载时不提供 jobs 服务（测试服务晚到）；noteams：不提供 remote.agentTeams。
  const hash = { nojobs: '#nojobs', noteams: '#noteams' }[scenario] || '';
  await s('Page.navigate', { url: 'file:///' + HARNESS_DIR.replace(/\\/g, '/') + '/harness.html?t=' + Date.now() + hash });
  const evaluate = async (expression) => {
    const result = await s('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error('page error: ' + (result.exceptionDetails.exception?.description || result.exceptionDetails.text));
    return result.result.value;
  };
  const waitFor = async (expression, timeout = 10000) => {
    const started = Date.now();
    for (;;) {
      const value = await evaluate(expression).catch(() => undefined);
      if (value) return value;
      if (Date.now() - started > timeout) throw new Error('timeout waiting for: ' + expression);
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  };
  await waitFor('window.__h && window.__h.ready === true');
  const loadError = await evaluate('window.__h.loadError || null');
  if (loadError) throw new Error('plugin load error: ' + loadError);
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const shot = async (name, clip) => {
    fs.mkdirSync(SHOTS, { recursive: true });
    const params = { format: 'png' };
    if (clip) params.clip = { ...clip, scale: 1 };
    const { data } = await s('Page.captureScreenshot', params);
    const file = path.join(SHOTS, name + '.png');
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
    return file;
  };
  return {
    evaluate,
    waitFor,
    sleep,
    shot,
    close: () => browser.close(),
    send: s,
    client,
  };
}

const results = [];
// 收尾：任何未捕获的页面错误都算失败（React 渲染抛错时 root 会变空，但 PASS/FAIL 行照常打印——防假绿）。
async function finish(page, label = '') {
  let errors = [];
  try {
    errors = (await page.evaluate('window.__hErrors || []')) || [];
  } catch {
    errors = ['(could not read window.__hErrors)'];
  }
  check(`no uncaught page errors${label ? ' [' + label + ']' : ''}`, errors.length === 0, errors);
  await page.close();
}
function check(name, ok, detail) {
  results.push({ name, ok, detail });
  process.stdout.write((ok ? 'PASS ' : 'FAIL ') + name + (detail !== undefined ? '  ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : '') + '\n');
  return ok;
}
function summary() {
  const failed = results.filter((item) => !item.ok);
  process.stdout.write(`\n${results.length - failed.length}/${results.length} passed\n`);
  return failed.length;
}

module.exports = { open, check, summary, finish, sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)), SHOTS };
