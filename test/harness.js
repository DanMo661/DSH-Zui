/* DSH-Zui 离线测试台：用 React 渲染插件本体，宿主服务（slots / sessions / jobs / locale）全部 Mock。
 * 页面暴露 window.__h：set / reset 改状态，capsule / seek / faceLog 做断言取证。 */
(function () {
  'use strict';
  window.__hErrors = [];
  window.addEventListener('error', function (event) {
    window.__hErrors.push(String(event.message) + ' @ ' + event.filename + ':' + event.lineno + ':' + event.colno);
  });
  var React = window.React;
  var ReactDOM = window.ReactDOM;
  var h = React.createElement;
  var SID = 's1';
  var listeners = new Set();
  var localeRegistry = {};
  var slotEntries = [];
  var calls = { job: [], session: [], select: [], model: [] };

  // ---- 模型目录替身：与宿主 modelDirectories.directoryFor(sessionId) 的返回同形 { store, load, select } ----
  var effortLevels = [
    { id: 'minimal', name: 'Minimal' },
    { id: 'low', name: 'Low' },
    { id: 'medium', name: 'Medium' },
    { id: 'high', name: 'High' },
    { id: 'max', name: 'Max' },
  ];
  var modelState = {
    current: { provider: 'deepseek-official', model: 'glm-5.4', reasoningEffort: 'max' },
    groups: [
      { id: 'deepseek-account', name: 'deepseek-account', models: [{ id: 'glm-5.3-flash', name: 'GLM-5.3-Flash', reasoning: { efforts: effortLevels, defaultEffort: 'medium' } }] },
      {
        id: 'deepseek-official',
        name: 'DeepSeek Official',
        models: [
          { id: 'glm-5.4', name: 'GLM-5.4', badge: { tone: 'info', text: 'Vision' }, reasoning: { efforts: effortLevels, defaultEffort: 'medium' } },
          { id: 'glm-5.3-flashx', name: 'GLM-5.3-FlashX', badge: { tone: 'success', text: 'Fast' }, reasoning: { efforts: effortLevels, defaultEffort: 'low' } },
        ],
      },
      { id: 'local-ollama', name: 'Ollama · Local', models: [{ id: 'qwen3:8b', name: 'Qwen3 8B' }] },
    ],
    failures: [],
    status: 'ready',
    pending: null,
    error: null,
    retainedEffort: null,
  };
  var modelListeners = new Set();
  window.__modelEmit = function () {
    modelListeners.forEach(function (fn) {
      fn();
    });
  };
  window.__modelState = modelState;
  var modelDirectory = {
    store: {
      getSnapshot: function () {
        return modelState;
      },
      subscribe: function (fn) {
        modelListeners.add(fn);
        return function () {
          modelListeners.delete(fn);
        };
      },
    },
    load: function () {
      return Promise.resolve();
    },
    select: function (selection) {
      calls.model.push(selection);
      modelState = Object.assign({}, modelState, { current: { provider: selection.provider, model: selection.model, reasoningEffort: selection.reasoningEffort } });
      window.__modelState = modelState;
      window.__modelEmit();
      return Promise.resolve(true);
    },
  };
  var services = {
    jobs: null,
    remote: { subagents: { interruptByUser: function (id) { calls.session.push(['stop', id]); return Promise.resolve({ accepted: true }); } } },
    sidebarRight: { openResource: function (resource, options) { calls.session.push(['aside', resource, options]); } },
    modelDirectories: { directoryFor: function () { return modelDirectory; } },
  };

  function defaults() {
    return {
      todos: [],
      sessions: { projectionsBySession: {}, byId: {} },
      statuses: new Map(),
      conversation: null,
      rows: {},
      permissions: undefined,
      // agentTeam 投影在场 → 面板底部出现团队协作开关（缺席时开关不画）。
      agentTeam: { enabled: false },
    };
  }
  var state = defaults();
  var revision = 0;
  function emit() {
    revision += 1;
    listeners.forEach(function (fn) {
      fn();
    });
  }
  function subscribe(fn) {
    listeners.add(fn);
    return function () {
      listeners.delete(fn);
    };
  }
  function useStore(selector) {
    return React.useSyncExternalStore(subscribe, function () {
      return selector(state);
    });
  }
  // 宿主的槽出口本身订阅会话 / 状态存储：任何一次状态变化都会带着新的 ownerProps 重渲染条目。
  function useRevision() {
    return React.useSyncExternalStore(subscribe, function () {
      return revision;
    });
  }

  var lang = function () {
    return window.__h && window.__h.lang === 'en' ? 'en' : 'zh';
  };
  // 与槽运行时同一语义：t 绑到「条目自己声明的 locale 命名空间」；t.ns 暴露出来供断言。
  function bind(ns) {
    var fn = function (key, params) {
      var dict = (localeRegistry[ns] || {})[lang()] || {};
      var text = dict[key];
      if (typeof text !== 'string') return key;
      if (params) {
        Object.keys(params).forEach(function (name) {
          text = text.split('{' + name + '}').join(String(params[name]));
        });
      }
      return text;
    };
    fn.ns = ns;
    return fn;
  }

  var jobsService = {
    state: { getSnapshot: function () { return { rows: state.rows }; }, subscribe: subscribe },
    watchRows: function () { return function () {}; },
    kill: function (sessionId, id) {
      calls.job.push([sessionId, id]);
      return Promise.resolve({ ok: true });
    },
  };
  services.jobs = jobsService;
  // #nojobs：插件加载时 jobs 服务缺席，之后由 window.__h.provide('jobs') 模拟「服务晚到」。
  var pendingInject = {};
  if (location.hash === '#nojobs') services.jobs = null;

  var ctx = {
    effect: function (fn) {
      var dispose = fn();
      return typeof dispose === 'function' ? dispose : function () {};
    },
    locale: {
      getLocale: function () {
        return { active: lang() === 'en' ? 'en-US' : 'zh-CN' };
      },
      register: function (ns, d) {
        localeRegistry[ns] = d;
        return function () {};
      },
      bind: bind,
      resolveText: function (x) { return x; },
    },
    slots: {
      inject: function (name, cb) {
        var dispose = cb();
        return typeof dispose === 'function' ? dispose : function () {};
      },
      // 与宿主 StoredEntry 同形：component 在顶层，inject 也在顶层（运行时 runInject 读 entry.inject）。
      register: function (options, component) {
        var entry = { options: options, component: component, inject: options.inject, alive: true };
        slotEntries.push(entry);
        return function () {
          entry.alive = false;
        };
      },
      // 不经过故障注入的原始列表：给测试台自己的视图找「本插件的那条」用。
      raw: function (name) {
        return slotEntries.filter(function (e) {
          return e.alive && e.options.name === name;
        });
      },
      entries: function (name) {
        // 故障注入：window.__hBreakEntries 为 true 时模拟宿主查询抛错，为 'nonarray' 时返回非数组
        // （权限座位此时必须让位，而不是画空）。
        if (window.__hBreakEntries === true) throw new Error('entries broken (fault injection)');
        if (window.__hBreakEntries === 'nonarray') return {};
        return slotEntries.filter(function (e) {
          return e.alive && e.options.name === name;
        });
      },
      entriesOfSlot: function (name) {
        // 与宿主同义：同一格（同 id；没写 id 的条目各自成格）里优先级最高（数值最小）的在跑条目。
        var cells = new Map();
        this.entries(name).forEach(function (entry, index) {
          var cellId = entry.options.id === undefined ? 'auto-' + name + '-' + index + '-' + (entry.component.name || '') : entry.options.id;
          var best = cells.get(cellId);
          if (!best || (entry.options.priority ?? 0) < (best.options.priority ?? 0)) cells.set(cellId, entry);
        });
        return Array.from(cells.values());
      },
      onEntryError: function () {
        return function () {};
      },
    },
    sessions: {
      refreshProjections: function (id) {
        calls.session.push(['refresh', id]);
      },
      // 返回 undefined = 当前 composer 不是子智能体会话（座位可用）。
      subagentAddress: function () {
        return undefined;
      },
    },
    remote: services.remote,
    uiWorkspace: {
      openSession: function (address) {
        calls.session.push(['open', address]);
      },
    },
    sidebarRight: services.sidebarRight,
    // 与 cordis 的可选服务注入同形：名字到位就带真实替身调用回调，缺席给空对象。
    // 记下每个名字的回调，供 __h.provide / __h.withdraw 模拟服务晚到与撤离（会先跑上一次的 disposer）。
    inject: function (names, cb) {
      var scope = {};
      names.forEach(function (name) {
        scope[name] = services[name] || {};
      });
      var dispose = cb(scope);
      var finish = typeof dispose === 'function' ? dispose : function () {};
      pendingInject[names.join('+')] = { cb: cb, dispose: finish };
      return finish;
    },
  };

  // ---- 宿主内置待办面板替身：同 id（todo）、默认优先级。本插件必须靠更低的 priority 遮蔽它。 ----
  function HostTodo() {
    return h('div', { id: 'host-todo', style: { padding: 4 } }, 'HOST TODO PANEL');
  }
  ctx.slots.register({ name: 'conversation.input.dock', id: 'todo' }, HostTodo);

  // ---- 宿主权限条目替身：结构照抄 dsh-client-ui-permission-presets 的 PermissionSelect 触发器 ----
  var permissionCatalogState = { value: { options: [] } };
  var permissionCatalog = {
    // 快照必须是稳定引用（useSyncExternalStore 契约），和宿主 SnapshotStore 一致。
    getSnapshot: function () {
      return permissionCatalogState;
    },
    subscribe: subscribe,
  };
  // 参照按钮：与宿主触发器同样的类但不经过本插件的包装，用来取「未着色」的计算色。
  function HostPermission(props) {
    var selection = props.useProjection('permissions');
    var catalog = props.usePermissionCatalog(function (s) {
      return s.value;
    });
    var value = selection && selection.currentValue;
    // 与宿主 PermissionSelect 同形：锚点按钮直接是 Fragment 的子节点（没有外层盒子）。
    return h(
      'button',
      {
        type: 'button',
        id: 'host-trigger',
        className: 'host-trigger',
        disabled: Boolean(props.locked),
        'data-catalog': catalog ? 'ok' : 'missing',
        'data-has-select': typeof props.select === 'function' ? 'yes' : 'no',
        'data-t-ns': props.t && props.t.ns ? props.t.ns : 'none',
        'aria-label': props.t('mode', { name: value }),
        onClick: function () {
          if (typeof props.select === 'function') props.select(value);
        },
      },
      h('span', { className: 'host-icon' }, h('svg', { viewBox: '0 0 16 16', width: 14, height: 14 }, h('circle', { key: 'c', cx: 8, cy: 8, r: 6, fill: 'currentColor' }))),
      h('span', { className: 'host-label' }, value || '?'),
      h('span', { className: 'host-chevron' }, '⌄'),
    );
  }
  var dropHost = ctx.slots.register(
    {
      name: 'conversation.input.permission',
      locale: 'permission.access',
      inject: function (sessionId) {
        return {
          hooks: { permissionCatalog: permissionCatalog },
          select: function (preset) {
            calls.select.push([sessionId, preset]);
            return Promise.resolve(true);
          },
        };
      },
    },
    HostPermission,
  );

  // ---- 插件加载 ----
  window.__ModuleLoader__ = {
    load: function (def) {
      try {
        var mod = def.factory(function (name) {
          if (name === 'react') return React;
          if (name === 'react-dom') return ReactDOM;
          throw new Error('harness: no module ' + name);
        });
        mod.apply(ctx);
        window.__h.ready = true;
      } catch (error) {
        window.__h.loadError = String((error && error.stack) || error);
      }
    },
  };

  function entryOf(name, pick) {
    var list = ctx.slots.entries(name).filter(pick || function () {
      return true;
    });
    return list[0];
  }

  function useStandardProps() {
    useRevision();
    return {
      sessionId: SID,
      useProjection: function (key) {
        return useStore(function (s) {
          return s[key];
        });
      },
      useSessions: function (selector) {
        return useStore(function (s) {
          return selector(s.sessions);
        });
      },
      useSession: function () {
        return undefined;
      },
      useSessionStatus: function (selector) {
        return useStore(function (s) {
          return selector(s.statuses);
        });
      },
      useConversation: function (selector) {
        return useStore(function (s) {
          return selector(s.conversation);
        });
      },
      lang: lang(),
    };
  }

  function Dock() {
    // 走选举：同格（id = todo）里赢的那个才渲染——被遮蔽的宿主面板不该出现在这里。
    var entry = ctx.slots.entriesOfSlot('conversation.input.dock').find(function (e) {
      return e.options.id === 'todo';
    });
    var props = useStandardProps();
    props.t = ctx.locale.bind(entry.options.locale);
    return h(
      'div',
      { className: 'composer-root' },
      h('div', { className: 'composer-dock', id: 'dock' }, h(entry.component, props)),
      h('div', { className: 'composer-card', id: 'card' }),
    );
  }

  function Perm() {
    var mine = ctx.slots.raw('conversation.input.permission').filter(function (e) {
      return e.component !== HostPermission;
    });
    var self = mine.sort(function (a, b) {
      return (a.options.priority ?? 0) - (b.options.priority ?? 0);
    })[0];
    var props = useStandardProps();
    props.locked = Boolean(window.__h && window.__h.locked);
    var body;
    if (!self) body = 'no permission seat registered';
    else {
      props.t = ctx.locale.bind(self.options.locale);
      // Spy：把真正传进插件座位组件的 props 留在 window.__spy 供断言。
      body = h(function Spy(spyProps) {
        window.__spy = spyProps;
        return h(self.component, spyProps);
      }, props);
    }
    return h(
      'div',
      { className: 'host-row' },
      h('div', { className: 'host-modes', id: 'modes' }, body),
      h('button', { type: 'button', className: 'host-trigger', id: 'ref-trigger' }, 'ref'),
    );
  }

  function Tool() {
    var toolName = (window.__h && window.__h.toolName) || 'subagent';
    var entry = entryOf('tool.call.toolview', function (e) {
      return e.options.key === toolName;
    });
    if (!entry) return h('div', { id: 'tool' }, 'no tool entry ' + toolName);
    var props = {
      toolName: toolName,
      block: window.__h.block,
      phase: window.__h.phase,
      sessionId: SID,
      useSessions: useStandardProps().useSessions,
      useSessionStatus: useStandardProps().useSessionStatus,
      t: ctx.locale.bind(entry.options.locale),
      lang: lang(),
    };
    return h('div', { id: 'tool' }, h(entry.component, props));
  }

  var root = null;
  var mountKey = 0;
  // 模型座位：按真实运行时的约定组装 props——标准 kit + 条目自己 inject 的结果，t 绑条目的 locale。
  function Model() {
    // 渲染计数：给「重渲染不能重置 Toast 计时」之类的用例证明重渲染真的发生了。
    window.__hModelRenders = (window.__hModelRenders || 0) + 1;
    var entry = entryOf('conversation.input.model');
    if (!entry) return h('div', { id: 'model' }, 'no model seat registered');
    var props = useStandardProps();
    props.locked = Boolean(window.__h && window.__h.locked);
    props.t = ctx.locale.bind(entry.options.locale);
    props.onTeamToggle = function () {};
    return h('div', { id: 'model', style: { width: 520, marginTop: 320 } }, h(entry.component, Object.assign(props, entry.inject('s1'))));
  }

  function render(scenario) {
    // blank：把 dock 卸掉——模拟「切走会话」（账本保留在模块里，重挂时走 rejoin）。
    var view = scenario === 'perm' ? Perm : scenario === 'tool' ? Tool : scenario === 'model' ? Model : scenario === 'blank' ? function Blank() { return h('div', { id: 'blank' }, 'blank'); } : Dock;
    if (!root) root = ReactDOM.createRoot(document.getElementById('root'));
    // 每次 mount 换 key：等价于一次全新的挂载（模拟页面加载 / 流式新插入的节点）。
    root.render(h(view, { key: mountKey }));
  }

  // ---- 取证辅助 ----
  function capsule() {
    var presence = document.querySelector('#dock .dsc-presence');
    var button = document.querySelector('#dock .dsc-capsule[data-mode]');
    var popover = document.querySelector('.dsc-popover');
    return {
      present: Boolean(presence),
      phase: presence ? presence.dataset.phase : null,
      presence: presence ? presence.dataset.presence : null,
      inert: presence ? presence.hasAttribute('inert') : null,
      mode: button ? button.dataset.mode : null,
      label: button ? button.querySelector('.dsc-capsule-label').textContent : null,
      count: button ? button.querySelector('.dsc-capsule-count').textContent : null,
      aria: button ? button.getAttribute('aria-label') : null,
      faces: button ? Array.from(button.querySelectorAll('.dsc-face')).map(function (face) { return face.dataset.state; }) : [],
      popover: popover ? popover.textContent : null,
      title: button ? button.getAttribute('title') : null,
      rows: popover ? popover.querySelectorAll('.dsc-item').length : 0,
    };
  }

  // 把某个动画定格到指定毫秒，返回此刻的计算样式（确定性取证，不靠抓帧）。
  function seek(selector, animationName, ms) {
    var root = document.querySelector(selector);
    if (!root) return null;
    var target = root.getAnimations({ subtree: true }).find(function (animation) {
      return animation.animationName === animationName;
    });
    if (!target) return null;
    target.pause();
    target.currentTime = ms;
    var style = getComputedStyle(target.effect.target);
    return { opacity: style.opacity, transform: style.transform };
  }

  function animations(selector) {
    var root = document.querySelector(selector);
    if (!root) return [];
    return root.getAnimations({ subtree: true }).map(function (animation) {
      var timing = animation.effect.getTiming();
      // CSS 动画的 animation-timing-function 落在关键帧区间上（getKeyframes().easing），effect 级恒为 linear。
      var frames = animation.effect.getKeyframes();
      return { name: animation.animationName, target: animation.effect.target.className && animation.effect.target.className.baseVal !== undefined ? animation.effect.target.className.baseVal : animation.effect.target.className, duration: timing.duration, ease: frames.length ? frames[0].easing : timing.easing, iterations: timing.iterations };
    });
  }

  function faceLog(selector, ms) {
    return new Promise(function (resolve) {
      var face = document.querySelector(selector);
      if (!face) return resolve({ error: 'no face' });
      var events = [];
      var last = face.dataset.motion + '/' + face.dataset.expression + '/' + face.style.getPropertyValue('--dsc-face-x');
      events.push(last);
      var observer = new MutationObserver(function () {
        var next = face.dataset.motion + '/' + face.dataset.expression + '/' + face.style.getPropertyValue('--dsc-face-x');
        if (next !== last) {
          last = next;
          events.push(Math.round(performance.now()) + 'ms ' + next);
        }
      });
      observer.observe(face, { attributes: true, attributeFilter: ['data-motion', 'data-expression', 'style'] });
      setTimeout(function () {
        observer.disconnect();
        resolve({ events: events });
      }, ms);
    });
  }

  function loadPlugin() {
    var script = document.createElement('script');
    script.src = window.__CLIENT_URL;
    script.onload = function () {
      window.__h.pluginLoaded = true;
    };
    script.onerror = function () {
      window.__h.loadError = 'script load failed: ' + window.__CLIENT_URL;
    };
    document.body.appendChild(script);
  }

  window.__h = {
    ready: false,
    lang: 'zh',
    calls: calls,
    dropHost: function () {
      dropHost();
    },
    entries: function (name) {
      return ctx.slots.entries(name).map(function (e) {
        return { name: e.options.name, key: e.options.key, id: e.options.id, priority: e.options.priority, locale: e.options.locale, component: e.component.name || (e.component === HostPermission ? 'HostPermission' : '?') };
      });
    },
    reset: function (next) {
      Object.keys(state).forEach(function (key) {
        delete state[key];
      });
      state = Object.assign(defaults(), next || {});
      calls.job.length = 0;
      calls.session.length = 0;
      calls.select.length = 0;
      emit();
    },
    set: function (patch) {
      Object.assign(state, patch);
      emit();
    },
    mount: function (scenario) {
      mountKey += 1;
      render(scenario);
    },
    // 丢掉当前 React root（未捕获的渲染错误会让 createRoot 注销自己），下次 mount 用新 root。
    resetRoot: function () {
      root = null;
    },
    // jobs 服务晚到 / 撤离：先跑上一次注入的 disposer，再按现在的服务状态重新注入（与 cordis 作用域重入同义）。
    provide: function (name) {
      var rec = pendingInject[name];
      if (!rec) return false;
      rec.dispose();
      services[name] = jobsService;
      rec.dispose = rec.cb((function () { var s = {}; s[name] = jobsService; return s; })());
      return true;
    },
    withdraw: function (name) {
      var rec = pendingInject[name];
      if (!rec) return false;
      rec.dispose();
      services[name] = null;
      rec.dispose = rec.cb((function () { var s = {}; s[name] = {}; return s; })());
      return true;
    },
    // 把 dropHost 撤掉的宿主权限条目恢复在场。
    restoreHost: function () {
      slotEntries.forEach(function (e) {
        if (e.component === HostPermission) e.alive = true;
      });
    },
    // 选举结果：某个槽位每个格子的赢家（组件名 / id / priority）。
    winners: function (name) {
      return ctx.slots.entriesOfSlot(name).map(function (e) {
        return { component: e.component.name || '?', id: e.options.id === undefined ? null : e.options.id, priority: e.options.priority ?? 0 };
      });
    },
    capsule: capsule,
    seek: seek,
    animations: animations,
    faceLog: faceLog,
    load: loadPlugin,
    color: function (selector, property) {
      var el = document.querySelector(selector);
      if (!el) return null;
      return getComputedStyle(el)[property || 'color'];
    },
    rect: function (selector) {
      var el = document.querySelector(selector);
      if (!el) return null;
      var r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height };
    },
    text: function (selector) {
      var el = document.querySelector(selector);
      return el ? el.textContent : null;
    },
    click: function (selector) {
      var el = document.querySelector(selector);
      if (!el) return false;
      el.click();
      return true;
    },
    // 点掉 selector 范围内第一个文字包含 text 的元素（目录行 / 列表行这类没有稳定 class 的目标）。
    clickText: function (selector, text) {
      var els = Array.from(document.querySelectorAll(selector));
      var hit = els.find(function (el) { return (el.textContent || '').indexOf(text) >= 0; });
      if (!hit) return false;
      hit.click();
      return true;
    },
  };
  if (window.__CLIENT_URL) loadPlugin();
  else window.__h.loadError = 'window.__CLIENT_URL is not set';
})();
