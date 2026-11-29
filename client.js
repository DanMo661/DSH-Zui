/**
 * dsh-pulse —— 浏览器半边。
 *
 * 把输入框上方那块 Todo dock 换成一行 ZCode 风格的「状态胶囊」：
 *
 *   [☑ 处理中 2/5]   [😀😀 ··· 活跃中 2]      ← 有子智能体在跑
 *                    [✓✓ ··· 已完成 2]        ← 本轮会话结束后弹上来的总结
 *
 * - 待办胶囊：标签（处理中 / 待处理 / 已完成）+ 完成数，点开是完整待办列表。
 * - 活动胶囊（三态，见 deriveActivity）：
 *     live    有子智能体 / 后台任务 / 工作流在跑：运行中的头像 + 活跃中 N，点开是运行名册；
 *     summary 本轮会话结束后：本轮用量小结 + 已结束的子智能体 / 任务 + 目录入口；
 *     none    本轮没活动：不画。下一次发送时总结清掉。
 *   出场从输入框下方弹上来、退场沉回输入框之下（ZCode ConversationBottomDockTransition）。
 * - 对话流：以 priority −1 接管 `tool.call.toolview` 的 subagent / subagent_fork，
 *   在派发子代理的那一步渲染带实时头像与计时的卡片；派发瞬间卡片到场（ZCode .wf-arrive）。
 * - 权限模式配色：在 `conversation.input.permission` 的同一选举格里包一层宿主自己的触发器，
 *   按 ZCode display.tsx 的规则给「完全权限」等着色（见 renderPermissionSeat）。
 * - 模型座位：接管 `conversation.input.model`，ZCode 双栏面板 + 思考强度滑杆（见 ModelSeat）。
 *
 * 接入方式：ui-conversation 把内置 Todo dock 注册在 list slot
 * `conversation.input.dock`、id 为 `todo`。list slot 按 priority 升序排列、
 * 再按 id 去重（先出现者渲染），所以这里用同一个 id 加更低的 priority 注册，
 * 即可干净地遮蔽内置面板；本插件被禁用时内置 Todo dock 自动回到原位。
 * 渲染出错由条目级错误边界接住并显示最简兜底胶囊（8 秒自动重试），
 * 兜底本身再崩才会 abdicate、由内置 Todo dock 回位。
 *
 * 数据全部来自现成的标准来源，不新增任何 RPC：
 * - `useProjection("todos")`                      待办列表（tool-todo 投影）
 * - `useSessions(s => s.projectionsBySession)`    各会话的 `subagentCatalog` 投影
 * - `useSessions(s => s.byId)`                    子会话摘要（标题、耗时、完成状态）
 * - `useSessionStatus()`                          统一运行状态（回合边界）
 * - `useProjection("permissions")`                当前权限模式
 * - `useConversation(s => s.views.get("chat"))`   对话节点里的 workflow-run / 工具调用记录
 * - `ctx.jobs`（可选）                             后台任务名册
 *
 * 视觉与动效参考 ZCode（Apache-2.0，见 NOTICE.md）。
 */
(function () {
  'use strict';

  const PLUGIN_ID = 'dsh-pulse';
  const NS = 'dsh-pulse';
  const SLOT = 'conversation.input.dock';
  /** 与 ui-conversation 内置 Todo dock 相同的 id：更低 priority 的同 id 条目会遮蔽它。 */
  const TODO_ID = 'todo';
  const TODO_PRIORITY = -1;
  /** 胶囊里最多堆叠几枚头像。 */
  const MAX_AVATARS = 3;
  /** 操作反馈（停止失败提示、两击确认窗口）保留的毫秒数；两击确认与 DSH 自带任务列表一致。 */
  const FEEDBACK_MS = 3000;
  /** 停止请求成功后，按钮最多保持「停止中」这么久。 */
  const STOP_WAIT_MS = 10000;
  /** 错误边界捕获后，隔这么久自动重试真实 UI（仍崩再闩）。 */
  const RECOVERY_MS = 8000;
  const EMPTY = [];

  const DICTS = {
    zh: {
      'todo.running': '处理中',
      'todo.pending': '待处理',
      'todo.completed': '已完成',
      'todo.title': '待办事项',
      'todo.empty': '暂无待办',
      'activity.running': '活跃中',
      'model.switched': '已从 {from} 切换至 {to}',
      'activity.completed': '已完成',
      'activity.stopped': '已停止',
      'activity.failed': '失败',
      'activity.title': '智能体活动',
      'activity.summaryTitle': '本轮活动总结',
      'agent.running': '运行中',
      'agent.done': '已完成',
      'agent.ended': '已结束',
      'agent.idle': '空闲',
      'summary.counts': '本轮共用了：子智能体 {agents} · 后台任务 {jobs} · 工作流 {flows}',
      'tool.title': '子智能体',
      'tool.running': '运行中',
      'agent.open': '打开子智能体会话',
      'agent.stop': '停止',
      'agent.stopFailed': '停止失败',
      'mode.one-shot': '一次性',
      'mode.continuable': '可续接',
      'mode.external': '外部执行',
      'mode.unknown': '模式未知',
      'directory.subagent': '子智能体目录',
      'directory.workflow': '工作流目录',
      'directory.commands': '命令目录',
      'directory.more': '更早的 {count} 条未列出',
      'directory.back': '返回',
      'directory.loading': '正在加载…',
      'directory.empty': '这里还没有子智能体',
      'job.stop': '停止',
      'job.confirmStop': '确认停止',
      'job.stopFailed': '停止失败',
      'workflow.running': '运行中',
      'workflow.completed': '已完成',
      'workflow.cancelled': '已取消',
      'workflow.failed': '失败',
      'workflow.interrupted': '已中断',
      'workflow.members': '{settled}/{total} 个成员',
      'duration.hours': '小时',
      'duration.minutes': '分',
      'duration.seconds': '秒',
      'duration.join': '',
      'model.triggerEmpty': '请选择模型',
      'model.loading': '正在加载模型…',
      'model.aria': '选择模型，当前 {model}',
      'model.ariaEffort': '选择模型，当前 {model}，推理等级 {effort}',
      'model.effort': '推理等级',
      'model.providerDefault': 'Default',
      'model.listLoading': '正在刷新模型列表…',
      'model.retry': '重试',
      'model.empty': '暂无可用模型',
      'model.searchPlaceholder': '搜索模型…',
      'model.searchEmpty': '没有匹配的模型。',
      'model.noEfforts': '当前模型未提供推理等级。',
      'model.error': '模型操作失败：{message}',
      'model.sessionInUse': '当前会话已被占用，可能是其他正在运行的 DSH 导致的，请退出其他正在运行的 DSH 后重试。',
      'model.accountProvider': 'DeepSeek 账号',
      'model.count': '{count} 个模型',
      'model.providers': '模型服务',
      'team.toggle': '启用智能体团队协作',
      'trigger.request': '收到执行请求',
      'trigger.continue': '收到继续请求',
      'trigger.goal': '继续执行目标',
      'trigger.agent': '收到任务消息',
      'trigger.team': '收到团队消息',
      'trigger.subagent': '子任务状态更新',
      'trigger.subagent.completed': '子智能体已完成任务',
      'trigger.subagent.aborted': '子智能体任务已停止',
      'trigger.subagent.error': '子智能体任务失败',
      'trigger.subagent.maxTokens': '子智能体任务超出长度上限',
      'trigger.subagent.refusal': '子智能体拒绝了任务',
      'trigger.subagent.unknown': '子任务状态更新',
      'trigger.schedule': '定时任务触发',
      'trigger.job': '后台任务唤醒',
      'trigger.plugin': '插件唤醒',
      'trigger.github': 'GitHub 触发',
      'trigger.webhook': 'Webhook 触发',
      'refresh.title': '刷新页面（插件或样式没同步时点这里）',
    },
    en: {
      'todo.running': 'In progress',
      'todo.pending': 'To do',
      'todo.completed': 'Done',
      'todo.title': 'Tasks',
      'todo.empty': 'No to-dos yet',
      'activity.running': 'Active',
      'model.switched': 'Switched from {from} to {to}',
      'activity.completed': 'Done',
      'activity.stopped': 'Stopped',
      'activity.failed': 'Failed',
      'activity.title': 'Agent activity',
      'activity.summaryTitle': 'Turn summary',
      'agent.running': 'Running',
      'agent.done': 'Completed',
      'agent.ended': 'Ended',
      'agent.idle': 'Idle',
      'summary.counts': 'Used this turn: {agents} subagents · {jobs} background jobs · {flows} workflows',
      'tool.title': 'Subagent',
      'tool.running': 'Running',
      'agent.open': 'Open subagent session',
      'agent.stop': 'Stop',
      'agent.stopFailed': 'Stop failed',
      'mode.one-shot': 'one-shot',
      'mode.continuable': 'continuable',
      'mode.external': 'external',
      'mode.unknown': 'unknown mode',
      'directory.subagent': 'Subagent directory',
      'directory.workflow': 'Workflow directory',
      'directory.commands': 'Command directory',
      'directory.more': '{count} earlier entries not shown',
      'directory.back': 'Back',
      'directory.loading': 'Loading…',
      'directory.empty': 'No subagents yet',
      'job.stop': 'Stop',
      'job.confirmStop': 'Confirm stop',
      'job.stopFailed': 'Stop failed',
      'workflow.running': 'Running',
      'workflow.completed': 'Completed',
      'workflow.cancelled': 'Cancelled',
      'workflow.failed': 'Failed',
      'workflow.interrupted': 'Interrupted',
      'workflow.members': '{settled}/{total} members',
      'duration.hours': 'h',
      'duration.minutes': 'm',
      'duration.seconds': 's',
      'duration.join': ' ',
      'model.triggerEmpty': 'Select model',
      'model.loading': 'Loading models…',
      'model.aria': 'Select model, current {model}',
      'model.ariaEffort': 'Select model, current {model}, effort {effort}',
      'model.effort': 'Effort',
      'model.providerDefault': 'Default',
      'model.listLoading': 'Refreshing model list…',
      'model.retry': 'Retry',
      'model.empty': 'No models available.',
      'model.searchPlaceholder': 'Search models…',
      'model.searchEmpty': 'No matching models.',
      'model.noEfforts': 'This model provides no reasoning effort levels.',
      'model.error': 'Model action failed: {message}',
      'model.sessionInUse': 'This session is already in use. Quit other running DSH instances and try again.',
      'model.accountProvider': 'DeepSeek Account',
      'model.count': '{count} models',
      'model.providers': 'Providers',
      'team.toggle': 'Enable agent team collaboration',
      'trigger.request': 'Received a run request',
      'trigger.continue': 'Received a continue request',
      'trigger.goal': 'Goal continuation',
      'trigger.agent': 'Received an agent message',
      'trigger.team': 'Received a team message',
      'trigger.subagent': 'Subtask status update',
      'trigger.subagent.completed': 'Subagent finished its task',
      'trigger.subagent.aborted': 'Subagent task was stopped',
      'trigger.subagent.error': 'Subagent task failed',
      'trigger.subagent.maxTokens': 'Subagent task ran out of tokens',
      'trigger.subagent.refusal': 'Subagent declined the task',
      'trigger.subagent.unknown': 'Subtask status update',
      'trigger.schedule': 'Scheduled task fired',
      'trigger.job': 'Background job woke the session',
      'trigger.plugin': 'Plugin woke the session',
      'trigger.github': 'GitHub trigger',
      'trigger.webhook': 'Webhook trigger',
      'refresh.title': 'Refresh page (use this when the plugin or styles look stale)',
    },
  };

  const CSS = [
    // ---- 状态行：宽度与内置 Todo / Goal dock 对齐输入卡片 ----
    '.dsc-row{box-sizing:border-box;flex:none;position:relative;width:calc(100% - var(--dsh-composer-side-clearance,16px) - var(--dsh-composer-side-clearance,16px) - var(--dsh-composer-dock-inset,8px) - var(--dsh-composer-dock-inset,8px) - var(--dsh-composer-dock-inset,8px) - var(--dsh-composer-dock-inset,8px));max-width:calc(var(--dsh-composer-card-max-width,780px) - 4 * var(--dsh-composer-dock-inset,8px));margin:0 auto;padding:0 0 2px;display:flex;align-items:center;justify-content:center;gap:8px;font-size:13px;line-height:20px;container-type:inline-size}',
    '.dsc-row:empty{display:none}',
    '.dsc-capsule-wrap{display:inline-flex;min-width:0;max-width:100%}',
    // ---- 胶囊出场 / 退场（ZCode ConversationBottomDockTransition 原样移植）----
    // 从输入框下方 32px 弹上来（缩放 .96→1，260ms），退场沉回输入框之下（.97，180ms）；
    // 曲线 [0.23,1,0.32,1]，原点在底边。退场期间整块不可点（元素带 inert）。
    '.dsc-presence{transform-origin:bottom}',
    '.dsc-presence[data-phase=enter]{animation:dsc-dock-in 260ms cubic-bezier(.23,1,.32,1) both;will-change:transform,opacity}',
    '.dsc-presence[data-phase=exit]{animation:dsc-dock-out 180ms cubic-bezier(.23,1,.32,1) both;will-change:transform,opacity;pointer-events:none}',
    '@keyframes dsc-dock-in{from{opacity:0;transform:translate3d(0,32px,0) scale(.96)}to{opacity:1;transform:translate3d(0,0,0) scale(1)}}',
    '@keyframes dsc-dock-out{from{opacity:1;transform:translate3d(0,0,0) scale(1)}to{opacity:0;transform:translate3d(0,32px,0) scale(.97)}}',
    '@media (prefers-reduced-motion:reduce){.dsc-presence[data-phase=enter],.dsc-presence[data-phase=exit]{animation:none}}',
    // ---- 到场（ZCode .wf-arrive）：opacity 0 + 上移 4px 起步，200ms，曲线 (.22,.61,.36,1) ----
    '.dsc-arrive{animation:dsc-arrive 200ms cubic-bezier(.22,.61,.36,1)}',
    '@keyframes dsc-arrive{from{opacity:0;transform:translateY(4px)}}',
    '@media (prefers-reduced-motion:reduce){.dsc-arrive{animation:none}}',
    // ---- 胶囊 ----
    '.dsc-capsule{box-sizing:border-box;display:inline-flex;align-items:center;gap:6px;height:32px;min-width:0;max-width:100%;padding:0 10px 0 8px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:999px;background:var(--dsw-specific-menu);backdrop-filter:var(--dsw-menu-backdrop-filter);box-shadow:var(--dsw-elevation-panel);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:20px;white-space:nowrap;cursor:pointer;transition:background .12s ease,border-color .12s ease;anchor-name:var(--dsc-anchor)}',
    '@media(hover:hover){.dsc-capsule:hover{border-color:var(--dsw-alias-border-l3);--dsc-face-ring:var(--dsw-alias-interactive-bg-hover)}}',
    '.dsc-capsule[aria-expanded=true]{background:var(--dsw-alias-interactive-bg-hover);--dsc-face-ring:var(--dsw-alias-interactive-bg-hover)}',
    '.dsc-capsule-icon{flex:none;display:inline-flex;align-items:center;justify-content:center;width:auto;min-width:16px;height:16px;color:var(--dsw-alias-label-secondary)}',
    '.dsc-capsule-icon svg,.dsc-glyph svg,.dsc-stop svg,.dsc-back svg{display:block}',
    '.dsc-capsule-label{min-width:0;overflow:hidden;text-overflow:ellipsis}',
    '.dsc-capsule-count{flex:none;font-size:12px;line-height:16px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-tertiary)}',
    '@container (max-width:420px){.dsc-capsule-label{display:none}}',
    // ---- 头像堆叠 ----
    // width:auto + justify-content:flex-start 是必须的：堆叠元素同时带着
    // .dsc-capsule-icon 的 width:16px/justify-content:center，会把 40~60px 的头像
    // 行居中溢出 16px 盒子，左半直接逃出胶囊左缘（子代理超过 3 个、溢出指示器
    // 出现时最明显——已踩坑）。
    '.dsc-stack{display:inline-flex;align-items:center;height:16px;width:auto;justify-content:flex-start}',
    '.dsc-stack-slot{position:relative;flex:none;width:12px;height:16px}',
    '.dsc-stack-slot:last-child{width:16px}',
    '.dsc-stack-slot>.dsc-face{position:absolute;left:0;top:0}',
    '.dsc-more{flex:none;margin-left:4px;display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:5px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-tertiary)}',
    // ---- 瓦片脸动作（ZCode .wf-face 原样移植，只换前缀）----
    // 机身永远静止，动作只作用于眼睛：.dsc-face-eyes 负责左右巡视（360ms 过渡），
    // .dsc-face-bounce 负责跳 / 浮 / 抖，.dsc-face-lids 负责眨眼与换表情（纵向压扁），
    // .dsc-face-closed 在闭眼那一瞬画横胶囊，避免圆角被压成细线。
    // 表情由 data-expression 决定：同一组里七套眼睛只显示匹配的那一套。
    '.dsc-face{--dsc-face-eye:rgba(255,255,255,.94);--dsc-face-ring:var(--dsw-specific-menu);--dsc-face-x:0px;--dsc-face-y:0px;display:block;flex:none;overflow:visible}',
    '.dsc-face-eyes{transform:translate(var(--dsc-face-x),var(--dsc-face-y));transition:transform 360ms ease-in-out}',
    '.dsc-face-bounce{transform-origin:10px 10px}',
    '.dsc-face-lids{transform-box:fill-box;transform-origin:center}',
    '.dsc-face [data-eye-expression]{display:none}',
    '.dsc-face[data-expression=dots] [data-eye-expression=dots],.dsc-face[data-expression=pill] [data-eye-expression=pill],.dsc-face[data-expression=happy] [data-eye-expression=happy],.dsc-face[data-expression=sleepy] [data-eye-expression=sleepy],.dsc-face[data-expression=focused] [data-eye-expression=focused],.dsc-face[data-expression=sad] [data-eye-expression=sad],.dsc-face[data-expression=confused] [data-eye-expression=confused]{display:inline}',
    '.dsc-face[data-motion=blink] .dsc-face-lids{animation:dsc-face-blink var(--dsc-face-blink-time,230ms) ease-in-out var(--dsc-face-blinks,2)}',
    '.dsc-face[data-motion=morph] .dsc-face-lids{animation:dsc-face-morph 180ms ease-in-out}',
    '.dsc-face[data-motion=hop] .dsc-face-bounce{animation:dsc-face-hop 240ms ease-in-out var(--dsc-face-hops,2)}',
    '.dsc-face-closed{opacity:0}',
    '.dsc-face[data-motion=blink] .dsc-face-closed{animation:dsc-face-closed-blink var(--dsc-face-blink-time,230ms) ease-in-out var(--dsc-face-blinks,2)}',
    '.dsc-face[data-motion=morph] .dsc-face-closed{animation:dsc-face-closed-morph 180ms ease-in-out}',
    '@keyframes dsc-face-blink{0%,70%,100%{transform:scaleY(1);opacity:1}35%{transform:scaleY(.333333);opacity:0}}',
    '@keyframes dsc-face-closed-blink{0%,70%,100%{opacity:0}35%{opacity:1}}',
    '@keyframes dsc-face-morph{0%,100%{transform:scaleY(1);opacity:1}40%,50%{transform:scaleY(.333333);opacity:0}}',
    '@keyframes dsc-face-closed-morph{0%,100%{opacity:0}40%,50%{opacity:1}}',
    '.dsc-face[data-motion=float] .dsc-face-bounce{animation:dsc-face-float 600ms ease-in-out var(--dsc-face-floats,1)}',
    '.dsc-face[data-motion=shake] .dsc-face-bounce{animation:dsc-face-shake 90ms linear var(--dsc-face-shakes,3)}',
    '@keyframes dsc-face-float{0%,100%{transform:translateY(0)}30%{transform:translateY(-.5px)}70%{transform:translateY(.5px)}}',
    '@keyframes dsc-face-shake{0%,100%{transform:translate(0,0)}25%{transform:translate(-.9px,-.35px)}75%{transform:translate(.9px,.35px)}}',
    '.dsc-face[data-motion=dots-wave] [data-eye-expression=dots] circle{animation:dsc-face-dot-float 500ms ease-in-out both}',
    '.dsc-face[data-motion=dots-wave] [data-eye-expression=dots] circle:nth-child(2){animation-delay:200ms}',
    '.dsc-face[data-motion=dots-wave] [data-eye-expression=dots] circle:nth-child(3){animation-delay:400ms}',
    '@keyframes dsc-face-dot-float{0%,100%{transform:translateY(0)}50%{transform:translateY(-1.5px)}}',
    '@keyframes dsc-face-hop{0%,100%{transform:translateY(0)}35%{transform:translateY(-1px)}70%{transform:translateY(.7px)}}',
    // 等待中（还没跑过）的脸压暗一点，和正在跑的区分开。
    '.dsc-face[data-state=idle]{opacity:.82}',
    '@media (prefers-reduced-motion:reduce){.dsc-face [data-eye-expression=dots] circle,.dsc-face-body,.dsc-face-lids,.dsc-face-closed,.dsc-face-eyes,.dsc-face-bounce{animation:none;transition:none}}',
    // ---- 浮层：portal 到 body，CSS 锚点定位（与 DSH 自带菜单同一机制）----
    // 触发胶囊带 --dsc-anchor 变量（CSS 里展开为 anchor-name），portal 出来的面板带
    // position-anchor，用 left:anchor(center) + translate:-50% 把面板水平居中在胶囊
    // 正上方。right/justify-self 显式写成 auto/normal：万一页面上残留旧版本样式表
    // （HMR 重建累积），旧规则的 right:anchor(right)、justify-self:anchor-center 会
    // 与新规则合并成「锚点居中后再平移半个宽度」的错误级联，把面板推离胶囊——已踩坑。
    // 浮层定位：开面板时用 JS 实测一次并永久冻结（见 fallbackAnchoredPosition 的 freeze）；
    // 真没居中就整体切到 JS 定位。不支持锚点定位的旧内核直接走 JS 兜底（见 Popover）。
    '.dsc-popover{z-index:1100;box-sizing:border-box;position:fixed;position-anchor:var(--dsc-anchor);bottom:calc(anchor(top) + 8px);left:anchor(center);right:auto;justify-self:normal;translate:-50% 0;width:fit-content;min-width:min(280px,100vw - 24px);max-width:min(340px,100vw - 24px);max-height:min(60dvh,calc(100dvh - 128px));overflow:hidden auto;padding:6px;border-radius:var(--dsw-radius-lg);background:var(--dsw-specific-menu);backdrop-filter:var(--dsw-menu-backdrop-filter);--dsw-elevation-stroke-color:var(--dsw-alias-border-l1);box-shadow:var(--dsw-elevation-prominent);color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px;cursor:default;--dsh-scrollbar-thumb:var(--dsw-alias-scrollbar-bg-l2);--dsh-scrollbar-thumb-hover:var(--dsw-alias-scrollbar-hover-l2)}',
    '.dsc-head{display:flex;align-items:center;gap:6px;min-height:32px;padding:2px 4px 6px 2px;font-weight:500;color:var(--dsw-alias-label-primary)}',
    '.dsc-back{flex:none;display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;padding:0;border:0;border-radius:999px;background:none;color:var(--dsw-alias-label-tertiary);cursor:pointer}',
    '@media(hover:hover){.dsc-back:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary)}}',
    // ---- 列表与行 ----
    '.dsc-list{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:1px}',
    '.dsc-item{box-sizing:border-box;display:flex;align-items:center;gap:8px;width:100%;min-width:0;min-height:32px;margin:0;padding:5px 8px;border:0;border-radius:var(--dsw-radius-md);background:none;color:inherit;font:inherit;text-align:left}',
    '.dsc-item--clickable{position:relative;cursor:pointer}',
    '@media(hover:hover){.dsc-item--clickable:hover{background:var(--dsw-alias-interactive-bg-hover);--dsc-face-ring:var(--dsw-alias-interactive-bg-hover)}}',
    // 整行透明的「打开」按钮垫在底层；正文不拦指针，chevron 与停止按钮浮在上面。
    '.dsc-item-hit{position:absolute;inset:0;z-index:0;margin:0;padding:0;border:0;border-radius:inherit;background:none;cursor:pointer}',
    '.dsc-item--clickable>.dsc-glyph,.dsc-item--clickable>.dsc-main,.dsc-item--clickable>.dsc-chevron-space{position:relative;z-index:1;pointer-events:none}',
    '.dsc-item--clickable>.dsc-chevron,.dsc-item--clickable>.dsc-stop{position:relative;z-index:2}',
    '.dsc-glyph{flex:none;display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;color:var(--dsw-alias-label-tertiary)}',
    '.dsc-glyph--success{color:var(--dsw-alias-state-success-primary)}',
    '.dsc-glyph--strong{color:var(--dsw-alias-label-primary)}',
    '.dsc-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}',
    '.dsc-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-primary)}',
    '.dsc-sub{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;line-height:16px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-tertiary)}',
    '.dsc-sub--error{color:var(--dsw-alias-state-error-primary)}',
    '.dsc-item[data-state=done]>.dsc-main>.dsc-title{color:var(--dsw-alias-label-tertiary);text-decoration:line-through}',
    '.dsc-stop{flex:none;display:inline-flex;align-items:center;gap:4px;height:22px;margin-left:4px;padding:0 7px;border:0;border-radius:6px;background:none;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:16px;cursor:pointer}',
    '@media(hover:hover){.dsc-stop:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}}',
    '.dsc-stop:disabled{opacity:.5;cursor:default}',
    '.dsc-stop[data-armed]{color:var(--dsw-alias-state-error-primary)}',
    '.dsc-chevron{flex:none;display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;margin:0 0 0 -4px;padding:0;border:0;border-radius:6px;background:none;color:var(--dsw-alias-label-tertiary);cursor:pointer}',
    '@media(hover:hover){.dsc-chevron:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary)}}',
    '.dsc-chevron svg{transition:transform .15s ease}',
    '.dsc-chevron[aria-expanded=true] svg{transform:rotate(90deg)}',
    '.dsc-chevron-space{flex:none;width:20px;height:20px}',
    '.dsc-trailing{flex:none;display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;color:var(--dsw-alias-label-tertiary)}',
    '.dsc-count{flex:none;font-size:12px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-tertiary)}',
    '.dsc-sep{height:0;margin:5px 4px;border-top:0.5px solid var(--dsw-alias-border-l1)}',
    '.dsc-empty{padding:8px;font-size:12px;text-align:center;color:var(--dsw-alias-label-tertiary)}',
    // ---- 待办列表 ----
    '.dsc-todo-item{min-height:30px;padding:4px 8px}',
    '.dsc-todo-text{min-width:0;flex:1;overflow-wrap:anywhere;line-height:20px;color:var(--dsw-alias-label-primary)}',
    '.dsc-todo-item[data-status=pending] .dsc-todo-text{color:var(--dsw-alias-label-secondary)}',
    '.dsc-todo-item[data-status=completed] .dsc-todo-text{color:var(--dsw-alias-label-tertiary);text-decoration:line-through}',
    // ---- 工作流状态灯 ----
    '.dsc-lamp{flex:none;width:8px;height:8px;border-radius:999px;background:var(--dsw-alias-label-tertiary)}',
    '.dsc-lamp--ongoing{background:var(--dsw-alias-state-business-primary);animation:dsc-pulse 1.6s ease-in-out infinite}',
    '.dsc-lamp--done{background:var(--dsw-alias-state-success-primary)}',
    '.dsc-lamp--error{background:var(--dsw-alias-state-error-primary)}',
    '@keyframes dsc-pulse{0%,100%{opacity:1}50%{opacity:.45}}',
    '@media (prefers-reduced-motion:reduce){.dsc-lamp--ongoing{animation:none}}',
    // ---- 进行中的待办：旋转弧线 ----
    '.dsc-glyph--spin svg{color:var(--dsw-alias-label-primary)}',
    '.dsc-todo-spin{animation:dsc-rotate .9s linear infinite}',
    '.dsc-todo-spin path{transform-origin:8px 8px}',
    '@keyframes dsc-rotate{to{transform:rotate(360deg)}}',
    '@media (prefers-reduced-motion:reduce){.dsc-todo-spin{animation:none;opacity:.7}}',
    // ---- 浮层小结行（任务完成后各类用量）----
    '.dsc-summary{margin:0;padding:3px 8px 5px;font-size:12px;line-height:16px;color:var(--dsw-alias-label-tertiary)}',
    // ---- 对话流中的子智能体工具卡 ----
    '.dsc-toolcard{box-sizing:border-box;min-width:0;overflow-wrap:anywhere}',
    '.dsc-toolcard-head{box-sizing:border-box;display:flex;align-items:center;gap:8px;width:100%;min-width:0;min-height:30px;margin:0;padding:4px 8px;border:0;border-radius:var(--dsw-radius-md);background:none;color:inherit;font:inherit;font-size:13px;line-height:20px;text-align:left;cursor:pointer}',
    '@media(hover:hover){.dsc-toolcard-head:hover{background:var(--dsw-alias-interactive-bg-hover);--dsc-face-ring:var(--dsw-alias-interactive-bg-hover)}}',
    '.dsc-toolcard-head:focus-visible{outline:1.5px solid var(--dsw-alias-brand-primary);outline-offset:1px}',
    '.dsc-toolcard-head>.dsc-main{flex:1;min-width:0}',
    '.dsc-toolcard-state{flex:none;display:inline-flex;align-items:center;gap:4px;font-size:12px;line-height:16px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-tertiary)}',
    '.dsc-toolcard-state svg{display:block}',
    '.dsc-toolcard-chevron{flex:none;display:inline-flex;align-items:center;justify-content:center;width:20px;height:20px;color:var(--dsw-alias-label-tertiary)}',
    '.dsc-toolcard-chevron svg{transition:transform .15s ease}',
    '.dsc-toolcard-head[aria-expanded=true] .dsc-toolcard-chevron svg{transform:rotate(90deg)}',
    '.dsc-toolcard-body{margin:2px 0 4px;padding:6px 8px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-interactive-bg-hover)}',
    '.dsc-toolcard-desc{margin:0 0 4px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}',
    '.dsc-toolcard-pre{margin:0;max-height:180px;overflow:auto;font-family:var(--dsw-font-family,ui-monospace,monospace);font-size:12px;line-height:18px;white-space:pre-wrap;word-break:break-word;color:var(--dsw-alias-label-secondary);--dsh-scrollbar-thumb:var(--dsw-alias-scrollbar-bg-l2);--dsh-scrollbar-thumb-hover:var(--dsw-alias-scrollbar-hover-l2)}',
    // ---- 模型选择座位：ZCode 风格双栏（provider 列 + 模型列），底部堆叠推理等级与团队开关 ----
    // 结构教训：foot/teamrow 曾经是 .dsc-modelpop（flex 行）的直接子元素，被两列挤到
    // 零宽——滑杆「消失」就是这个原因。现在两列包进 -cols 行，底部区域纵向堆叠占满整行。
    '.dsc-popover--wide{min-width:min(300px,100vw - 24px);max-width:min(460px,100vw - 24px)}',
    '.dsc-modelpop{display:flex;flex-direction:column;gap:1px;box-sizing:border-box;padding:3px}',
    '.dsc-modelpop-cols{display:flex;gap:6px;align-items:stretch;min-height:0}',
    '.dsc-modelpop-side{flex:none;width:128px;max-height:min(280px,38dvh);overflow:hidden auto;display:flex;flex-direction:column;gap:1px}',
    // 模型列按最宽行收紧（width:max-content）；行自身放开 100% 宽，
    // 由列的 flex stretch 对齐——短名字后面不再拖一长段空白。
    '.dsc-modelpop-main{flex:0 1 auto;width:max-content;max-width:100%;min-width:0;max-height:min(280px,38dvh);overflow:hidden auto;display:flex;flex-direction:column;gap:1px}',
    '.dsc-modelpop-main .dsc-mrow{width:auto}',
    '.dsc-mrow{box-sizing:border-box;display:flex;align-items:center;gap:6px;width:100%;min-height:28px;margin:0;padding:3px 8px;border:0;border-radius:var(--dsw-radius-md);background:none;color:var(--dsw-alias-label-secondary);font:inherit;font-size:13px;line-height:19px;text-align:left;cursor:pointer}',
    '@media(hover:hover){.dsc-mrow:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}}',
    '.dsc-mrow[aria-checked=true]{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
    '.dsc-mrow[disabled]{opacity:.55;cursor:default}',
    '.dsc-mrow-copy{flex:1;min-width:0;display:flex;align-items:center;gap:6px;overflow:hidden}',
    '.dsc-mrow-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.dsc-mrow-count{flex:none;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:14px}',
    '.dsc-mrow-copy .dsc-mrow-count{margin-left:auto}',
    '.dsc-mrow-check{flex:none;display:inline-flex;width:16px;height:16px;align-items:center;justify-content:center;color:var(--dsw-alias-state-success-primary)}',
    '.dsc-mrow-check svg{width:14px;height:14px}',
    '.dsc-badge{flex:none;display:inline-flex;align-items:center;padding:0 6px;border-radius:999px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary);font-size:11px;font-weight:400;line-height:18px}',
    '.dsc-badge[data-tone=success]{color:var(--dsw-alias-state-success-primary)}',
    '.dsc-badge[data-tone=info],.dsc-badge[data-tone=brand]{color:var(--dsw-alias-brand-primary)}',
    '.dsc-badge[data-tone=warning]{color:var(--dsw-alias-state-warn-primary)}',
    // 底部区：标题行（推理等级 | 当前值）+ 滑杆，整行占满（ZCode ComposerEffortHeading 布局）。
    '.dsc-modelpop-foot{flex:none;display:flex;flex-direction:column;gap:3px;margin-top:3px;padding:6px 6px 0;border-top:0.5px solid var(--dsw-alias-border-l1)}',
    '.dsc-modelpop-efforthead{display:flex;align-items:center;gap:8px;min-width:0}',
    '.dsc-modelpop-footlabel{flex:none;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:16px}',
    '.dsc-modelpop-effortvalue{flex:none;margin-left:auto;max-width:60%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-primary);font-size:12px;line-height:16px;font-weight:500}',
    '.dsc-effort-pill{box-sizing:border-box;display:inline-flex;align-items:center;min-height:24px;padding:2px 12px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:999px;background:none;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:18px;cursor:pointer}',
    '.dsc-effort-pill[aria-checked=true]{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-on-accent,#fff);font-weight:500}',
    '@media(hover:hover){.dsc-effort-pill:hover:not([aria-checked=true]):not([disabled]){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}}',
    '.dsc-effort-pill[disabled]{opacity:.55;cursor:default}',
    '.dsc-modelpop-note{padding:6px 8px;color:var(--dsw-alias-label-tertiary);font-size:12px}',
    '.dsc-modelpop-error{flex:none;margin-top:4px;padding:5px 8px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-state-error-primary);font-size:12px;line-height:18px}',
    '.dsc-modelseat-effort{color:var(--dsw-alias-label-tertiary);font-size:12px}',
    // 裸文本模型触发器：无边框无底色无图标，只有「模型名 档位 ⌄」，悬停微底色。
    '.dsc-modeltrigger{box-sizing:border-box;display:flex;align-items:center;gap:6px;max-width:100%;min-height:28px;margin:0;padding:3px 8px;border:0;border-radius:var(--dsw-radius-md);background:none;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:19px;text-align:left;cursor:pointer}',
    '.dsc-modeltrigger[disabled]{opacity:.55;cursor:default}',
    '@media(hover:hover){.dsc-modeltrigger:hover:not([disabled]){background:var(--dsw-alias-interactive-bg-hover)}}',
    '.dsc-modeltrigger:focus-visible{outline:1.5px solid var(--dsw-alias-brand-primary);outline-offset:1px}',
    '.dsc-modeltrigger .dsc-mrow-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    // ---- 切换模型 Toast（ZCode model-switch-toast：顶部居中，文案「已从 X 切换至 Y」）----
    '.dsc-switchtoast{position:fixed;top:14px;left:50%;translate:-50% 0;z-index:1400;box-sizing:border-box;max-width:min(90vw,560px);padding:8px 18px;border-radius:999px;background:var(--dsw-specific-menu,#1f2937);color:var(--dsw-alias-label-primary,#f3f4f6);font-size:13px;line-height:20px;box-shadow:0 6px 24px rgba(0,0,0,.25);border:0.5px solid var(--dsw-alias-border-l1,rgba(127,127,127,.3));animation:dsc-toast-in 220ms cubic-bezier(.4,0,.2,1)}',
    '@keyframes dsc-toast-in{from{opacity:0;margin-top:-10px}to{opacity:1;margin-top:0}}',
    '@media (prefers-reduced-motion:reduce){.dsc-switchtoast{animation:none}}',
    // ---- 切换模型 Toast（顶部居中）结束 ----
    '.dsc-mrow:focus-visible,.dsc-effort-pill:focus-visible{outline:1.5px solid var(--dsw-alias-brand-primary);outline-offset:1px}',
    // ---- 回合触发标记：keyed 接管 turn-trigger，事件带发送者头像脸与身份 ----
    '.dsc-trigger{display:flex;align-items:flex-start;gap:6px;margin:2px 0;padding:1px 8px 1px 0}',
    '.dsc-trigger-face{flex:none;display:inline-flex;margin-top:2px}',
    '.dsc-trigger-head{flex:1;min-width:0;display:flex;align-items:center;gap:6px;min-height:24px;padding:2px 8px;border:0;border-radius:var(--dsw-radius-md);background:none;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:18px;text-align:left;cursor:pointer}',
    '@media(hover:hover){.dsc-trigger-head:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}}',
    '.dsc-trigger-head:focus-visible{outline:1.5px solid var(--dsw-alias-brand-primary);outline-offset:1px}',
    '.dsc-trigger-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.dsc-trigger-sender{flex:none;color:var(--dsw-alias-label-tertiary);font-size:11px}',
    '.dsc-trigger-time{flex:none;margin-left:auto;color:var(--dsw-alias-label-tertiary);font-size:11px;font-variant-numeric:tabular-nums}',
    '.dsc-trigger-chevron{flex:none;display:inline-flex;color:var(--dsw-alias-label-tertiary)}',
    '.dsc-trigger-chevron svg{transition:transform .15s ease}',
    '.dsc-trigger-chevron[data-open] svg{transform:rotate(90deg)}',
    '.dsc-trigger-body{margin:0 0 2px 26px;padding:6px 8px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;white-space:pre-wrap;word-break:break-word;max-height:180px;overflow:auto;font-family:var(--dsw-font-family,inherit)}',
    // ---- 替换 composer 自带的模型座位：宿主触发按钮带内联变量 --dsh-model-anchor，
    // ---- 以它为稳定选择器；仅当本插件的 dock 模型胶囊已挂载（body 标记类）时隐藏，
    // ---- 插件不在/卸载后原版座位自动恢复，功能不丢。
    'body.dsc-has-model-picker button[style*="--dsh-model-anchor"]{display:none !important}',
    // ---- 权限模式触发器配色（ZCode chat-input-toolbar/display.tsx）----
    // ZCode 规则：高权限档（full-access / yolo / bypassPermissions）的文字与图标**持续**保持
    // warning 色，hover 与展开都不回退；guarded 档用 icon-blue；其余档默认色。
    // 色值照抄 ZCode 主题 token（theme-zai-light / theme-zai-dark），DSH 深色靠 body[data-ds-dark-theme] 切换：
    //   danger-full-access 完全权限 → --color-warning（ZCode 原配）
    //   workspace-write    工作区内修改 → --color-icon-blue（对应 ZCode 的 guarded 档）
    //   read-only          仅可查看 → --color-success（ZCode 没有对应的彩色档，自定：最安全 = 绿）
    //   auto               自动审查 → --color-terminal-bright-magenta（ZCode 无此档，自定：实验性的 AI 审查 = 紫）
    // 宿主自定义的其他预设不着色（ZCode 对未知档同样回默认色）。
    // 用后代选择器而不是 `>`：宿主的 Menu 组件若在锚点外再包一层，着色照样命中；
    // 下拉菜单与风险确认框都 portal 到 body，不是后代，不会被带色。
    '.dsc-perm{display:contents}',
    '.dsc-perm[data-dsc-perm=full] button:not(:disabled){color:#e07b00}',
    '.dsc-perm[data-dsc-perm=write] button:not(:disabled){color:#0066dd}',
    '.dsc-perm[data-dsc-perm=read] button:not(:disabled){color:#1e8a3e}',
    '.dsc-perm[data-dsc-perm=auto] button:not(:disabled){color:#9e77ed}',
    'body[data-ds-dark-theme] .dsc-perm[data-dsc-perm=full] button:not(:disabled){color:#ff8a30}',
    'body[data-ds-dark-theme] .dsc-perm[data-dsc-perm=write] button:not(:disabled){color:#80beff}',
    'body[data-ds-dark-theme] .dsc-perm[data-dsc-perm=read] button:not(:disabled){color:#46bf72}',
    'body[data-ds-dark-theme] .dsc-perm[data-dsc-perm=auto] button:not(:disabled){color:#a888f2}',
    // ---- 思考强度滑杆（ZCode composer-thought-slider 移植，紧凑档）----
    // 几何：28px 容器内 14px 高轨道（top 7px）、白色 22px 滑块（top 3px）、
    // 填充宽 calc(11px + (100%-22px)*进度) 保证首尾档对齐档位圆点。
    '.dsc-slider{position:relative;height:28px;border-radius:999px}',
    '.dsc-slider[data-disabled=true]{opacity:.5}',
    '.dsc-slider[data-disabled=true] .dsc-slider-range{cursor:default}',
    '.dsc-slider-visual{position:absolute;inset:0;border-radius:inherit;pointer-events:none}',
    '.dsc-slider-track{position:absolute;left:0;right:0;top:7px;height:14px;border-radius:999px;background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.18));box-shadow:inset 0 0 0 0.5px var(--dsw-alias-border-l1,rgba(127,127,127,.25));overflow:hidden}',
    '.dsc-slider-fill{position:absolute;left:0;top:0;bottom:0;border-radius:inherit;background:#22c55e;transition:width 120ms ease-out}',
    // 纯色→渐变不能直接插值：常驻渐变层只在最高档淡入（沿 oklch 较短色相路径经青色）。
    // 颜色照抄 ZCode：blue-500 → success（不用 DSH 主题变量——它的 brand 是深色，会发黑）。
    '.dsc-slider-fill::before{content:"";position:absolute;inset:0;border-radius:inherit;opacity:0;transition:opacity 200ms ease-out;background:linear-gradient(270deg in oklch shorter hue,#3b82f6 0%,#22c55e 100%)}',
    // GLM FlashX / Highspeed 专用：蓝→紫（oklab 直接插值，避免绿色起点发青）。
    '.dsc-slider-fill[data-highspeed=true]::before{background:linear-gradient(90deg in oklab,var(--dsw-alias-brand-primary,#3b82f6) 0%,#a855f7 100%)}',
    '.dsc-slider-fill[data-max=true]::before{opacity:1}',
    // 气泡：外层满宽做位移动画（104%→-4% 是相对满宽，不是气泡自身宽），内层才是白色圆点；
    // 只有最高档且可用时才渲染（ZCode 同款）。
    '.dsc-slider-bubbles{position:absolute;inset:0;overflow:hidden}',
    '.dsc-slider-bubble{position:absolute;left:0;right:0;opacity:0;animation:dsc-bubble-flow linear infinite}',
    '.dsc-slider-dot{display:block;border-radius:50%;background:#fff}',
    '@keyframes dsc-bubble-flow{0%{transform:translateX(104%);opacity:0}15%,80%{opacity:.4}100%{transform:translateX(-4%);opacity:0}}',
    '.dsc-slider-stops{position:absolute;left:11px;right:11px;top:0;bottom:0;display:flex;align-items:center;justify-content:space-between;pointer-events:none}',
    '.dsc-slider-stop{flex:none;width:3px;height:3px;border-radius:50%;background:var(--dsw-alias-label-tertiary,rgba(127,127,127,.7));transition:background 120ms ease-out,opacity 120ms ease-out}',
    '.dsc-slider-stop[data-filled=true]{background:#fff;opacity:.4}',
    '.dsc-slider-thumb{position:absolute;top:3px;width:22px;height:22px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.25);transition:left 120ms ease-out}',
    '.dsc-slider-range{position:absolute;inset:0;margin:0;width:100%;height:100%;appearance:none;-webkit-appearance:none;background:transparent;outline:none;cursor:pointer}',
    '.dsc-slider-range::-webkit-slider-runnable-track{height:28px;background:transparent}',
    '.dsc-slider-range::-webkit-slider-thumb{appearance:none;-webkit-appearance:none;width:22px;height:22px;margin-top:3px;border:0;border-radius:50%;background:transparent}',
    '.dsc-slider:focus-visible{outline:1.5px solid var(--dsw-alias-brand-primary);outline-offset:2px}',
    '@media (prefers-reduced-motion:reduce){.dsc-slider-bubbles{display:none}.dsc-slider-fill,.dsc-slider-fill::before,.dsc-slider-thumb,.dsc-slider-stop{transition:none}}',
    // ---- 团队协作开关行（面板底部，推理等级之下）----
    '.dsc-teamrow{flex:none;display:flex;align-items:center;gap:8px;min-width:0;margin-top:3px;padding:6px 6px 0;border-top:0.5px solid var(--dsw-alias-border-l1)}',
    '.dsc-teamrow-label{flex:1;min-width:0;font-size:12px;color:var(--dsw-alias-label-secondary)}',
    '.dsc-switch{flex:none;position:relative;display:inline-flex;align-items:center;width:36px;height:20px;padding:0;border:0;border-radius:999px;background:var(--dsw-alias-border-l2,rgba(127,127,127,.35));cursor:pointer;transition:background .15s ease}',
    '.dsc-switch[aria-checked=true]{background:var(--dsw-alias-brand-primary)}',
    '.dsc-switch:disabled{opacity:.5;cursor:default}',
    '.dsc-switch-knob{position:absolute;left:2px;top:2px;width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.25);transition:transform .15s ease}',
    '.dsc-switch[aria-checked=true] .dsc-switch-knob{transform:translateX(16px)}',
    '.dsc-switch:focus-visible{outline:1.5px solid var(--dsw-alias-brand-primary);outline-offset:1px}',
    // ---- 命令目录徽标（>_ 终端符）----
    '.dsc-cmd-glyph{flex:none;display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:4px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary);font:600 9px/16px ui-monospace,SFMono-Regular,Consolas,monospace;text-align:center}',
    // ---- 焦点 ----
    '.dsc-capsule:focus-visible,.dsc-item-hit:focus-visible,.dsc-item--clickable:focus-visible,.dsc-back:focus-visible,.dsc-stop:focus-visible,.dsc-chevron:focus-visible{outline:1.5px solid var(--dsw-alias-brand-primary);outline-offset:1px}',
  ].join('');

  window.__ModuleLoader__.load({
    id: PLUGIN_ID,
    factory(require) {
      const React = require('react');
      const h = React.createElement;
      const ReactDOM = require('react-dom');
      const { useState, useRef, useEffect, useLayoutEffect, useMemo, useCallback, useSyncExternalStore } = React;

      /**
       * 浮层定位优先走 CSS 锚点定位（DSH 自带菜单同一机制，见 .dsc-popover 规则），
       * 极旧内核不支持时回退到 JS 定位。按官方文档要求不引入 Harness Client 包：
       * 外点关闭、Escape 与状态灯在本插件内自行实现。
       */
      const CSS_ANCHOR = typeof CSS !== 'undefined' && typeof CSS.supports === 'function' && CSS.supports('anchor-name: --dsc-x');

      // ------------------------------------------------------------------
      // 纯函数：文案、时长、数据归类
      // ------------------------------------------------------------------

      function cls() {
        let out = '';
        for (let index = 0; index < arguments.length; index += 1) {
          const part = arguments[index];
          if (part) out = out ? out + ' ' + part : part;
        }
        return out;
      }

      /** 优先用 DSH locale 绑定的 `t`，缺失时回退到内置词典；两种来源都补一次 `{name}` 插值。 */
      function makeT(t, lang) {
        const dict = DICTS[lang] || DICTS.zh;
        return function tt(key, params) {
          let text;
          try {
            text = typeof t === 'function' ? t(key, params) : undefined;
          } catch (error) {
            text = undefined;
          }
          if (typeof text !== 'string' || text === '' || text === key) text = dict[key] ?? DICTS.zh[key] ?? key;
          if (params) {
            for (const name of Object.keys(params)) {
              const token = '{' + name + '}';
              if (text.indexOf(token) >= 0) text = text.split(token).join(String(params[name]));
            }
          }
          return text;
        };
      }

      /** 至多两个相邻单位的时长：「1小时 03分」「2分 05秒」「42秒」；单位之间用 `duration.join` 连接。 */
      function formatDuration(ms, t) {
        if (!Number.isFinite(ms) || ms < 0) return '';
        const total = Math.max(0, Math.floor(ms / 1000));
        const hours = Math.floor(total / 3600);
        const minutes = Math.floor((total % 3600) / 60);
        const seconds = total % 60;
        const pad = (value) => String(value).padStart(2, '0');
        const join = t('duration.join');
        if (hours > 0) return hours + t('duration.hours') + join + pad(minutes) + t('duration.minutes');
        if (minutes > 0) return minutes + t('duration.minutes') + join + pad(seconds) + t('duration.seconds');
        return seconds + t('duration.seconds');
      }

      function todoSummary(todos) {
        let completed = 0;
        let active = 0;
        for (const item of todos) {
          if (item?.status === 'completed') completed += 1;
          else if (item?.status === 'in_progress') active += 1;
        }
        const total = todos.length;
        const status = active > 0 ? 'running' : completed === total ? 'completed' : 'pending';
        return { total, completed, active, status };
      }

      /**
       * 把一条目录条目归类成头像状态。
       * - running：正在跑（眨眼）
       * - done：上一轮正常结束（绿色对勾徽标）
       * - ended：跑过但没正常结束（灰色方块徽标）
       * - idle：还没跑过或状态未知（三点）
       */
      function classifyChild(entry, summaries, statuses) {
        const id = entry.id;
        const summary = summaries ? summaries[id] : undefined;
        let statusRunning;
        try {
          statusRunning = statuses && typeof statuses.get === 'function' ? statuses.get(id)?.running : undefined;
        } catch (error) {
          statusRunning = undefined;
        }
        const running = (statusRunning ?? summary?.running) === true;
        const timing = summary?.projectionValues?.subagentTiming;
        const lastTurnCompleted = timing?.lastTurnCompleted;
        const state = running ? 'running' : lastTurnCompleted === true ? 'done' : lastTurnCompleted === false ? 'ended' : 'idle';
        return {
          id,
          label: entry.label || id,
          mode: entry.mode,
          external: entry.mode === 'external',
          createdAt: typeof entry.createdAt === 'number' ? entry.createdAt : 0,
          title: typeof summary?.title === 'string' ? summary.title : undefined,
          timing,
          state,
          running,
        };
      }

      function buildChildren(snapshot, summaries, statuses) {
        const entries = snapshot?.values?.subagentCatalog;
        if (!Array.isArray(entries)) return EMPTY;
        const out = [];
        for (const entry of entries) {
          if (entry && typeof entry.id === 'string') out.push(classifyChild(entry, summaries, statuses));
        }
        return out;
      }

      /** 与 ui-subagent 同一口径的耗时：已结算轮次 + 当前轮次。 */
      function elapsedOf(timing, running, now) {
        if (!timing || typeof timing.settledMs !== 'number') return undefined;
        if (!timing.active || typeof timing.active.since !== 'number') return timing.settledMs;
        const end = running ? now : timing.active.through;
        return timing.settledMs + Math.max(0, end - timing.active.since);
      }

      const isLiveJob = (job) => Boolean(job) && (job.status === 'running' || job.status === 'stopping');

      const normalizeText = (value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

      /** 胶囊里的头像名额：先给运行中，其次已完成，再按创建时间新→旧；展示时已完成的在左。 */
      function pickAvatars(children) {
        const rank = (agent) => (agent.running ? 0 : agent.state === 'done' ? 1 : 2);
        return children
          .map((agent, index) => ({ agent, index }))
          .sort((left, right) => rank(left.agent) - rank(right.agent) || right.agent.createdAt - left.agent.createdAt || left.index - right.index)
          .slice(0, MAX_AVATARS)
          .map((item) => item.agent)
          .sort((left, right) => Number(left.running) - Number(right.running));
      }

      // ------------------------------------------------------------------
      // 本轮账本与活动胶囊的三态
      // ------------------------------------------------------------------

      /** ZCode ConversationBottomDockTransition 的退场时长：旧胶囊退完，新胶囊才进场。 */
      const DOCK_EXIT_MS = 180;

      const agentKey = (agent) => 'agent:' + agent.id;
      const jobKey = (job) => 'job:' + String(job.id);
      const runKey = (index) => 'wf:' + index;

      /**
       * 每个会话一本「本轮账本」，跨 dock 重挂（切走再切回会话）保留，页面刷新即清空。
       * 记下本轮用到的子智能体 / 后台任务 / 工作流；下一次发送（空闲 → 运行）时清零
       * ——对应 ZCode 的「已结束摘要保留到下次成功发送边界」。
       */
      const TURN_LEDGER = typeof Map === 'function' ? new Map() : null;

      function ledgerOf(sessionId) {
        let ledger = TURN_LEDGER ? TURN_LEDGER.get(sessionId) : undefined;
        if (!ledger) {
          ledger = { ids: new Set(), lastIdleAt: 0, since: 0, wasRunning: undefined };
          if (TURN_LEDGER) TURN_LEDGER.set(sessionId, ledger);
        }
        return ledger;
      }

      /**
       * 渲染期只做单调的「记下在跑的东西」（幂等，重放安全）；清零放在提交之后，
       * 这样新一轮的第一个提交帧不会读到被清了一半的账本。
       */
      function useTurnLedger(sessionId, sessionRunning, agents, jobs, runs) {
        const ledger = ledgerOf(sessionId);
        const record = () => {
          for (const agent of agents) if (agent.running) ledger.ids.add(agentKey(agent));
          for (const job of jobs) ledger.ids.add(jobKey(job));
          runs.forEach((run, index) => {
            if (run.status === 'running') ledger.ids.add(runKey(index));
          });
          // 起跑后两帧之间就跑完的极短子智能体：按创建时间补记（只在亲眼看到回合起点时启用）。
          if (ledger.since > 0) {
            for (const agent of agents) if (agent.createdAt >= ledger.since) ledger.ids.add(agentKey(agent));
          }
        };
        record();
        ledger.lastIdleAt = sessionRunning ? ledger.lastIdleAt : Date.now();
        useEffect(() => {
          const was = ledger.wasRunning;
          ledger.wasRunning = sessionRunning;
          if (sessionRunning && was === false) {
            ledger.ids.clear();
            ledger.since = ledger.lastIdleAt || Date.now();
            // 清账后立刻把此刻在跑的记回来：新账本在同一个提交帧里就是完整的，不用等下一次重渲染。
            record();
          }
          // 依赖只有账本与回合状态：record 闭包随每次渲染更新，只在回合边界变化时重跑。
        }, [ledger, sessionRunning]);
        return ledger;
      }

      const JOB_RESULT = { completed: 'completed', killed: 'stopped', failed: 'failed' };
      const WORKFLOW_RESULT = { completed: 'completed', cancelled: 'stopped', failed: 'failed', interrupted: 'stopped' };

      /**
       * 活动胶囊该画哪一态（ZCode ConversationStatusPanel 的 activities / endedActivities 模型）：
       * - live    有在跑的子智能体 / 后台任务 / 工作流；
       * - summary 回合已结束，且本轮用过子智能体 / 后台任务 / 工作流 →「已完成 N」总结。
       *           子智能体全停、回合还没收尾的空档什么都不画——总结等本轮会话完成才出现；
       * - none    本轮没有任何活动。
       * 运行中的命令（根工具调用）既不点亮胶囊也不进总结：胶囊会出会退，每跑一条命令就
       * 弹上来再沉下去，整个回合都在闪；命令留在命令目录里，胶囊在时从浮层进。
       * 标签与计数沿用 ZCode 的 activityResult / activityCount 口径。
       */
      function deriveActivity({ agents, liveJobs, settledJobs, workflowRuns, sessionRunning, ledger }) {
        const running = agents.filter((agent) => agent.running);
        const activeRuns = workflowRuns.filter((run) => run.status === 'running');
        const liveCount = running.length + liveJobs.length + activeRuns.length;
        const known = (key) => ledger.ids.has(key);
        const endedAgents = agents.filter((agent) => !agent.running && agent.state !== 'idle' && known(agentKey(agent)));
        const endedJobs = settledJobs.filter((job) => known(jobKey(job)));
        const endedRuns = workflowRuns.filter((run, index) => run.status !== 'running' && known(runKey(index)));
        const results = [
          // 子智能体只有「正常收尾 / 没正常收尾」两种事实，归到 completed / stopped。
          ...endedAgents.map((agent) => (agent.state === 'done' ? 'completed' : 'stopped')),
          ...endedJobs.map((job) => JOB_RESULT[job.status] ?? 'completed'),
          ...endedRuns.map((run) => WORKFLOW_RESULT[run.status] ?? 'completed'),
        ];
        const failedCount = results.filter((result) => result === 'failed').length;
        const completedCount = results.filter((result) => result === 'completed').length;
        const turn = { endedAgents, endedJobs, endedRuns, failedCount, completedCount };
        if (liveCount > 0) return { mode: 'live', label: 'activity.running', count: liveCount, avatars: running, ...turn };
        if (sessionRunning || results.length === 0) return { mode: 'none', label: null, count: 0, avatars: EMPTY, ...turn };
        // 有失败就是失败；一个成功都没有、又有被停掉的才算已停止；其余已完成。
        const result = failedCount > 0 ? 'failed' : completedCount === 0 ? 'stopped' : 'completed';
        // 计数沿用 ZCode 的「失败数优先、否则成功数」；只有被停掉的项时数停止项，不显示 0。
        return { mode: 'summary', label: 'activity.' + result, count: failedCount || completedCount || results.length, avatars: pickAvatars(endedAgents), ...turn };
      }

      function sessionIsRunning(statuses, sessionId) {
        let running;
        try {
          running = statuses && typeof statuses.get === 'function' ? statuses.get(sessionId)?.running : undefined;
        } catch (error) {
          running = undefined;
        }
        return running === true;
      }

      function reducedMotion() {
        return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      }

      /**
       * 出场 / 退场编排（ZCode AnimatePresence mode="sync" 的最小等价）：
       * `target` 是此刻该显示的 key（null = 什么都不显示）。key 变化时旧内容先播退场，
       * 退场结束新内容再播入场——两者不同帧出现，行高不跳；从空到有直接进场。
       * `build(key)` 给出该 key 的属性；退场期间沿用最后一帧好内容的属性（只把 `open` 关掉，
       * 浮层没有锚点可依），且整块 inert（不可点、读屏忽略）。
       */
      function Presence({ target, exitMs, component, build }) {
        const [view, setView] = useState(() => ({ key: target, phase: target === null ? 'idle' : 'enter' }));
        const latest = useRef(target);
        latest.current = target;
        const frozen = useRef(null);
        // 只在「它还是当前目标、且不在退场」时刷新内容：目标已经变走的那一帧不能再用新数据
        // 画旧胶囊（否则会先闪一帧「活跃中 0」再沉下去），退场放的永远是最后一帧好内容。
        if (target === view.key && view.phase !== 'exit') frozen.current = build(view.key);
        useEffect(() => {
          if (target === view.key) {
            // 退场途中目标又变回来：撤销退场。
            if (view.phase === 'exit') setView({ key: view.key, phase: 'idle' });
            return undefined;
          }
          if (view.key === null) {
            setView({ key: target, phase: target === null ? 'idle' : 'enter' });
            return undefined;
          }
          if (view.phase !== 'exit') {
            setView({ key: view.key, phase: 'exit' });
            return undefined;
          }
          const wait = reducedMotion() ? 0 : exitMs;
          const timer = setTimeout(() => {
            setView({ key: latest.current, phase: latest.current === null ? 'idle' : 'enter' });
          }, wait);
          return () => clearTimeout(timer);
        }, [target, view.key, view.phase, exitMs]);
        if (view.key === null) return null;
        const phase = view.phase;
        const exiting = phase === 'exit' || target !== view.key;
        return h(
          'div',
          {
            className: cls('dsc-capsule-wrap dsc-presence'),
            'data-phase': phase,
            'data-presence': view.key,
            inert: phase === 'exit' ? '' : undefined,
            'aria-hidden': phase === 'exit' ? 'true' : undefined,
          },
          h(component, { key: view.key, ...frozen.current, open: exiting ? false : frozen.current?.open }),
        );
      }

      // ------------------------------------------------------------------
      // 选择器（保持引用稳定，避免对话流式更新时无谓重渲染）
      // ------------------------------------------------------------------

      const selectProjections = (state) => state?.projectionsBySession;
      const selectById = (state) => state?.byId;
      const selectSelf = (value) => value;
      const runCache = typeof WeakMap === 'function' ? new WeakMap() : null;

      /** 对话快照里的 workflow-run 节点（ui-workflow-run 折叠出的运行记录）。按快照身份缓存。 */
      function selectWorkflowRuns(value) {
        let chat;
        try {
          chat = value?.views?.get?.('chat');
        } catch (error) {
          chat = undefined;
        }
        if (!chat || typeof chat !== 'object') return EMPTY;
        const cached = runCache?.get(chat);
        if (cached) return cached;
        const order = Array.isArray(chat.order) ? chat.order : EMPTY;
        const nodes = chat.nodes;
        let runs = EMPTY;
        if (nodes && typeof nodes.get === 'function') {
          for (const key of order) {
            const node = nodes.get(key);
            if (node?.kind === 'workflow-run' && node.data) {
              if (runs === EMPTY) runs = [];
              runs.push(node.data);
            }
          }
        }
        runCache?.set(chat, runs);
        return runs;
      }

      const toolCache = typeof WeakMap === 'function' ? new WeakMap() : null;

      /** 根工具调用的展示行：{ id, name, running, detail }。容错读取，形状不稳就降级为空。 */
      function toolRowOf(key, root) {
        if (!root || typeof root !== 'object') return null;
        const running = root.kind !== 'tool-result';
        const call = root.call && typeof root.call === 'object' ? root.call : root;
        const name = typeof call.name === 'string' && call.name !== '' ? call.name : 'tool';
        let raw = typeof call.argsRaw === 'string' ? call.argsRaw : (typeof call.arguments === 'string' ? call.arguments : '');
        let detail = '';
        if (raw !== '') {
          try {
            const parsed = JSON.parse(raw);
            if (typeof parsed === 'string') detail = parsed;
            else if (parsed && typeof parsed === 'object') {
              const hit = parsed.command ?? parsed.cmd ?? parsed.prompt ?? parsed.description ?? parsed.path ?? parsed.file_path ?? parsed.pattern ?? parsed.query;
              if (typeof hit === 'string') detail = hit;
              else if (parsed.arguments && typeof parsed.arguments === 'object') {
                const inner = parsed.arguments.command ?? parsed.arguments.prompt;
                if (typeof inner === 'string') detail = inner;
              }
            }
          } catch (error) {
            detail = raw;
          }
        }
        const command = detail.replace(/\s+/g, ' ').trim();
        // command 保留全文：任务名册里前台 shell 调用的任务 label 就是这条命令，用来把它从活动里剔除。
        return { id: String(key), name, running, detail: command.slice(0, 90), command };
      }

      /** 对话快照里的根工具调用（运行命令）：运行中 + 已完成的按时间顺序。按快照身份缓存。 */
      function selectToolRuns(value) {
        let chat;
        try {
          chat = value?.views?.get?.('chat');
        } catch (error) {
          chat = undefined;
        }
        if (!chat || typeof chat !== 'object') return EMPTY;
        const cached = toolCache?.get(chat);
        if (cached) return cached;
        const order = Array.isArray(chat.order) ? chat.order : EMPTY;
        const nodes = chat.nodes;
        let runs = EMPTY;
        if (nodes && typeof nodes.get === 'function') {
          for (const key of order) {
            const node = nodes.get(key);
            if (node?.kind !== 'tool-call' || !node.data?.root) continue;
            const row = toolRowOf(key, node.data.root);
            if (row !== null) {
              if (runs === EMPTY) runs = [];
              runs.push(row);
            }
          }
        }
        toolCache?.set(chat, runs);
        return runs;
      }

      const NOOP_SUBSCRIBE = () => () => {};

      /** 当前会话的后台任务行；jobs 服务缺席时恒为空数组（hook 调用顺序保持不变）。 */
      function useJobRows(service, sessionId) {
        const source = service?.state && typeof service.state.getSnapshot === 'function' ? service.state : null;
        // subscribe / getSnapshot 是依赖 `this` 的方法，必须包成闭包再交给 useSyncExternalStore；
        // 直接传方法引用会在调用时丢失 `this`（"Cannot read properties of undefined"）。
        const subscribe = useCallback((listener) => source.subscribe(listener), [source]);
        const getRows = useCallback(() => source.getSnapshot().rows[sessionId], [source, sessionId]);
        const rows = React.useSyncExternalStore(
          source ? subscribe : NOOP_SUBSCRIBE,
          source
            ? () => {
                try {
                  const list = getRows();
                  return Array.isArray(list) ? list : EMPTY;
                } catch (error) {
                  return EMPTY;
                }
              }
            : () => EMPTY,
        );
        useEffect(() => {
          if (service && typeof service.watchRows === 'function') return service.watchRows(sessionId);
          return undefined;
        }, [service, sessionId]);
        return rows;
      }

      /** 每秒走表，仅在 `active` 时运行。 */
      function useTicker(active) {
        const [now, setNow] = useState(() => Date.now());
        useEffect(() => {
          if (!active) return undefined;
          setNow(Date.now());
          const timer = setInterval(() => setNow(Date.now()), 1000);
          return () => clearInterval(timer);
        }, [active]);
        return now;
      }

      /** 置位后 `timeout` 毫秒自动复位的标记。 */
      function useTransientFlag(timeout) {
        const [on, setOn] = useState(false);
        useEffect(() => {
          if (!on) return undefined;
          const timer = setTimeout(() => setOn(false), timeout);
          return () => clearTimeout(timer);
        }, [on, timeout]);
        return [on, setOn];
      }

      // ------------------------------------------------------------------
      // 定位兜底：浏览器不支持 CSS 锚点定位时的最小 JS 实现
      // （测量锚点与面板矩形，跟随滚动 / 缩放，约束在视口内）。
      // ------------------------------------------------------------------

      function fallbackAnchoredPosition({ open, anchorRef, panelRef, enabled, freeze }) {
        const [position, setPosition] = useState(null);
        useLayoutEffect(() => {
          if (!open || !enabled) {
            setPosition(null);
            return undefined;
          }
          const place = () => {
            const anchor = anchorRef.current?.getBoundingClientRect();
            const panel = panelRef.current;
            if (!anchor || !panel) return;
            const margin = 12;
            const width = panel.offsetWidth;
            // 水平：面板中心对齐胶囊中心，再约束在视口内；垂直：底边悬在胶囊上方 8px。
            const idealLeft = anchor.left + anchor.width / 2 - width / 2;
            const left = Math.max(margin, Math.min(idealLeft, window.innerWidth - margin - width));
            const top = Math.max(margin, anchor.top - 8 - panel.offsetHeight);
            setPosition((current) => (current && current.left === left && current.top === top ? current : { left, top }));
          };
          place();
          // 位置冻结：开面板时定位一次就不再跟随——触发器文字长短、提交 busy、内容
          // 增删都不会挪动已打开的面板（用户反馈的「震」由此而来）。
          if (freeze) return undefined;
          // 内容增删（子代理完成、行数变化）会改面板宽度，头像增删会改胶囊宽度，
          // 都用 RO 重新落位。
          const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null;
          if (observer && panelRef.current) observer.observe(panelRef.current);
          if (observer && anchorRef.current) observer.observe(anchorRef.current);
          window.addEventListener('resize', place);
          window.addEventListener('scroll', place, true);
          return () => {
            if (observer) observer.disconnect();
            window.removeEventListener('resize', place);
            window.removeEventListener('scroll', place, true);
          };
        }, [open, enabled, anchorRef, panelRef, freeze]);
        return position;
      }

      // ------------------------------------------------------------------
      // 图标与头像
      // ------------------------------------------------------------------

      function svg(props, children) {
        return h('svg', { viewBox: '0 0 16 16', width: 16, height: 16, 'aria-hidden': true, focusable: false, ...props }, children);
      }

      const STROKE = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' };

      const ICON = {
        /** 清单（待办胶囊图标）。 */
        checks() {
          return svg({ ...STROKE }, [
            h('path', { key: 'a', d: 'M2.5 4.2l1.2 1.2 2.3-2.4' }),
            h('path', { key: 'b', d: 'M2.5 11.2l1.2 1.2 2.3-2.4' }),
            h('path', { key: 'c', d: 'M8.6 4.6h4.9' }),
            h('path', { key: 'd', d: 'M8.6 11.6h4.9' }),
          ]);
        },
        /** 圆圈对勾（待办全部完成）。 */
        done(props) {
          return svg({ ...STROKE, ...props }, [
            h('circle', { key: 'c', cx: 8, cy: 8, r: 6.1 }),
            h('path', { key: 'p', d: 'M5.2 8.1l1.9 1.9 3.7-3.9' }),
          ]);
        },
        /** 活动波形（只有后台任务、没有子智能体时的图标）。 */
        pulse() {
          return svg({ ...STROKE }, [h('path', { key: 'p', d: 'M1.8 8.4h2.9l1.7-4.4 2.6 8 1.9-4.2 1 1.2h2.3' })]);
        },
        /** 芯片（模型选择座位）。 */
        chip() {
          return svg({ ...STROKE }, [
            h('rect', { key: 'r', x: 4.4, y: 4.4, width: 7.2, height: 7.2, rx: 1.6 }),
            h('path', { key: 'pins', d: 'M6.3 1.8v2.6M9.7 1.8v2.6M6.3 11.6v2.6M9.7 11.6v2.6M1.8 6.3h2.6M1.8 9.7h2.6M11.6 6.3h2.6M11.6 9.7h2.6' }),
          ]);
        },
        /** 循环箭头（刷新页面）。 */
        refresh() {
          return svg({ ...STROKE }, [
            h('path', { key: 'arc', d: 'M13.3 8.2A5.3 5.3 0 1 1 11.4 4.2' }),
            h('path', { key: 'tip', d: 'M11.7 1.5l-.3 2.9 2.9.3' }),
          ]);
        },
        terminal() {
          return svg({ ...STROKE }, [
            h('rect', { key: 'r', x: 2, y: 3, width: 12, height: 10, rx: 2 }),
            h('path', { key: 'a', d: 'M4.8 6.4l2.1 1.7-2.1 1.7' }),
            h('path', { key: 'b', d: 'M8.6 10.2h2.7' }),
          ]);
        },
        workflow() {
          return svg({ ...STROKE }, [
            h('circle', { key: 'a', cx: 4, cy: 4, r: 2.1 }),
            h('circle', { key: 'b', cx: 4, cy: 12, r: 2.1 }),
            h('circle', { key: 'c', cx: 12, cy: 8, r: 2.1 }),
            h('path', { key: 'd', d: 'M5.8 5l4.4 2.2M5.8 11l4.4-2.2' }),
          ]);
        },
        chevronRight() {
          return svg({ ...STROKE }, [h('path', { key: 'p', d: 'M6 3.8L10.2 8 6 12.2' })]);
        },
        chevronLeft() {
          return svg({ ...STROKE }, [h('path', { key: 'p', d: 'M10 3.8L5.8 8 10 12.2' })]);
        },
        chevronDown() {
          return svg({ ...STROKE }, [h('path', { key: 'p', d: 'M3.8 6L8 10.2 12.2 6' })]);
        },
        stop() {
          return svg({ width: 12, height: 12 }, [h('rect', { key: 'r', x: 3, y: 3, width: 10, height: 10, rx: 2.5, fill: 'currentColor' })]);
        },
        dots() {
          return svg({ width: 12, height: 12, fill: 'currentColor' }, [4, 8, 12].map((cx) => h('circle', { key: cx, cx, cy: 8, r: 1.4 })));
        },
      };

      function todoGlyph(status) {
        if (status === 'completed') {
          return svg({}, [
            h('circle', { key: 'c', cx: 8, cy: 8, r: 6.6, fill: 'currentColor' }),
            h('path', {
              key: 'p',
              d: 'M4.9 8.2l2 2 3.2-3.4',
              fill: 'none',
              stroke: 'var(--dsw-alias-label-on-accent,#fff)',
              strokeWidth: 1.5,
              strokeLinecap: 'round',
              strokeLinejoin: 'round',
            }),
          ]);
        }
        // 进行中：宿主同款的旋转弧线（业务蓝），比原来的实心三角柔和；
        // prefers-reduced-motion 下退化为静态圆弧（见 .dsc-todo-spin 规则）。
        if (status === 'in_progress') {
          return svg({ className: 'dsc-todo-spin' }, [
            h('circle', { key: 'track', cx: 8, cy: 8, r: 5.4, fill: 'none', stroke: 'currentColor', strokeOpacity: 0.25, strokeWidth: 2 }),
            h('path', {
              key: 'arc',
              d: 'M8 2.6a5.4 5.4 0 0 1 5.4 5.4',
              fill: 'none',
              stroke: 'var(--dsw-alias-state-business-primary)',
              strokeWidth: 2,
              strokeLinecap: 'round',
            }),
          ]);
        }
        return svg({}, [h('circle', { key: 'c', cx: 8, cy: 8, r: 4.4, fill: 'none', stroke: 'currentColor', strokeWidth: 1.4 })]);
      }

      function statusGlyph(status) {
        const className = status === 'completed' ? 'dsc-glyph dsc-glyph--success' : status === 'in_progress' ? 'dsc-glyph dsc-glyph--strong dsc-glyph--spin' : 'dsc-glyph';
        return h('span', { className }, todoGlyph(status));
      }

      // 九色板沿用 ZCode 的子智能体头像配色；按名字散列取色，同名恒同色。
      const FACE_COLORS = ['#54B9A6', '#F19D38', '#6464EF', '#885CF5', '#3C82F6', '#ED712E', '#EB4699', '#5BC67A', '#EA4045'];

      function nameHash(name) {
        let hash = 0;
        for (const char of String(name ?? '')) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
        return hash;
      }

      /**
       * 头像取色键：必须用每个子智能体**独有**的键（子会话 id），不能用目录里的通用
       * label——DSH 给每个子代理的 label 都是同一个通用名，用它散列会让所有头像挤进
       * 同一种颜色。缺失 id 时退回标题，再退回显示名。
       */
      function agentColorKey(agent) {
        return (agent && (agent.id || agent.title || agent.label)) || '';
      }

      // ------------------------------------------------------------------
      // 瓦片脸（ZCode WorkflowAgentFace + workflow-face-motion 移植）
      // 状态定义基础表情；随机动作只改 SVG 的 data 属性与 CSS 变量，不走 React 重渲染。
      //   scanning 运行中：眨眼 → 左右巡视 → 偶尔换表情（focused / confused，至少隔两轮基础动作）
      //   waiting  等待中：三点波浪
      // 完成 / 结束态带徽标，原版里 motionPaused 静止，这里同样只保留基础表情。
      // ------------------------------------------------------------------

      const FACE_BASE = { waiting: 'dots', scanning: 'pill' };
      const FACE_SPECIAL = { waiting: [], scanning: ['focused', 'confused'] };

      /** 一张脸同一时刻只有一个待执行计时器（原版注释：DOM 动作不触发整个工作流的 React 重渲染）。 */
      function startFaceMotion(face, state) {
        const media = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : undefined;
        let timer;
        let visible = true;
        let rounds = 0;
        let lookingLeft = false;
        let previous;
        const random = (min, max) => min + Math.random() * (max - min);
        const later = (delay, action) => {
          timer = setTimeout(action, delay);
        };
        const motion = (value) => {
          face.dataset.motion = value;
        };
        const base = () => {
          face.dataset.expression = FACE_BASE[state];
          motion('idle');
          face.style.setProperty('--dsc-face-x', '0px');
          face.style.setProperty('--dsc-face-y', '0px');
        };
        const pause = () => {
          motion('idle');
          later(state === 'waiting' ? random(1500, 3000) : random(1000, 2000), cycle);
        };
        // 闭眼时换轮廓，避免从圆眼直接跳到斜切眼；返回基础表情也使用同样的过渡。
        const morph = (expression, next) => {
          motion('morph');
          later(80, () => {
            face.dataset.expression = expression;
            later(100, () => {
              motion('idle');
              next();
            });
          });
        };
        const maybeExpression = () => {
          rounds += 1;
          if (rounds < 2 || Math.random() >= 0.45) {
            pause();
            return;
          }
          const choices = FACE_SPECIAL[state].filter((item) => item !== previous);
          // 只有一种偶发表情的结果态也要经过两轮基础动作，不能连续换脸。
          const pool = choices.length ? choices : FACE_SPECIAL[state];
          const expression = pool[Math.floor(Math.random() * pool.length)];
          previous = expression;
          rounds = 0;
          const hold = expression === 'confused' ? random(2200, 3800) : random(800, 1800);
          morph(expression, () => later(hold, () => morph(FACE_BASE[state], pause)));
        };
        const glance = () => {
          motion('glance');
          // 平移要换到脸的另一侧；旧的 ±0.65 微移只像眼睛抖动，看不出左右驻留。
          lookingLeft = !lookingLeft;
          face.style.setProperty('--dsc-face-x', lookingLeft ? '-4px' : '0px');
          later(360, maybeExpression);
        };
        function cycle() {
          if (state === 'waiting') {
            motion('dots-wave');
            later(900, pause);
            return;
          }
          const blinks = Math.random() < 0.5 ? 2 : 3;
          const duration = random(200, 260);
          face.style.setProperty('--dsc-face-blinks', String(blinks));
          face.style.setProperty('--dsc-face-blink-time', duration + 'ms');
          motion('blink');
          later(duration * blinks, glance);
        }
        const restart = () => {
          clearTimeout(timer);
          timer = undefined;
          rounds = 0;
          lookingLeft = false;
          base();
          if (!document.hidden && !media?.matches && visible) later(random(1200, 2800), cycle);
        };
        const observer = typeof IntersectionObserver === 'undefined'
          ? undefined
          : new IntersectionObserver((entries) => {
              const next = entries[0]?.isIntersecting ?? true;
              if (next !== visible) {
                visible = next;
                restart();
              }
            });
        observer?.observe(face);
        document.addEventListener('visibilitychange', restart);
        media?.addEventListener?.('change', restart);
        restart();
        return () => {
          clearTimeout(timer);
          observer?.disconnect();
          document.removeEventListener('visibilitychange', restart);
          media?.removeEventListener?.('change', restart);
          base();
        };
      }

      /** 七套眼睛里当前表情那一套由 CSS 显示（.dsc-face [data-eye-expression]{display:none}）。 */
      const FACE_EYES = {
        dots: [5, 10, 15].map((cx) => h('circle', { key: cx, cx, cy: 10, r: 1.5 })),
        pill: [7, 13].map((x) => h('rect', { key: x, x, y: 6, width: 4, height: 6, rx: 2 })),
        happy: [7, 13].map((x) => h('path', { key: x, transform: `translate(${x} 0)`, d: 'M0 11 V8 A2 2 0 0 1 4 8 V11 Z' })),
        focused: [7, 13].map((x, index) => h('path', {
          key: x,
          transform: `translate(${x} 0)`,
          d: index === 0 ? 'M0 6 L4 8 V10 A2 2 0 0 1 0 10 Z' : 'M0 8 L4 6 V10 A2 2 0 0 1 0 10 Z',
        })),
        confused: [7, 13].map((x, index) => {
          const short = index === 1;
          return h('rect', { key: x, x, y: short ? 8 : 6, width: 4, height: short ? 4 : 6, rx: 2 });
        }),
      };

      /**
       * 子智能体头像：圆角方块加两只眼，状态决定表情与徽标。
       * `state`: running（竖长眼，scanning 动作）| done（happy 眼 + 对勾徽标）| ended（方块徽标）| idle（三点，等待波浪）。
       * `mono` 画中性灰的「集合」图标（静止）。
       */
      function Face({ name, state = 'idle', size = 16, mono }) {
        const ref = useRef(null);
        const hash = nameHash(name);
        const body = mono ? 'var(--dsw-alias-label-tertiary)' : FACE_COLORS[hash % FACE_COLORS.length];
        const ink = mono ? 'var(--dsw-specific-menu)' : 'var(--dsc-face-eye)';
        const waiting = mono || state === 'idle';
        const expression = waiting ? 'dots' : state === 'done' ? 'happy' : 'pill';
        const motionState = !mono && state === 'running' ? 'scanning' : !mono && state === 'idle' ? 'waiting' : null;
        useEffect(() => {
          const face = ref.current;
          if (!face) return undefined;
          if (!motionState) {
            // 旧动画的 cleanup 会写回旧表情（它在 React 提交之后才跑）：静止态必须在
            // 清理之后恢复当前结果，否则跑完的脸会带着运行中的 pill 眼配一个对勾。
            face.dataset.expression = expression;
            face.dataset.motion = 'idle';
            face.style.removeProperty('--dsc-face-x');
            face.style.removeProperty('--dsc-face-y');
            return undefined;
          }
          return startFaceMotion(face, motionState);
        }, [motionState, expression]);
        return svg(
          {
            ref,
            viewBox: '0 0 20 20',
            className: 'dsc-face',
            'data-state': waiting ? 'idle' : state,
            'data-expression': expression,
            'data-motion': 'idle',
            width: size,
            height: size,
            style: { color: body },
          },
          [
            // 描边复用本体路径：先画线再填充，保留 1px 外沿（堆叠时头像之间不糊在一起）。
            h('rect', {
              key: 'body',
              className: 'dsc-face-body',
              fill: body,
              x: 0,
              y: 0,
              width: 20,
              height: 20,
              rx: 7,
              stroke: 'var(--dsc-face-ring)',
              strokeWidth: 2,
              paintOrder: 'stroke fill',
            }),
            h('g', { key: 'eyes', className: 'dsc-face-eyes', fill: ink }, h('g', { key: 'bounce', className: 'dsc-face-bounce' }, [
              h('g', { key: 'lids', className: 'dsc-face-lids' }, Object.keys(FACE_EYES).map((item) => h('g', { key: item, 'data-eye-expression': item }, FACE_EYES[item]))),
              // 闭眼单独画横胶囊，避免纵向缩放把端部圆角压成细线。
              h('g', { key: 'closed', className: 'dsc-face-closed' }, [7, 13].map((x) => h('rect', { key: x, x, y: 8, width: 4, height: 2, rx: 1 }))),
            ])),
            state === 'done' || state === 'ended'
              ? h('g', { key: 'badge', fill: 'none' }, [
                  // 徽标整体画在 viewBox 之内（圆心 5,15 半径 5）——overflow:visible 的脸
                  // 曾经把徽标圆戳出方形 2.5 单位，在胶囊头像堆里压到左缘圆角上（穿模）。
                  h('circle', { key: 'halo', cx: 5, cy: 15, r: 5, fill: 'var(--dsc-face-ring)' }),
                  h('circle', {
                    key: 'disc',
                    cx: 5,
                    cy: 15,
                    r: 5,
                    fill: state === 'done' ? 'var(--dsw-alias-state-success-primary)' : 'var(--dsw-alias-label-tertiary)',
                    stroke: 'var(--dsc-face-ring)',
                    strokeWidth: 1.5,
                  }),
                  state === 'done'
                    ? h('path', {
                        key: 'check',
                        d: 'M2.6 15.2l1.5 1.5 3-3.1',
                        stroke: 'var(--dsw-alias-label-on-accent,#fff)',
                        strokeWidth: 1.5,
                        strokeLinecap: 'round',
                        strokeLinejoin: 'round',
                      })
                    : h('rect', { key: 'square', x: 3.2, y: 13.2, width: 3.6, height: 3.6, rx: 0.6, fill: 'var(--dsw-specific-menu)' }),
                ])
              : null,
          ],
        );
      }

      function AvatarStack({ agents }) {
        return h(
          'span',
          { className: 'dsc-capsule-icon dsc-stack', 'aria-hidden': true },
          agents.map((agent, index) =>
            h('span', { key: agent.id, className: 'dsc-stack-slot', style: { zIndex: index + 1 } }, h(Face, { name: agentColorKey(agent), state: agent.state, size: 16 })),
          ),
        );
      }

      // ------------------------------------------------------------------
      // 浮层与胶囊
      // ------------------------------------------------------------------

      /**
       * 浮层：portal 到 body。开面板的瞬间定位一次并**永久冻结**（位置和宽度在打开
       * 期间都不再跟随触发器/内容变化）——换模型、提交 busy 都不会让已打开的面板
       * 挪动一像素；用户外点或 Escape 关闭。Escape 在这里被吃掉，不会成为
       * 「Esc Esc 停止」序列的第一击。
       */
      function Popover({ open, anchorRef, onClose, label, wide, children }) {
        const panelRef = useRef(null);
        // 打开期间冻结面板宽度：内容变化不再改变盒子宽度。
        const [pinnedWidth, setPinnedWidth] = useState(null);
        useLayoutEffect(() => {
          if (!open) {
            setPinnedWidth(null);
            return undefined;
          }
          const raf = requestAnimationFrame(() => {
            const panel = panelRef.current;
            if (panel && panel.offsetWidth > 0) setPinnedWidth(panel.offsetWidth);
          });
          return () => cancelAnimationFrame(raf);
        }, [open]);
        const position = fallbackAnchoredPosition({ open, anchorRef, panelRef, enabled: open, freeze: true });
        useEffect(() => {
          if (!open) return undefined;
          const onKey = (event) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            onClose();
          };
          const onPointer = (event) => {
            if (event.target instanceof Node && !anchorRef.current?.contains(event.target) && !panelRef.current?.contains(event.target)) onClose();
          };
          document.addEventListener('keydown', onKey);
          document.addEventListener('pointerdown', onPointer, true);
          return () => {
            document.removeEventListener('keydown', onKey);
            document.removeEventListener('pointerdown', onPointer, true);
          };
        }, [open, onClose, anchorRef]);
        if (!open) return null;
        // 位置冻结：left/top 用开面板时算好的值，显式清掉 CSS 里的 bottom/translate/anchor。
        const style = { ...(position || { visibility: 'hidden', left: 0, top: 0 }), bottom: 'auto', translate: 'none' };
        if (pinnedWidth !== null) style.width = pinnedWidth + 'px';
        return ReactDOM.createPortal(
          h('div', { ref: panelRef, className: cls('dsc-popover', wide && 'dsc-popover--wide'), role: 'dialog', 'aria-label': label, 'data-window-drag-exclude': '', style }, children),
          document.body,
        );
      }

      function Capsule({ anchorRef, open, onToggle, label, title, icon, text, count, anchorName, ...rest }) {
        return h(
          'button',
          {
            ...rest,
            ref: anchorRef,
            type: 'button',
            className: 'dsc-capsule',
            'aria-expanded': open,
            'aria-haspopup': 'dialog',
            'aria-label': label,
            title,
            onClick: onToggle,
            style: { '--dsc-anchor': anchorName },
          },
          h('span', { key: 'icon', className: 'dsc-capsule-icon' }, icon),
          h('span', { key: 'label', className: 'dsc-capsule-label' }, text),
          count !== undefined && count !== null ? h('span', { key: 'count', className: 'dsc-capsule-count' }, count) : null,
        );
      }

      // ------------------------------------------------------------------
      // 待办胶囊
      // ------------------------------------------------------------------

      function TodoList({ todos, t }) {
        const listRef = useRef(null);
        // 打开时把「进行中」那一项滚到浮层中部。
        useLayoutEffect(() => {
          const list = listRef.current;
          const panel = list?.closest('.dsc-popover');
          const current = list?.querySelector('[data-status="in_progress"]');
          if (!panel || !current) return;
          const offset = current.getBoundingClientRect().top - panel.getBoundingClientRect().top + panel.scrollTop;
          panel.scrollTop = Math.max(0, offset - panel.clientHeight / 2 + current.clientHeight / 2);
        }, []);
        return h(
          'ul',
          { ref: listRef, className: 'dsc-list', role: 'list' },
          todos.length === 0
            ? h('li', { key: 'empty', className: 'dsc-empty' }, t('todo.empty'))
            : todos.map((item, index) =>
            h(
              'li',
              { key: index + ':' + item.content, className: 'dsc-item dsc-todo-item', 'data-status': item.status },
              statusGlyph(item.status),
              h('span', { className: 'dsc-todo-text', title: item.content }, item.content),
            ),
          ),
        );
      }

      function TodoCapsule({ todos, open, onToggle, onClose, t }) {
        const anchorRef = useRef(null);
        const summary = useMemo(() => todoSummary(todos), [todos]);
        const label = t('todo.' + summary.status);
        const counter = summary.completed + '/' + summary.total;
        return h(
          'div',
          { className: 'dsc-capsule-wrap' },
          h(Capsule, {
            anchorRef,
            open,
            onToggle,
            label: t('todo.title') + '：' + label + ' ' + counter,
            title: t('todo.title'),
            icon: summary.status === 'completed' ? ICON.done({ style: { color: 'var(--dsw-alias-state-success-primary)' } }) : ICON.checks(),
            text: label,
            count: counter,
            anchorName: '--dsc-anchor-todo',
          }),
          h(Popover, { open, anchorRef, onClose, label: t('todo.title'), anchorName: '--dsc-anchor-todo' }, h(TodoList, { todos, t })),
        );
      }

      // ------------------------------------------------------------------
      // 智能体胶囊：行、目录、工作流
      // ------------------------------------------------------------------

      function modeLabel(agent, t) {
        if (agent.external) return t('mode.external');
        if (agent.mode === 'one-shot') return t('mode.one-shot');
        if (agent.mode === 'continuable') return t('mode.continuable');
        return t('mode.unknown');
      }

      function stateLabel(agent, t) {
        if (agent.running) return t('agent.running');
        if (agent.state === 'done') return t('agent.done');
        if (agent.state === 'ended') return t('agent.ended');
        return t('agent.idle');
      }

      /**
       * 停止按钮。子智能体一击即停（与 ZCode 一致）；后台任务两击确认
       * （误停会丢掉整段输出，与 DSH 自带任务列表的保护一致）。
       */
      function StopButton({ armed, busy, label, confirmLabel, onStop }) {
        return h(
          'button',
          { type: 'button', className: 'dsc-stop', 'data-armed': armed ? '' : undefined, disabled: busy, 'aria-busy': busy, 'aria-label': label, title: armed ? confirmLabel : label, onClick: onStop },
          h('span', null, ICON.stop()),
          busy ? '…' : armed ? confirmLabel : label,
        );
      }

      /**
       * 调用一次停止并汇报结果；失败时短暂提示。
       * 请求成功后按钮保持「停止中」：目标确实停下（`settled`）时复位，最多等 `STOP_WAIT_MS`。
       */
      function useStopAction(stop, failedFlag, settled) {
        const [busy, setBusy] = useState(false);
        const [failed, setFailed] = failedFlag;
        const inFlight = useRef(false);
        const timer = useRef(undefined);
        useEffect(() => {
          if (settled) setBusy(false);
          return undefined;
        }, [settled]);
        useEffect(
          () => () => {
            clearTimeout(timer.current);
          },
          [],
        );
        const run = async (...args) => {
          if (inFlight.current) return;
          inFlight.current = true;
          setBusy(true);
          setFailed(false);
          let ok = false;
          try {
            ok = Boolean(await stop(...args));
          } catch (error) {
            ok = false;
          }
          inFlight.current = false;
          if (ok) {
            clearTimeout(timer.current);
            timer.current = setTimeout(() => setBusy(false), STOP_WAIT_MS);
            return;
          }
          setBusy(false);
          setFailed(true);
        };
        return [busy, failed, run];
      }

      function AgentRow({ agent, now, onOpen, onStop, t }) {
        const failedFlag = useTransientFlag(FEEDBACK_MS);
        const [stopping, failed, runStop] = useStopAction(
          async (id) => {
            const result = await onStop(id);
            return Boolean(result && result.ok !== false);
          },
          failedFlag,
          !agent.running,
        );
        const canStop = agent.running && !agent.external && typeof onStop === 'function';
        const canOpen = !agent.external && typeof onOpen === 'function';
        const elapsed = elapsedOf(agent.timing, agent.running, now);
        const detail = agent.title && agent.title !== agent.label ? agent.title : undefined;
        const sub = [detail, modeLabel(agent, t), stateLabel(agent, t), elapsed === undefined ? null : formatDuration(elapsed, t)].filter(Boolean).join(' · ');
        return h(
          'li',
          { className: cls('dsc-item', canOpen && 'dsc-item--clickable'), 'data-state': agent.state },
          canOpen ? h('button', { key: 'hit', type: 'button', className: 'dsc-item-hit', 'aria-label': t('agent.open') + '：' + agent.label, onClick: () => onOpen(agent) }) : null,
          h('span', { key: 'face', className: 'dsc-glyph' }, h(Face, { name: agentColorKey(agent), state: agent.state, size: 16 })),
            h(
              'span',
              { key: 'main', className: 'dsc-main' },
              h('span', { className: 'dsc-title', title: agent.label }, agent.label),
              h('span', { className: cls('dsc-sub', failed && 'dsc-sub--error'), title: sub }, failed ? t('agent.stopFailed') : sub),
            ),
          canStop ? h(StopButton, { key: 'stop', armed: false, busy: stopping, label: t('agent.stop'), confirmLabel: t('agent.stop'), onStop: () => runStop(agent.id) }) : null,
        );
      }

      function JobRow({ job, sessionId, service, now, t }) {
        const armedFlag = useTransientFlag(FEEDBACK_MS);
        const failedFlag = useTransientFlag(FEEDBACK_MS);
        const [armed, setArmed] = armedFlag;
        const live = isLiveJob(job);
        const [stopping, failed, runStop] = useStopAction(
          async () => {
            const result = await service.kill(sessionId, String(job.id));
            return typeof result === 'object' && result !== null ? result.ok !== false : Boolean(result);
          },
          failedFlag,
          !live,
        );
        const elapsed = live ? now - job.startedAt : (job.finishedAt ?? job.startedAt) - job.startedAt;
        const sub = [job.kind, job.progress ?? job.detail, formatDuration(elapsed, t)].filter(Boolean).join(' · ');
        const canKill = job.status === 'running' && typeof service.kill === 'function';
        const handleStop = () => {
          if (stopping) return;
          if (!armed) {
            setArmed(true);
            return;
          }
          setArmed(false);
          runStop();
        };
        return h(
          'li',
          { className: 'dsc-item', 'data-state': job.status },
          h('span', { key: 'icon', className: 'dsc-glyph' }, ICON.terminal()),
          h(
            'span',
            { key: 'main', className: 'dsc-main' },
            h('span', { className: 'dsc-title', title: job.label }, job.label),
            h('span', { className: cls('dsc-sub', failed && 'dsc-sub--error'), title: sub }, failed ? t('job.stopFailed') : sub),
          ),
          canKill ? h(StopButton, { key: 'stop', armed, busy: stopping, label: t('job.stop'), confirmLabel: t('job.confirmStop'), onStop: handleStop }) : null,
        );
      }

      // ------------------------------------------------------------------
      // 模型选择座位：替换 composer 自带的「选择模型」条目。
      // 数据与动作复用宿主 modelDirectories 服务（与 /model 弹窗共享同一份
      // 会话目录状态），UI 按 ZCode 双栏风格：左 provider 列、右模型列
      // （视觉徽标 + 搜索），底部推理等级分档。选中即调 directory.select。
      // ------------------------------------------------------------------

      const EMPTY_DIRECTORY = { current: null, groups: [], failures: [], status: 'idle', pending: null, error: null };
      // 诊断（模型座位接管失败排查用）：账本状态直接显示在 dock 行，UIA 可读。
      const SEAT_DEBUG = { state: 'idle', detail: '', ledger: '' };

      /** 目录的 provider 排序：账号最前、官方次之，其余保持目录顺序（与宿主一致）。 */
      function orderProviders(groups) {
        const rank = (id) => (id === 'deepseek-account' ? 0 : id === 'deepseek-official' ? 1 : 2);
        return groups.slice().sort((left, right) => rank(left.id) - rank(right.id));
      }

      /** 徽标文案：宿主 resolveText 优先，退回原文 / zh / en。 */
      function badgeText(resolveText, text) {
        if (typeof resolveText === 'function') {
          try {
            const out = resolveText(text);
            if (typeof out === 'string' && out !== '') return out;
          } catch (error) {
            /* fall through */
          }
        }
        if (typeof text === 'string') return text;
        if (text && typeof text === 'object') return text.zh ?? text.en ?? Object.values(text)[0] ?? '';
        return '';
      }

      /** 模型切换 Toast（ZCode model-switch-toast 规格：顶部居中，3s 自动消失）。 */
      function SwitchToast({ text, onDone }) {
        useEffect(() => {
          const timer = setTimeout(onDone, 3000);
          return () => clearTimeout(timer);
        }, [onDone]);
        return ReactDOM.createPortal(
          h('div', { className: 'dsc-switchtoast', role: 'status' }, text),
          document.body,
        );
      }

      function ModelSeat({ locked, available, seatFailed, directory, load, select, resolveText, t, renderSlot, useProjection, onTeamToggle }) {
        // 目录解析失败时显式抛错 → 条目弃用 → 内置选择器接管（渲染 null 会把座位顶没）。
        if (seatFailed) throw new Error('model directory unavailable - yielding seat to the built-in picker');
        const state = useSyncExternalStore(
          directory ? (listener) => directory.subscribe(listener) : () => () => {},
          directory ? () => directory.getSnapshot() : () => EMPTY_DIRECTORY,
        );
        const teamMode = typeof useProjection === 'function' ? useProjection('agentTeam') : undefined;
        const teamEnabled = teamMode && typeof teamMode === 'object' ? teamMode.enabled === true : undefined;
        const [teamPending, setTeamPending] = useState(false);
        const [open, setOpen] = useState(false);
        const [providerId, setProviderId] = useState(null);
        const [errorText, setErrorText] = useState(null);
        // 拖动滑杆时的乐观档位：onChange 只改本地视觉（滑块跟手），
        // pointerup/keyup 提交；1.5s 未被快照确认自动回弹，关面板复位。
        const [pendingEffort, setPendingEffort] = useState(null);
        const pendingTimer = useRef(null);
        // 模型切换 Toast（ZCode model-switch-toast）：会话完成模型切换后顶部居中提示。
        const [switchToast, setSwitchToast] = useState(null);
        const lastModelLabel = useRef(null);
        const anchorRef = useRef(null);
        useEffect(() => () => {}, []);
        // 面板内的错误常驻：出现后稳定占位（高度不再跳动），直到下一次成功提交或关面板才消失。
        const showError = (text) => {
          setErrorText(text);
        };
        const close = () => {
          setOpen(false);
        };

        const current = state.current;
        let currentModel;
        for (const group of state.groups) {
          const hit = current !== null ? group.models.find((model) => group.id === current.provider && model.id === current.model) : undefined;
          if (hit !== undefined) {
            currentModel = hit;
            break;
          }
        }
        const reasoning = currentModel ? currentModel.reasoning : undefined;
        const effectiveEffort = (current && current.reasoningEffort) || reasoning?.defaultEffort;
        const effortName = reasoning === undefined
          ? state.retainedEffort
          : effectiveEffort === undefined
            ? t('model.providerDefault')
            : reasoning.efforts.find((level) => level.id === effectiveEffort)?.name ?? effectiveEffort;
        const ordered = orderProviders(state.groups);
        const activeId = providerId ?? (current ? current.provider : null) ?? (ordered[0] ? ordered[0].id : null);
        const activeGroup = ordered.find((group) => group.id === activeId) ?? ordered[0] ?? null;
        const busy = state.pending !== null;
        const waiting = current === null && state.status === 'loading';
        const modelLabel = waiting ? t('model.loading') : currentModel ? currentModel.name : t('model.triggerEmpty');
        const triggerLabel = effortName ? modelLabel + ' · ' + effortName : modelLabel;
        const aria = effortName ? t('model.ariaEffort', { model: modelLabel, effort: effortName }) : t('model.aria', { model: modelLabel });
        const effortPills = reasoning === undefined ? [] : [
          ...(reasoning.defaultEffort === undefined ? [{ key: 'provider-default', effort: undefined, label: t('model.providerDefault') }] : []),
          ...reasoning.efforts.map((level) => ({ key: level.id, effort: level.id, label: level.name })),
        ];
        const totalModels = state.groups.reduce((sum, group) => sum + group.models.length, 0);
        const baseEffortIndex = Math.max(0, effortPills.findIndex((pill) => pill.effort === effectiveEffort));
        const effIndex = pendingEffort ?? baseEffortIndex;
        const effNameShown = effortPills[effIndex] ? effortPills[effIndex].label : effortName;
        // 快照追平拖动档位 → 立即清 pending；1.5s 兜底回弹防卡死；关面板复位。
        useEffect(() => {
          if (pendingEffort !== null && pendingEffort === baseEffortIndex) {
            clearTimeout(pendingTimer.current);
            setPendingEffort(null);
          }
        }, [pendingEffort, baseEffortIndex]);
        useEffect(() => {
          if (!open) {
            clearTimeout(pendingTimer.current);
            setPendingEffort(null);
            setErrorText(null);
          }
        }, [open]);
        // 会话完成模型切换 → 顶部居中 Toast「已从 X 切换至 Y」（首帧/空值不提示）。
        const currentModelLabel = currentModel ? String(currentModel.name) : null;
        useEffect(() => {
          const previous = lastModelLabel.current;
          lastModelLabel.current = currentModelLabel;
          if (previous !== null && currentModelLabel !== null && previous !== currentModelLabel) {
            setSwitchToast({ key: Date.now(), text: t('model.switched', { from: previous, to: currentModelLabel }) });
          }
        }, [currentModelLabel, t]);
        const dragTo = (index) => {
          clearTimeout(pendingTimer.current);
          setPendingEffort(index);
        };
        const commitEffort = (index) => {
          const pill = effortPills[index];
          if (!pill || !current) {
            setPendingEffort(null);
            return;
          }
          clearTimeout(pendingTimer.current);
          pendingTimer.current = setTimeout(() => setPendingEffort(null), 1500);
          chooseEffort(pill.effort);
        };

        if (!available || !directory) return null;

        const providerName = (group) => (group.id === 'deepseek-account' ? t('model.accountProvider') : group.name);
        const renderName = (group, model, placement, selected) => {
          const badge = model.badge ? h('span', { className: 'dsc-badge', 'data-tone': model.badge.tone }, badgeText(resolveText, model.badge.text)) : null;
          const fallback = h(
            'span',
            { className: 'dsc-mrow-name', title: model.name },
            placement === 'trigger' ? badge : null,
            h('span', null, model.name),
            placement === 'trigger' ? null : badge,
          );
          // 座位运行时只在条目声明了 children 时才提供 renderSlot；未声明时直接用兜底。
          if (typeof renderSlot !== 'function') return fallback;
          return renderSlot(
            'conversation.input.model.label',
            { provider: { id: group.id, name: providerName(group) }, model, placement, selected },
            { fallback },
          );
        };

        const submit = (selection, options) => {
          void Promise.resolve(select(selection)).then((result) => {
            if (result && result.ok === false) {
              const code = result.error ? result.error.code : '';
              const message = result.error ? code + ': ' + result.error.message : 'unknown';
              showError(code === 'session/writer-held' ? t('model.sessionInUse') : t('model.error', { message }));
              if (options && typeof options.onFail === 'function') options.onFail();
            } else if (result && result.ok) {
              // 提交成功只清错误、更新面板内容；面板永远不自动关（用户自己点别处关）。
              setErrorText(null);
            }
          });
        };
        const chooseModel = (group, model) => {
          // 点已选中的模型不再关面板（用户自己点别处关）。
          if (current && current.provider === group.id && current.model === model.id) return;
          // 换模型时保留当前思考强度：不带 reasoningEffort 会被重置成新模型的默认档；
          // 只在新模型支持同一档位 id 时才带上，避免未知档位导致提交失败。
          const target = group.models.find((m) => m.id === model.id);
          const supports = Boolean(target && target.reasoning && target.reasoning.efforts.some((l) => l.id === effectiveEffort));
          const keepEffort = effectiveEffort === undefined || !supports ? {} : { reasoningEffort: effectiveEffort };
          submit({ provider: group.id, model: model.id, ...keepEffort }, { keepOpen: true });
        };
        const chooseEffort = (effort) => {
          if (!current) return;
          // 同值防抖：拖动时 onChange/pointerup 会对同一档重复触发，不重复提交。
          if (effectiveEffort === effort) return;
          submit({ provider: current.provider, model: current.model, ...(effort === undefined ? {} : { reasoningEffort: effort }) }, { keepOpen: true });
        };
        const retry = () => {
          if (load) load();
        };

        return h(
          'div',
          { className: 'dsc-modelseat' },
          switchToast ? h(SwitchToast, { key: switchToast.key, text: switchToast.text, onDone: () => setSwitchToast(null) }) : null,
          h(
            'button',
            {
              ref: anchorRef,
              type: 'button',
              className: 'dsc-modeltrigger',
              'aria-haspopup': 'dialog',
              'aria-expanded': open,
              'aria-label': aria,
              'aria-busy': busy,
              title: triggerLabel,
              disabled: locked,
              onClick: () => {
                if (open) close();
                else {
                  setOpen(true);
                  retry();
                }
              },
              style: { '--dsc-anchor': '--dsc-anchor-model' },
            },
            h('span', { key: 'label', className: 'dsc-mrow-name' },
              currentModel && current ? renderName(activeGroup && activeGroup.id === current.provider ? activeGroup : { id: current.provider, name: current.provider, models: [] }, currentModel, 'trigger', true) : modelLabel),
            effortName ? h('span', { key: 'effort', className: 'dsc-modelseat-effort' }, effortName) : null,
            h('span', { key: 'glyph', className: 'dsc-trigger-glyph' },
              busy
                ? h('span', { className: 'dsc-glyph dsc-glyph--spin' }, todoGlyph('in_progress'))
                : ICON.chevronDown()),
          ),
          h(
            Popover,
            { open, anchorRef, onClose: close, label: aria, wide: true },
            h(
              'div',
              { className: 'dsc-modelpop' },
              // 双列区：provider 列 + 模型列（必须包在 -cols 行里，底部区才能纵向堆叠占满）
              h(
                'div',
                { className: 'dsc-modelpop-cols' },
                h(
                  'div',
                  { className: 'dsc-modelpop-side', role: 'listbox', 'aria-label': t('model.providers') },
                  ordered.map((group) =>
                    h(
                      'button',
                      {
                        key: group.id,
                        type: 'button',
                        className: 'dsc-mrow',
                        role: 'option',
                        'aria-checked': activeGroup ? group.id === activeGroup.id : false,
                        disabled: busy,
                        onClick: () => setProviderId(group.id),
                        title: providerName(group) + ' · ' + t('model.count', { count: group.models.length }),
                      },
                      h('span', { className: 'dsc-mrow-copy' },
                        h('span', { className: 'dsc-mrow-name' }, providerName(group))),
                    ),
                  ),
                ),
                h(
                  'div',
                  { className: 'dsc-modelpop-main' },
                  state.status === 'loading' ? h('div', { className: 'dsc-modelpop-note' }, t('model.listLoading')) : null,
                  state.error !== null
                    ? h('div', { className: 'dsc-modelpop-error' },
                        h('span', null, t('model.error', { message: state.error })),
                        h('button', { type: 'button', className: 'dsc-effort-pill', onClick: retry }, t('model.retry')))
                    : null,
                  state.failures.map((failure) =>
                    h('div', { className: 'dsc-modelpop-note', key: failure.id },
                      (failure.id === 'deepseek-account' ? t('model.accountProvider') : failure.name) + ' · ' + failure.message),
                  ),
                  activeGroup === null || (state.status === 'ready' && totalModels === 0)
                    ? h('div', { className: 'dsc-modelpop-note' }, t('model.empty'))
                    : activeGroup.models.map((model) => {
                          const selected = current !== null && activeGroup.id === current.provider && model.id === current.model;
                          const pendingRow = state.pending !== null && state.pending.provider === activeGroup.id && state.pending.model === model.id;
                          return h(
                            'button',
                            {
                              key: model.id,
                              type: 'button',
                              className: 'dsc-mrow',
                              role: 'menuitemradio',
                              'aria-checked': selected,
                              disabled: busy,
                              title: model.name,
                              onClick: () => chooseModel(activeGroup, model),
                            },
                            h('span', { className: 'dsc-mrow-copy' }, renderName(activeGroup, model, 'option', selected)),
                            h('span', { className: 'dsc-mrow-check' },
                              pendingRow
                                ? h('span', { className: 'dsc-glyph dsc-glyph--spin' }, todoGlyph('in_progress'))
                                : selected
                                  ? ICON.done()
                                  : null),
                          );
                        }),
                ),
              ),
              // 宿主扩展选项（有的话）：紧跟双列区。
              typeof renderSlot === 'function'
                ? renderSlot('conversation.input.model.options', {
                    locked: locked || busy,
                    dismiss: close,
                    reportFailure: showError,
                  })
                : null,
              // 推理等级：标题行（左标签 | 右当前值）+ ZCode 滑杆；仅一档时只显示标题。
              reasoning === undefined && currentModel ? null : effortPills.length > 0
                ? h(
                    'div',
                    { className: 'dsc-modelpop-foot' },
                    h('div', { className: 'dsc-modelpop-efforthead' },
                      h('span', { className: 'dsc-modelpop-footlabel' }, t('model.effort')),
                      h('span', { className: 'dsc-modelpop-effortvalue' }, effNameShown ?? '')),
                    effortPills.length > 1
                      ? h(EffortSlider, {
                          levels: effortPills,
                          valueIndex: effIndex,
                          onPreview: dragTo,
                          onCommit: commitEffort,
                          disabled: !current,
                          ariaLabel: t('model.effort'),
                          valueName: effNameShown,
                          highspeed: isHighspeedModel(currentModel),
                        })
                      : null,
                  )
                : null,
              teamEnabled !== undefined
                ? h(
                    'div',
                    { className: 'dsc-teamrow' },
                    h('span', { className: 'dsc-teamrow-label' }, t('team.toggle')),
                    h('button', {
                      type: 'button',
                      className: 'dsc-switch',
                      role: 'switch',
                      'aria-checked': teamEnabled === true,
                      'aria-label': t('team.toggle'),
                      disabled: busy || teamPending,
                      onClick: () => {
                        setTeamPending(true);
                        Promise.resolve(onTeamToggle(!(teamEnabled === true))).then((failure) => {
                          if (failure) showError(String(failure));
                        }).finally(() => setTeamPending(false));
                      },
                    }, h('span', { className: 'dsc-switch-knob' })),
                  )
                : null,
              errorText ? h('div', { className: 'dsc-modelpop-error', role: 'alert' }, errorText) : null,
            ),
          ),
        );
      }

      // ------------------------------------------------------------------
      // dock 里的模型胶囊：与 composer 座位同一面板、同一份会话目录状态
      // （宿主 modelDirectories 服务），但挂在我 100% 可靠的 dock 插槽里。
      // 座位槽位的选举被宿主控制、逐页表现不一，dock 这份是保底入口。
      // ------------------------------------------------------------------

      /** 目录快照 → 面板视图模型（纯函数，座位与 dock 胶囊共用）。 */
      function modelViewModel(state, t) {
        const current = state.current;
        let currentModel;
        for (const group of state.groups) {
          const hit = current !== null ? group.models.find((model) => group.id === current.provider && model.id === current.model) : undefined;
          if (hit !== undefined) {
            currentModel = hit;
            break;
          }
        }
        const reasoning = currentModel ? currentModel.reasoning : undefined;
        const effectiveEffort = (current && current.reasoningEffort) || reasoning?.defaultEffort;
        const effortName = reasoning === undefined
          ? state.retainedEffort
          : effectiveEffort === undefined
            ? t('model.providerDefault')
            : reasoning.efforts.find((level) => level.id === effectiveEffort)?.name ?? effectiveEffort;
        const ordered = orderProviders(state.groups);
        const effortPills = reasoning === undefined ? [] : [
          ...(reasoning.defaultEffort === undefined ? [{ key: 'provider-default', effort: undefined, label: t('model.providerDefault') }] : []),
          ...reasoning.efforts.map((level) => ({ key: level.id, effort: level.id, label: level.name })),
        ];
        return { current, currentModel, reasoning, effectiveEffort, effortName, ordered, effortPills };
      }

      /** GLM FlashX / Highspeed 走蓝→紫滑杆变体（按显示名判定，ZCode isGlmHighspeedModel）。 */
      function isHighspeedModel(model) {
        const name = model ? String(model.name || '') : '';
        return /glm/i.test(name) && /highspeed|flashx/i.test(name);
      }

      // ZCode 开源（zai-org/zcode，Apache-2.0）composer-thought-slider 的移植：
      // 渐变只在最高档浮现、气泡从右向左流动、档位圆点、白色圆形滑块。
      const EFFORT_BUBBLES = [
        { top: 4, size: 2, duration: 2.6, delay: -0.4 },
        { top: 14, size: 3, duration: 3.2, delay: -2.1 },
        { top: 8, size: 4, duration: 2.8, delay: -1.1 },
        { top: 18, size: 2, duration: 3.6, delay: -0.8 },
        { top: 3, size: 3, duration: 3, delay: -2.5 },
        { top: 12, size: 2, duration: 3.4, delay: -1.7 },
        { top: 6, size: 3, duration: 3.1, delay: -0.9 },
        { top: 17, size: 4, duration: 2.9, delay: -2.3 },
        { top: 10, size: 2, duration: 3.5, delay: -0.2 },
        { top: 2, size: 2, duration: 2.7, delay: -1.8 },
        { top: 15, size: 3, duration: 3.3, delay: -1.2 },
        { top: 7, size: 4, duration: 3.6, delay: -3.1 },
      ];
      // ZCode 高速档（FlashX / Highspeed）：32 粒气泡、0.8~1.2s 的快速流动——
      // 直观表达「输出很快」；尺寸循环复用常规种子。
      const HIGHSPEED_BUBBLES = Array.from({ length: 32 }, (_, index) => ({
        ...EFFORT_BUBBLES[index % EFFORT_BUBBLES.length],
        duration: (8 + (index % 5)) / 10,
        delay: -index * 0.137,
      }));

      /**
       * 思考强度滑杆——ZCode composer-thought-slider 移植（紧凑档：28px 交互区、14px 轨道、22px 滑块）。
       * 交互协议（乐观 UI + 回滚）：
       *   onChange → onPreview（本地 pending 档位，滑块立即跟手）；
       *   pointerup/keyup → onCommit（提交 RPC，面板保持打开）。
       * pending 必须存在：value 绑定的是快照已提交档位，流式期间任何无关 re-render
       * 都会把受控 input 打回旧值——没有 pending，滑块就会在手底下往回弹。
       * 提交后 1.5s 未被快照确认则自动回弹（失败/超时都不卡死）；快照追平立即归位。
       */
      function EffortSlider({ levels, valueIndex, onPreview, onCommit, disabled, ariaLabel, valueName, highspeed }) {
        const frac = levels.length > 1 ? valueIndex / (levels.length - 1) : 0;
        const atMax = valueIndex === levels.length - 1;
        const off = disabled ?? false;
        const filled = !off;
        const commit = (event) => {
          if (off) return;
          if (typeof onCommit === 'function') onCommit(Number(event.target.value));
        };
        const bubbles = highspeed ? HIGHSPEED_BUBBLES : EFFORT_BUBBLES;
        return h('div', { className: 'dsc-slider', 'data-disabled': off ? 'true' : undefined },
          h('div', { key: 'visual', className: 'dsc-slider-visual', 'aria-hidden': true },
            h('div', { className: 'dsc-slider-track' },
              h('div', {
                className: 'dsc-slider-fill',
                'data-max': filled && atMax ? 'true' : undefined,
                'data-highspeed': filled && atMax && highspeed ? 'true' : undefined,
                style: { width: 'calc(11px + (100% - 22px) * ' + frac + ')' },
              },
                filled && atMax
                  ? h('div', { className: 'dsc-slider-bubbles' },
                      bubbles.map((bubble, index) =>
                        h('span', {
                          key: index,
                          className: 'dsc-slider-bubble',
                          style: {
                            top: Math.round(7 + bubble.top * (14 / 24)) + 'px',
                            height: Math.min(3, bubble.size) + 'px',
                            animationDuration: bubble.duration + 's',
                            animationDelay: bubble.delay + 's',
                          },
                        }, h('span', { className: 'dsc-slider-dot', style: { width: Math.min(3, bubble.size) + 'px', height: Math.min(3, bubble.size) + 'px' } }))),
                    )
                  : null,
              ),
            ),
            h('div', { className: 'dsc-slider-stops' },
              levels.map((level, index) =>
                h('span', {
                  key: level.key,
                  className: 'dsc-slider-stop',
                  'data-filled': filled && index <= valueIndex ? 'true' : undefined,
                })),
            ),
            h('div', { className: 'dsc-slider-thumb', style: { left: 'calc((100% - 22px) * ' + frac + ')' } }),
          ),
          h('input', {
            className: 'dsc-slider-range',
            type: 'range',
            min: 0,
            max: Math.max(0, levels.length - 1),
            step: 1,
            value: valueIndex,
            'aria-label': ariaLabel,
            'aria-valuetext': valueName,
            disabled: off,
            onChange: (event) => {
              if (typeof onPreview === 'function') onPreview(Number(event.target.value));
            },
            onPointerUp: commit,
            onKeyUp: commit,
          }),
        );
      }

      function ModelDockCapsule({ sessionId, models, sessions, t, locked, teamEnabled, onTeamToggle }) {
        const controller = useMemo(() => {
          try {
            return models.directoryFor(sessionId);
          } catch (error) {
            return null;
          }
        }, [models, sessionId]);
        // directoryFor 返回的是控制器；对外（uSES/快照）要用它的 .store。
        const directory = controller ? controller.store : null;
        const addressed = useMemo(() => {
          try {
            return sessions.subagentAddress(sessionId) !== undefined;
          } catch (error) {
            return false;
          }
        }, [sessions, sessionId]);
        const state = useSyncExternalStore(
          directory ? (listener) => directory.subscribe(listener) : () => () => {},
          directory ? () => directory.getSnapshot() : () => EMPTY_DIRECTORY,
        );
        const [open, setOpen] = useState(false);
        const [providerId, setProviderId] = useState(null);
        const [errorText, setErrorText] = useState(null);
        const [teamPending, setTeamPending] = useState(false);
        const [pendingEffort, setPendingEffort] = useState(null);
        const pendingTimer = useRef(null);
        const anchorRef = useRef(null);
        // 挂载期间给 body 打标记：CSS 据此隐藏宿主原版模型座位（见样式表说明）。
        useEffect(() => {
          document.body.classList.add('dsc-has-model-picker');
          return () => {
            document.body.classList.remove('dsc-has-model-picker');
          };
        }, []);
        // 面板内的错误常驻：出现后稳定占位（高度不再跳动），直到下一次成功提交或关面板才消失。
        const showError = (text) => {
          setErrorText(text);
        };
        const close = () => {
          setOpen(false);
        };
        const vm = modelViewModel(state, t);
        const busy = state.pending !== null;
        const waiting = vm.current === null && state.status === 'loading';
        const modelLabel = waiting ? t('model.loading') : vm.currentModel ? vm.currentModel.name : t('model.triggerEmpty');
        const triggerLabel = vm.effortName ? modelLabel + ' · ' + vm.effortName : modelLabel;
        const aria = vm.effortName ? t('model.ariaEffort', { model: modelLabel, effort: vm.effortName }) : t('model.aria', { model: modelLabel });
        const totalModels = state.groups.reduce((sum, group) => sum + group.models.length, 0);
        const baseEffortIndex = Math.max(0, vm.effortPills.findIndex((pill) => pill.effort === vm.effectiveEffort));
        const effIndex = pendingEffort ?? baseEffortIndex;
        const effNameShown = vm.effortPills[effIndex] ? vm.effortPills[effIndex].label : vm.effortName;
        useEffect(() => {
          if (pendingEffort !== null && pendingEffort === baseEffortIndex) {
            clearTimeout(pendingTimer.current);
            setPendingEffort(null);
          }
        }, [pendingEffort, baseEffortIndex]);
        useEffect(() => {
          if (!open) {
            clearTimeout(pendingTimer.current);
            setPendingEffort(null);
            setErrorText(null);
          }
        }, [open]);
        const dragTo = (index) => {
          clearTimeout(pendingTimer.current);
          setPendingEffort(index);
        };
        const commitEffort = (index) => {
          const pill = vm.effortPills[index];
          if (!pill || !vm.current) {
            setPendingEffort(null);
            return;
          }
          clearTimeout(pendingTimer.current);
          pendingTimer.current = setTimeout(() => setPendingEffort(null), 1500);
          chooseEffort(pill.effort);
        };
        const activeId = providerId ?? (vm.current ? vm.current.provider : null) ?? (vm.ordered[0] ? vm.ordered[0].id : null);
        const activeGroup = vm.ordered.find((group) => group.id === activeId) ?? vm.ordered[0] ?? null;
        const badgeFor = (model) => (model.badge ? h('span', { className: 'dsc-badge', 'data-tone': model.badge.tone }, badgeText(null, model.badge.text)) : null);
        if (!directory || !controller || addressed) return null;
        const submit = (selection, options) => {
          void Promise.resolve(controller.select(selection)).then((result) => {
            if (result && result.ok === false) {
              const code = result.error ? result.error.code : '';
              const message = result.error ? code + ': ' + result.error.message : 'unknown';
              showError(code === 'session/writer-held' ? t('model.sessionInUse') : t('model.error', { message }));
              if (options && typeof options.onFail === 'function') options.onFail();
            } else if (result && result.ok) {
              // 提交成功只清错误；面板永远不自动关（用户自己点别处关）。
              setErrorText(null);
            }
          });
        };
        const chooseModel = (group, model) => {
          // 点已选中的模型不再关面板（用户自己点别处关）。
          if (vm.current && vm.current.provider === group.id && vm.current.model === model.id) return;
          const target = group.models.find((m) => m.id === model.id);
          const supports = Boolean(target && target.reasoning && target.reasoning.efforts.some((l) => l.id === vm.effectiveEffort));
          const keepEffort = vm.effectiveEffort === undefined || !supports ? {} : { reasoningEffort: vm.effectiveEffort };
          submit({ provider: group.id, model: model.id, ...keepEffort }, { keepOpen: true });
        };
        const chooseEffort = (effort) => {
          if (!vm.current) return;
          if (vm.effectiveEffort === effort) return;
          submit({ provider: vm.current.provider, model: vm.current.model, ...(effort === undefined ? {} : { reasoningEffort: effort }) }, { keepOpen: true });
        };
        const retry = () => controller.load().catch(() => { /* 面板内呈现 */ });
        const providerName = (group) => (group.id === 'deepseek-account' ? t('model.accountProvider') : group.name);
        return h(
          'div',
          { className: 'dsc-modeldock' },
          h(
            'button',
            {
              ref: anchorRef,
              type: 'button',
              className: 'dsc-modeltrigger',
              'aria-haspopup': 'dialog',
              'aria-expanded': open,
              'aria-label': aria,
              'aria-busy': busy,
              title: triggerLabel,
              disabled: locked,
              onClick: () => {
                if (open) close();
                else {
                  setOpen(true);
                  retry();
                }
              },
              style: { '--dsc-anchor': '--dsc-anchor-model-dock' },
            },
            h('span', { key: 'label', className: 'dsc-mrow-name' },
              vm.currentModel ? h('span', null, badgeFor(vm.currentModel), h('span', null, vm.currentModel.name)) : modelLabel),
            vm.effortName ? h('span', { key: 'effort', className: 'dsc-modelseat-effort' }, vm.effortName) : null,
            h('span', { key: 'glyph', className: 'dsc-trigger-glyph' },
              busy
                ? h('span', { className: 'dsc-glyph dsc-glyph--spin' }, todoGlyph('in_progress'))
                : ICON.chevronDown()),
          ),
          h(
            Popover,
            { open, anchorRef, onClose: close, label: aria, anchorName: '--dsc-anchor-model-dock', wide: true },
            h(
              'div',
              { className: 'dsc-modelpop' },
              h(
                'div',
                { className: 'dsc-modelpop-cols' },
                h(
                  'div',
                  { className: 'dsc-modelpop-side', role: 'listbox', 'aria-label': t('model.providers') },
                  vm.ordered.map((group) =>
                    h(
                      'button',
                      {
                        key: group.id,
                        type: 'button',
                        className: 'dsc-mrow',
                        role: 'option',
                        'aria-checked': activeGroup ? group.id === activeGroup.id : false,
                        disabled: busy,
                        onClick: () => setProviderId(group.id),
                        title: providerName(group) + ' · ' + t('model.count', { count: group.models.length }),
                      },
                      h('span', { className: 'dsc-mrow-copy' },
                        h('span', { className: 'dsc-mrow-name' }, providerName(group))),
                    ),
                  ),
                ),
                h(
                  'div',
                  { className: 'dsc-modelpop-main' },
                  state.status === 'loading' ? h('div', { className: 'dsc-modelpop-note' }, t('model.listLoading')) : null,
                  state.error !== null
                    ? h('div', { className: 'dsc-modelpop-error' },
                        h('span', null, t('model.error', { message: state.error })),
                        h('button', { type: 'button', className: 'dsc-effort-pill', onClick: retry }, t('model.retry')))
                    : null,
                  state.failures.map((failure) =>
                    h('div', { className: 'dsc-modelpop-note', key: failure.id },
                      (failure.id === 'deepseek-account' ? t('model.accountProvider') : failure.name) + ' · ' + failure.message),
                  ),
                  activeGroup === null || (state.status === 'ready' && totalModels === 0)
                    ? h('div', { className: 'dsc-modelpop-note' }, t('model.empty'))
                    : activeGroup.models.map((model) => {
                          const selected = vm.current !== null && activeGroup.id === vm.current.provider && model.id === vm.current.model;
                          const pendingRow = state.pending !== null && state.pending.provider === activeGroup.id && state.pending.model === model.id;
                          return h(
                            'button',
                            {
                              key: model.id,
                              type: 'button',
                              className: 'dsc-mrow',
                              role: 'menuitemradio',
                              'aria-checked': selected,
                              disabled: busy,
                              title: model.name,
                              onClick: () => chooseModel(activeGroup, model),
                            },
                            h('span', { className: 'dsc-mrow-copy' },
                              placementBadge(model, 'option', badgeFor),
                              h('span', null, model.name)),
                            h('span', { className: 'dsc-mrow-check' },
                              pendingRow
                                ? h('span', { className: 'dsc-glyph dsc-glyph--spin' }, todoGlyph('in_progress'))
                                : selected
                                  ? ICON.done()
                                  : null),
                          );
                        }),
                ),
              ),
              vm.reasoning === undefined && vm.currentModel ? null : vm.effortPills.length > 0
                ? h(
                    'div',
                    { className: 'dsc-modelpop-foot' },
                    h('div', { className: 'dsc-modelpop-efforthead' },
                      h('span', { className: 'dsc-modelpop-footlabel' }, t('model.effort')),
                      h('span', { className: 'dsc-modelpop-effortvalue' }, effNameShown ?? '')),
                    vm.effortPills.length > 1
                      ? h(EffortSlider, {
                          levels: vm.effortPills,
                          valueIndex: effIndex,
                          onPreview: dragTo,
                          onCommit: commitEffort,
                          disabled: !vm.current,
                          ariaLabel: t('model.effort'),
                          valueName: effNameShown,
                          highspeed: isHighspeedModel(vm.currentModel),
                        })
                      : null,
                  )
                : null,
              teamEnabled !== undefined
                ? h(
                    'div',
                    { className: 'dsc-teamrow' },
                    h('span', { className: 'dsc-teamrow-label' }, t('team.toggle')),
                    h('button', {
                      type: 'button',
                      className: 'dsc-switch',
                      role: 'switch',
                      'aria-checked': teamEnabled === true,
                      'aria-label': t('team.toggle'),
                      disabled: busy || teamPending,
                      onClick: () => {
                        setTeamPending(true);
                        Promise.resolve(onTeamToggle(!(teamEnabled === true))).then((failure) => {
                          if (failure) showError(String(failure));
                        }).finally(() => setTeamPending(false));
                      },
                    }, h('span', { className: 'dsc-switch-knob' })),
                  )
                : null,
              errorText ? h('div', { className: 'dsc-modelpop-error', role: 'alert' }, errorText) : null,
            ),
          ),
        );
      }

      /** 模型行徽标（option 位置：名字后面）。 */
      function placementBadge(model, placement, badgeFor) {
        return placement === 'trigger' ? null : badgeFor(model);
      }

      // ------------------------------------------------------------------
      // 回合触发标记：keyed 接管 conversation.chat.node 的 turn-trigger。
      // 团队/子代理事件（收到任务消息、子智能体已完成/停止…）原本只有一枚
      // 通用图标；这里按 senderSessionId 画上发送者的头像脸（九色板取色，
      // 结算事件按 stopReason 定脸），名字取会话标题，可展开看原始消息。
      // ------------------------------------------------------------------

      /** 触发消息的呈现规则：事件种类 → 文案键 + 头像状态 + 发送者会话 id。 */
      function triggerDetails(node) {
        const source = node && typeof node.source === 'object' && node.source !== null ? node.source : {};
        const kind = typeof source.kind === 'string' ? source.kind : '';
        switch (kind) {
          case 'agent-message':
            return { key: 'trigger.agent', face: 'running', senderId: source.senderSessionId };
          case 'team-message':
            return { key: 'trigger.team', face: 'running', senderId: source.senderId };
          case 'subagent-settled': {
            const reason = typeof source.stopReason === 'string' ? source.stopReason : '';
            const map = {
              completed: 'trigger.subagent.completed',
              aborted: 'trigger.subagent.aborted',
              error: 'trigger.subagent.error',
              'max-tokens': 'trigger.subagent.maxTokens',
              refusal: 'trigger.subagent.refusal',
            };
            return {
              key: map[reason] ?? 'trigger.subagent',
              face: reason === 'completed' ? 'done' : 'ended',
              senderId: source.senderSessionId,
            };
          }
          case 'retry':
            return { key: 'trigger.continue' };
          case 'goal':
            return { key: 'trigger.goal' };
          case 'schedule':
            return { key: 'trigger.schedule' };
          case 'tool-jobs':
            return { key: 'trigger.job' };
          case 'cordis-host-runner':
            return { key: 'trigger.plugin' };
          case 'webhook':
            return { key: source.provider === 'github' ? 'trigger.github' : 'trigger.webhook' };
          default:
            return { key: 'trigger.request' };
        }
      }

      function TriggerNode({ node, t, useSessions }) {
        const [open, setOpen] = useState(false);
        const details = triggerDetails(node);
        const showFace = details.senderId !== undefined && details.senderId !== null;
        let senderName = null;
        if (showFace && typeof useSessions === 'function') {
          const sender = useSessions((state) => (state.byId ? state.byId[details.senderId] : undefined));
          senderName = sender && typeof sender.title === 'string' && sender.title !== '' ? sender.title : String(details.senderId);
        }
        let timeText = '';
        try {
          const date = new Date(node.time);
          if (!Number.isNaN(date.getTime())) timeText = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        } catch (error) {
          timeText = '';
        }
        const body = Array.isArray(node?.content)
          ? node.content.map((block) => (block && block.type === 'text' && typeof block.text === 'string' ? block.text : null)).filter(Boolean).join('\n')
          : '';
        return h(
          'div',
          { className: 'dsc-trigger' },
          showFace ? h('span', { className: 'dsc-trigger-face' }, h(Face, { name: senderName ?? details.senderId, state: details.face ?? 'idle', size: 14 })) : null,
          h(
            'button',
            { type: 'button', className: 'dsc-trigger-head', 'aria-expanded': open, onClick: () => setOpen((current) => !current) },
            h('span', { className: 'dsc-trigger-title' }, t(details.key)),
            senderName !== null ? h('span', { className: 'dsc-trigger-sender' }, senderName) : null,
            timeText !== '' ? h('time', { className: 'dsc-trigger-time' }, timeText) : null,
            h('span', { className: 'dsc-trigger-chevron', 'data-open': open ? '' : undefined }, ICON.chevronDown()),
          ),
          open && body !== '' ? h('pre', { className: 'dsc-trigger-body' }, body) : null,
        );
      }

      /** 「某目录 · N ›」入口行。 */
      function DirectoryRow({ icon, label, count, onOpen, kind }) {
        return h(
          'button',
          { type: 'button', className: 'dsc-item dsc-item--clickable', 'data-dsc-directory': kind, onClick: onOpen },
          h('span', { className: 'dsc-glyph' }, icon),
          h('span', { className: 'dsc-main' }, h('span', { className: 'dsc-title' }, label)),
          h('span', { className: 'dsc-count' }, count),
          h('span', { className: 'dsc-trailing' }, ICON.chevronRight()),
        );
      }

      /** 目录树的一行：可展开的子目录带 chevron；点击正文用「直接父会话 + 子会话」地址打开它。 */
      function TreeRow({ row, onBranch, onOpen, t }) {
        const { agent, parentId, level, expandable, open, loading } = row;
        const canOpen = !agent.external && typeof onOpen === 'function';
        const sub = [modeLabel(agent, t), agent.external ? null : stateLabel(agent, t), loading ? t('directory.loading') : null].filter(Boolean).join(' · ');
        return h(
          'li',
          { className: cls('dsc-item', canOpen && 'dsc-item--clickable'), 'data-state': agent.state, style: { paddingLeft: 8 + level * 14 } },
          canOpen ? h('button', { key: 'hit', type: 'button', className: 'dsc-item-hit', 'aria-label': t('agent.open') + '：' + agent.label, onClick: () => onOpen(agent, parentId) }) : null,
          expandable
            ? h('button', { key: 'chevron', type: 'button', className: 'dsc-chevron', 'aria-expanded': open, 'aria-label': agent.label + ' · ' + t('directory.subagent'), onClick: () => onBranch(agent.id) }, ICON.chevronRight())
            : h('span', { key: 'space', className: 'dsc-chevron-space' }),
          h('span', { key: 'face', className: 'dsc-glyph' }, h(Face, { name: agentColorKey(agent), state: agent.state, size: 16 })),
          h(
            'span',
            { key: 'main', className: 'dsc-main' },
            h('span', { className: 'dsc-title', title: agent.label }, agent.label),
            sub ? h('span', { className: 'dsc-sub', title: sub }, sub) : null,
          ),
        );
      }

      function SubagentDirectory({ sessionId, projections, summaries, statuses, expanded, onBranch, onOpen, onRefresh, t }) {
        const direct = projections?.[sessionId]?.values?.subagentCatalog;
        const loaded = Array.isArray(direct);
        useEffect(() => {
          if (!loaded && typeof onRefresh === 'function') onRefresh(sessionId);
        }, [loaded, sessionId, onRefresh]);
        const rows = useMemo(() => {
          const out = [];
          const seen = new Set([sessionId]);
          const walk = (parentId, level) => {
            const catalog = projections?.[parentId]?.values?.subagentCatalog;
            if (!Array.isArray(catalog)) return;
            for (const entry of catalog) {
              if (!entry || typeof entry.id !== 'string' || seen.has(entry.id)) continue;
              seen.add(entry.id);
              const agent = classifyChild(entry, summaries, statuses);
              const nested = projections?.[agent.id]?.values?.subagentCatalog;
              const knownLeaf = agent.external || (Array.isArray(nested) && nested.length === 0);
              const isOpen = !knownLeaf && expanded.has(agent.id);
              out.push({ agent, parentId, level, expandable: !knownLeaf, open: isOpen, loading: isOpen && !Array.isArray(nested) });
              if (isOpen) walk(agent.id, level + 1);
            }
          };
          walk(sessionId, 0);
          return out;
        }, [projections, summaries, statuses, sessionId, expanded]);
        return h(
          'div',
          { key: 'subagents' },
          h(
            'div',
            { className: 'dsc-head' },
            h('button', { type: 'button', className: 'dsc-back', 'aria-label': t('directory.back'), onClick: () => onBranch(null) }, ICON.chevronLeft()),
            h('span', { className: 'dsc-title' }, t('directory.subagent')),
            loaded ? h('span', { key: 'count', className: 'dsc-count', style: { marginLeft: 'auto' } }, direct.length) : null,
          ),
          !loaded
            ? h('div', { className: 'dsc-empty' }, t('directory.loading'))
            : rows.length === 0
              ? h('div', { className: 'dsc-empty', style: { paddingLeft: 32, textAlign: 'left' } }, t('directory.empty'))
              : h('ul', { className: 'dsc-list' }, rows.map((row) => h(TreeRow, { key: row.agent.id, row, onBranch, onOpen, t }))),
        );
      }

      const WORKFLOW_DOT = { running: 'ongoing', completed: 'done', cancelled: 'idle', failed: 'error', interrupted: 'idle' };

      function WorkflowDirectory({ runs, onBack, t }) {
        return h(
          'div',
          { key: 'workflows' },
          h(
            'div',
            { className: 'dsc-head' },
            h('button', { type: 'button', className: 'dsc-back', 'aria-label': t('directory.back'), onClick: onBack }, ICON.chevronLeft()),
            h('span', { className: 'dsc-title' }, t('directory.workflow')),
            h('span', { className: 'dsc-count', style: { marginLeft: 'auto' } }, runs.length),
          ),
          h(
            'ul',
            { className: 'dsc-list' },
            runs.map((run, index) => {
              const members = Array.isArray(run.phases) ? run.phases.flatMap((phase) => (Array.isArray(phase?.members) ? phase.members : EMPTY)) : EMPTY;
              const settled = members.filter((member) => member?.status !== 'running').length;
              const status = WORKFLOW_DOT[run.status] ? run.status : 'running';
              return h(
                'li',
                { key: index + ':' + (run.name ?? ''), className: 'dsc-item', 'data-state': status },
                h('span', { className: 'dsc-glyph' }, h('span', { className: 'dsc-lamp dsc-lamp--' + WORKFLOW_DOT[status], 'aria-hidden': true })),
                h(
                  'span',
                  { className: 'dsc-main' },
                  h('span', { className: 'dsc-title', title: run.name }, run.name || t('directory.workflow')),
                  h('span', { className: 'dsc-sub' }, [t('workflow.' + status), members.length ? t('workflow.members', { settled, total: members.length }) : null].filter(Boolean).join(' · ')),
                ),
              );
            }),
          ),
        );
      }

      /** 命令行（命令目录与活动名册共用）：状态灯 + 名称 + 参数摘要。 */
      function CommandRow({ run, t }) {
        return h(
          'li',
          { className: 'dsc-item', 'data-state': run.running ? 'running' : 'done' },
          h('span', { className: 'dsc-glyph' }, h('span', { className: 'dsc-lamp dsc-lamp--' + (run.running ? 'ongoing' : 'done'), 'aria-hidden': true })),
          h(
            'span',
            { className: 'dsc-main' },
            h('span', { className: 'dsc-title', title: run.name }, run.name),
            run.detail !== '' ? h('span', { className: 'dsc-sub', title: run.detail }, run.detail) : null,
          ),
        );
      }

      /** 命令目录：会话里的根工具调用（运行命令），只显示最近 7 条，不做滚动。 */
      function CommandDirectory({ runs, onBack, t }) {
        const shown = runs.slice(-7);
        const hidden = runs.length - shown.length;
        return h(
          'div',
          { key: 'commands' },
          h(
            'div',
            { className: 'dsc-head' },
            h('button', { type: 'button', className: 'dsc-back', 'aria-label': t('directory.back'), onClick: onBack }, ICON.chevronLeft()),
            h('span', { className: 'dsc-title' }, t('directory.commands')),
            h('span', { className: 'dsc-count', style: { marginLeft: 'auto' } }, runs.length),
          ),
          hidden > 0 ? h('div', { className: 'dsc-empty' }, t('directory.more', { count: hidden })) : null,
          shown.length === 0
            ? h('div', { className: 'dsc-empty' }, t('directory.empty'))
            : h('ul', { className: 'dsc-list' }, shown.map((run) => h(CommandRow, { key: run.id, run, t }))),
        );
      }

      /**
       * 智能体活动胶囊。`activity` 是 deriveActivity 的结果：
       * live = 运行中的名册（可停止）+ 本轮已结束的 + 运行中的命令；
       * summary = 本轮总结（用量小结 + 已结束的子智能体 / 后台任务）。
       * 两者共用同一套下钻目录（子智能体 / 工作流 / 命令）。
       */
      function ActivityCapsule({ sessionId, activity, children, liveJobs, commands, workflowRuns, toolRuns, projections, summaries, statuses, jobs, open, onToggle, onClose, actions, t }) {
        const anchorRef = useRef(null);
        const [view, setView] = useState('root');
        const [expanded, setExpanded] = useState(() => new Set());
        const { mode, endedAgents, endedJobs, endedRuns } = activity;
        const live = mode === 'live';
        const now = useTicker(open && live);
        useEffect(() => {
          if (!open) {
            setView('root');
            setExpanded(new Set());
          }
        }, [open]);

        // 本轮已结束的：最近结束的排前面（按创建时间新→旧）。
        const ended = endedAgents.slice().sort((left, right) => right.createdAt - left.createdAt);
        // 头像条：live 给在跑的子智能体（活跃几个亮几个），summary 给本轮跑完的。
        const running = live ? activity.avatars : EMPTY;
        const title = mode === 'summary' ? t('activity.summaryTitle') : t('activity.title');
        const canNavigate = typeof actions.openSession === 'function';
        // 点行打开子会话后顺手关掉浮层：宿主复用同一 composer 实例切会话时，
        // 浮层若留着会瞬间变成新会话的名册，视觉上闪变一次。
        const openChild = (agent, parentId) => {
          actions.openSession({ parentSessionId: parentId ?? sessionId, childSessionId: agent.id, mode: agent.mode });
          onClose();
        };
        const stopChild = (childId) => actions.stopSubagent(sessionId, childId);
        const switchView = (next) => {
          setView(next);
          setExpanded(new Set());
        };
        const toggleBranch = (childId) => {
          if (childId === null) {
            switchView('root');
            return;
          }
          setExpanded((current) => {
            const next = new Set(current);
            if (next.has(childId)) next.delete(childId);
            else next.add(childId);
            return next;
          });
          actions.refreshProjections(childId);
        };

        let body = null;
        let directories = null;
        if (view === 'subagents') {
          body = h(SubagentDirectory, {
            sessionId,
            projections,
            summaries,
            statuses,
            expanded,
            onBranch: toggleBranch,
            onOpen: canNavigate ? openChild : undefined,
            onRefresh: actions.refreshProjections,
            t,
          });
        } else if (view === 'workflows') {
          body = h(WorkflowDirectory, { runs: workflowRuns, onBack: () => switchView('root'), t });
        } else if (view === 'commands') {
          body = h(CommandDirectory, { runs: toolRuns, onBack: () => switchView('root'), t });
        } else {
          const sections = [];
          const liveJobsView = liveJobs.length > 0 && jobs
            ? h('ul', { key: 'jobs', className: 'dsc-list' }, liveJobs.map((job) => h(JobRow, { key: String(job.id), job, sessionId, service: jobs, now, t })))
            : null;
          const commandsView = live && commands.length > 0
            ? h('ul', { key: 'commands', className: 'dsc-list' }, commands.map((run) => h(CommandRow, { key: run.id, run, t })))
            : null;
          // 总结态顶部的用量小结（「各自用了多少个」），只算本轮。
          if (!live) {
            sections.push(h('div', { key: 'summary', className: 'dsc-summary' }, t('summary.counts', { agents: endedAgents.length, jobs: endedJobs.length, flows: endedRuns.length })));
          }
          if (running.length > 0) {
            sections.push(h('ul', { key: 'running', className: 'dsc-list' }, running.map((agent) => h(AgentRow, { key: agent.id, agent, now, onStop: stopChild, onOpen: canNavigate ? openChild : undefined, t }))));
          }
          if (liveJobsView) sections.push(liveJobsView);
          if (commandsView) sections.push(commandsView);
          // 已结束：最新的在前；后台任务顺排展示。
          // 名额封顶 7 行：活着的全展示，剩下的名额给本轮已结束的，超出部分不渲染也不滚动。
          let budget = Math.max(0, 7 - running.length - liveJobs.length - commands.length);
          const endedShown = ended.slice(0, budget);
          budget -= endedShown.length;
          if (endedShown.length > 0) {
            sections.push(h('ul', { key: 'ended', className: 'dsc-list' }, endedShown.map((agent) => h(AgentRow, { key: agent.id, agent, now, onOpen: canNavigate ? openChild : undefined, t }))));
          }
          const settledJobsView = endedJobs.length > 0 && jobs && budget > 0
            ? h('ul', { key: 'settled', className: 'dsc-list' }, endedJobs.slice().reverse().slice(0, budget).map((job) => h(JobRow, { key: String(job.id), job, sessionId, service: jobs, now, t })))
            : null;
          if (settledJobsView) sections.push(settledJobsView);
          if (sections.length > 0) body = h('div', { key: 'root' }, sections);
          if ((children.length > 0 && canNavigate) || workflowRuns.length > 0 || toolRuns.length > 0) {
            directories = h(
              'div',
              { key: 'directories' },
              body ? h('div', { className: 'dsc-sep' }) : null,
              children.length > 0 && canNavigate
                ? h(DirectoryRow, { icon: h(Face, { mono: true, size: 16 }), label: t('directory.subagent'), count: children.length, onOpen: () => switchView('subagents'), kind: 'subagents' })
                : null,
              workflowRuns.length > 0
                ? h(DirectoryRow, { icon: ICON.workflow(), label: t('directory.workflow'), count: workflowRuns.length, onOpen: () => switchView('workflows'), kind: 'workflows' })
                : null,
              toolRuns.length > 0
                ? h(DirectoryRow, { icon: h('span', { className: 'dsc-cmd-glyph' }, '>_'), label: t('directory.commands'), count: toolRuns.length, onOpen: () => switchView('commands'), kind: 'commands' })
                : null,
            );
          }
        }

        const label = t(activity.label);
        const capsuleLabel = t('activity.title') + '：' + label + ' ' + activity.count;
        // 外层不包盒子：出场 / 退场的动画盒由 Presence 提供（见 StatusRow）。
        return h(
          React.Fragment,
          null,
          h(Capsule, {
            key: 'capsule',
            anchorRef,
            open,
            onToggle,
            label: capsuleLabel,
            title,
            icon: activity.avatars.length > 0 ? h(AvatarStack, { agents: activity.avatars }) : ICON.pulse(),
            text: label,
            count: activity.count,
            anchorName: '--dsc-anchor-activity',
            'data-mode': mode,
          }),
          h(Popover, { key: 'popover', open, anchorRef, onClose, label: title, anchorName: '--dsc-anchor-activity' }, body, directories),
        );
      }

      // ------------------------------------------------------------------
      // 对话流中的子智能体工具卡：以 priority −1 注册 tool.call.toolview 的
      // subagent / subagent_fork key（keyed 命中替换内置 DetailsRow 行）。
      // 头像 + 实时状态 + 计时，让「哪一步派了子代理」在时间线上一眼可见；
      // 本卡出错被弃用时，同 key 的内置 DetailsRow（priority 0）自动接管。
      // ------------------------------------------------------------------

      function SubagentToolRow(props) {
        const { toolName, block, phase, useSessions, t: tProp, lang } = props;
        const t = useMemo(() => makeT(tProp, lang), [tProp, lang]);
        // args 是流式视图（preparing 阶段可能不全），全部容错读取。
        let name = '';
        let description = '';
        let prompt = '';
        if (block && typeof block.args?.text === 'function') {
          try { name = (block.args.text('name') ?? '').trim(); } catch (error) { name = ''; }
          try { description = (block.args.text('description') ?? '').trim(); } catch (error) { description = ''; }
          try { prompt = (block.args.text('prompt') ?? '').trim(); } catch (error) { prompt = ''; }
        }
        const display = name || description.split(/\r?\n/, 1)[0] || (toolName === 'subagent_fork' ? 'fork' : 'subagent');
        const running = phase === 'start';
        // 秒表：start 时刻本地记录，result 后冻结为最后读数。
        const [startedAt, setStartedAt] = useState(null);
        useEffect(() => {
          if (phase === 'start' && startedAt === null) setStartedAt(Date.now());
        }, [phase, startedAt]);
        const [now, setNow] = useState(() => Date.now());
        useEffect(() => {
          if (!running) return undefined;
          const timer = setInterval(() => setNow(Date.now()), 1000);
          return () => clearInterval(timer);
        }, [running]);
        // 结果元数据里若有子会话 id，改用子会话投影的权威标题与耗时。
        const childId = block?.meta?.subagentId ?? block?.meta?.childId;
        const childSummary = typeof useSessions === 'function'
          ? useSessions((state) => (childId ? state?.byId?.[childId] : undefined))
          : undefined;
        const timing = childSummary?.projectionValues?.subagentTiming;
        const childElapsed = timing
          ? timing.settledMs + (timing.active ? Math.max(0, (running ? now : timing.active.through) - timing.active.since) : 0)
          : undefined;
        const faceState = running
          ? 'running'
          : childSummary
            ? childSummary.running
              ? 'running'
              : timing?.lastTurnCompleted === false
                ? 'ended'
                : 'done'
            : 'done';
        const [open, setOpen] = useState(false);
        const stateText = running ? t('tool.running') : faceState === 'ended' ? t('agent.ended') : t('agent.done');
        const localElapsed = running || startedAt === null ? (running && startedAt !== null ? now - startedAt : null) : now - startedAt;
        const dur = childElapsed !== undefined && childElapsed > 0
          ? formatDuration(childElapsed, t)
          : localElapsed !== null && localElapsed > 0
            ? formatDuration(localElapsed, t)
            : null;
        // 到场动画（ZCode .wf-arrive）：派发子智能体的那一刻卡片从下方 4px 浮现。
        // 只在「运行中挂载」时播——刷新页面加载历史时这些卡是完成态，不该整屏齐动。
        const [arrive] = useState(() => phase === 'start');
        return h(
          'div',
          { className: cls('dsc-toolcard', arrive && 'dsc-arrive'), 'data-state': faceState },
          h(
            'button',
            { type: 'button', className: 'dsc-toolcard-head', 'aria-expanded': open, onClick: () => setOpen((current) => !current) },
            h('span', { className: 'dsc-glyph' }, h(Face, { name: childId || display, state: faceState, size: 16 })),
            h(
              'span',
              { className: 'dsc-main' },
              h('span', { className: 'dsc-title' }, t('tool.title') + ' · ' + display),
              h('span', { className: 'dsc-sub' }, [childSummary?.title !== display ? childSummary?.title : null, stateText, dur].filter(Boolean).join(' · ')),
            ),
            running ? h('span', { className: 'dsc-toolcard-state dsc-glyph dsc-glyph--spin' }, todoGlyph('in_progress')) : null,
            h('span', { className: 'dsc-toolcard-chevron' }, ICON.chevronRight()),
          ),
          open
            ? h(
                'div',
                { className: 'dsc-toolcard-body' },
                description ? h('p', { className: 'dsc-toolcard-desc' }, description) : null,
                prompt ? h('pre', { className: 'dsc-toolcard-pre' }, prompt) : null,
              )
            : null,
        );
      }

      // ------------------------------------------------------------------
      // 状态行（slot 条目组件）
      // ------------------------------------------------------------------

      function StatusRow(props) {
        const { sessionId, useProjection, useSessions, useSession, useSessionStatus, useConversation, t: tProp, jobs, actions, lang, models, sessions: sessionsService } = props;
        const t = useMemo(() => makeT(tProp, lang), [tProp, lang]);
        const todoValue = useProjection('todos');
        const projections = useSessions(selectProjections);
        const summaries = useSessions(selectById);
        const statuses = useSessionStatus(selectSelf);
        const workflowRuns = useConversation(selectWorkflowRuns);
        const toolRuns = useConversation(selectToolRuns);
        const jobRows = useJobRows(jobs, sessionId);
        const children = useMemo(() => buildChildren(projections?.[sessionId], summaries, statuses), [projections, summaries, statuses, sessionId]);
        // 任务名册里混着两类不算「活动」的行：
        // ① 前台 shell 调用——宿主把每条命令都登记成一条「工具自己等着它跑完」的任务（label 就是命令），
        //    跑完即结。它们对应的根工具调用此刻在对话里还开着，按命令全文对上即是。
        //    不剔除的话每跑一条命令胶囊就弹上来又沉下去（ZCode 只有后台 bash 才算活动）；
        // ② 工作流运行自己登记的 workflow 任务——已由 workflow-run 节点表示，再算一次就重复。
        const liveJobs = useMemo(() => {
          const foreground = new Set();
          for (const run of toolRuns) if (run.running && run.command) foreground.add(run.command);
          return Array.isArray(jobRows)
            ? jobRows.filter((job) => isLiveJob(job) && job.kind !== 'workflow' && !foreground.has(normalizeText(job.label)))
            : EMPTY;
        }, [jobRows, toolRuns]);
        const settledJobs = useMemo(() => (Array.isArray(jobRows) ? jobRows.filter((job) => !isLiveJob(job)) : EMPTY), [jobRows]);
        const todos = Array.isArray(todoValue) ? todoValue : EMPTY;
        const [openId, setOpenId] = useState(null);
        const toggle = useCallback((id) => setOpenId((current) => (current === id ? null : id)), []);
        const close = useCallback(() => setOpenId(null), []);
        const showTodo = todos.length > 0 || openId === 'todo';
        // 运行中的命令不点亮胶囊（见 deriveActivity），胶囊在时只在 live 浮层里列出。
        const runningCommands = useMemo(() => toolRuns.filter((run) => run.running), [toolRuns]);
        const sessionRunning = sessionIsRunning(statuses, sessionId);
        // 三态见 deriveActivity：有活在跑 → live；本轮结束且用过智能体 / 任务 → summary；
        // 本轮没活动 → 不画。运行中的子智能体 / 任务 / 工作流记进本轮账本。
        const ledger = useTurnLedger(sessionId, sessionRunning, children, liveJobs, workflowRuns);
        const activity = deriveActivity({ agents: children, liveJobs, settledJobs, workflowRuns, sessionRunning, ledger });
        const target = activity.mode === 'none' ? null : activity.mode;
        // 胶囊退场就没有锚点了：浮层随之收起（待办浮层不受影响，仍由用户自行收起）。
        useEffect(() => {
          if (openId === 'activity' && target === null) setOpenId(null);
        }, [openId, target]);
        // 行本身常驻（哪怕此刻是空的）：活动胶囊的退场动画要在这几帧里画完才卸载，
        // 提前 return null 会把动画连根拔掉。空行由 CSS（.dsc-row:empty）收成零高度。
        return h(
          'div',
          { className: 'dsc-row', 'data-dsc-row': '' },
          showTodo ? h(TodoCapsule, { key: 'todo', todos, open: openId === 'todo', onToggle: () => toggle('todo'), onClose: close, t }) : null,
          // 出场从输入框下方弹上来，退场沉回输入框之下；live ↔ summary 切换时旧胶囊退完新胶囊才进场。
          h(Presence, {
            key: 'activity',
            target,
            exitMs: DOCK_EXIT_MS,
            component: ActivityCapsule,
            build: () => ({
              sessionId,
              activity,
              children,
              liveJobs,
              commands: runningCommands,
              workflowRuns,
              toolRuns,
              projections,
              summaries,
              statuses,
              jobs,
              open: openId === 'activity',
              onToggle: () => toggle('activity'),
              onClose: close,
              actions,
              t,
            }),
          }),
        );
      }

      /** slot 条目：标准 props 不齐（极旧的 DSH）时退回最简待办胶囊。 */
      function StatusDock(props) {
        const { useProjection, useSessions, useSession, useSessionStatus, useConversation } = props;
        if (
          typeof useProjection !== 'function' ||
          typeof useSessions !== 'function' ||
          typeof useSession !== 'function' ||
          typeof useSessionStatus !== 'function' ||
          typeof useConversation !== 'function'
        ) {
          return h(FallbackDock, { ...props, reason: 'missing standard props: ' + missingHooks(props).join(',') });
        }
        return h(StatusRow, props);
      }

      function missingHooks(props) {
        return ['useProjection', 'useSessions', 'useSession', 'useSessionStatus', 'useConversation'].filter((name) => typeof props[name] !== 'function');
      }

      function errorText(error) {
        const text = error && error.stack ? String(error.stack) : String(error);
        return text.split('\n').slice(0, 6).join(' | ').slice(0, 480);
      }

      /**
       * 兜底：完整状态行出错时只依赖 `todos` 投影的最简待办胶囊。
       * 遮蔽发生在注册层，所以这个条目不能什么都不画——否则用户会连待办都看不到。
       * 出错原因写进 aria-label，便于从无障碍树/读屏里直接读到。
       */
      function FallbackDock(props) {
        const t = makeT(props.t, props.lang);
        const todos = (typeof props.useProjection === 'function' ? props.useProjection('todos') : null) ?? EMPTY;
        const summary = todoSummary(Array.isArray(todos) ? todos : EMPTY);
        const message = props.error ? errorText(props.error) : String(props.reason ?? 'fallback');
        return h(
          'div',
          { className: 'dsc-row', 'data-dsc-fallback': '' },
          h(
            'button',
            { type: 'button', className: 'dsc-capsule', 'aria-label': 'dsc-status: ' + message, title: message },
            h('span', { className: 'dsc-capsule-icon' }, ICON.checks()),
            h('span', { className: 'dsc-capsule-label' }, t('todo.' + summary.status)),
            h('span', { className: 'dsc-capsule-count' }, summary.completed + '/' + summary.total),
          ),
        );
      }

      /** 条目级错误边界：渲染错误不弃用条目，改画兜底胶囊；8 秒后自动重试真实 UI，
       * 仍崩再闩——瞬时性的数据抖动（如流式期间的短暂畸形投影）能自愈。 */
      class StatusBoundary extends React.Component {
        constructor(props) {
          super(props);
          this.state = { error: null };
          this.resetTimer = undefined;
        }
        static getDerivedStateFromError(error) {
          return { error };
        }
        componentDidCatch(error) {
          console.error('[' + PLUGIN_ID + '] status row crashed, retrying in ' + RECOVERY_MS + 'ms', error);
          clearTimeout(this.resetTimer);
          this.resetTimer = setTimeout(() => this.setState({ error: null }), RECOVERY_MS);
        }
        componentWillUnmount() {
          clearTimeout(this.resetTimer);
        }
        render() {
          if (!this.state.error) return this.props.children;
          return h(FallbackDock, { ...this.props.fallbackProps, error: this.state.error });
        }
      }

      // ------------------------------------------------------------------
      // 权限模式触发器配色（ZCode chat-input-toolbar/display.tsx）
      // 与模型座位同一机制：在 conversation.input.permission 的同一选举格里以更优优先级
      // 胜出，里面原样渲染被遮蔽的宿主条目，只是外面套一层 data-dsc-perm 供 CSS 上色。
      // 任何一步出错都直接抛出——槽错误边界会让本条目弃用，宿主条目原样复位，控件不会丢。
      // ------------------------------------------------------------------

      const PERMISSION_SLOT = 'conversation.input.permission';
      /** 宿主权限条目的 locale 命名空间：透传给宿主组件的 `t` 必须绑它，所以本条目也声明它。 */
      const PERMISSION_LOCALE = 'permission.access';
      /** DSH 预设值 → 色调档（色值与取色依据见 CSS 的 .dsc-perm 规则）。 */
      const PERMISSION_TONE = { 'danger-full-access': 'full', 'workspace-write': 'write', 'read-only': 'read', 'auto': 'auto' };

      /** 同一槽里被本条目遮蔽的宿主条目：除自己之外优先级最高者。 */
      function shadowedPermissionEntry(ctx, self) {
        let entries;
        try {
          entries = ctx.slots.entries(PERMISSION_SLOT);
        } catch (error) {
          return null;
        }
        if (!Array.isArray(entries)) return null;
        let best = null;
        for (const entry of entries) {
          if (!entry || entry.component === self || typeof entry.component !== 'function') continue;
          if (!best || (entry.options?.priority ?? 0) < (best.options?.priority ?? 0)) best = entry;
        }
        return best;
      }

      /** 宿主条目 inject 结果按条目缓存：里面的 `select` 闭包不该每次渲染都换新。 */
      const permissionFaceCache = { entry: null, sessionId: null, rest: null, catalog: undefined };
      const permissionHookCache = typeof WeakMap === 'function' ? new WeakMap() : null;

      function permissionFace(entry, sessionId) {
        if (permissionFaceCache.entry !== entry || permissionFaceCache.sessionId !== sessionId) {
          // 与槽运行时同一调用约定：inject(sessionId) → { hooks, ...其余 }。
          // StoredEntry 的 inject 在顶层；极旧宿主只在 options 里带，两种形状都认。
          const inject = typeof entry.inject === 'function' ? entry.inject : entry.options?.inject;
          const face = typeof inject === 'function' ? inject(sessionId) ?? {} : {};
          const { hooks, ...rest } = face;
          permissionFaceCache.entry = entry;
          permissionFaceCache.sessionId = sessionId;
          permissionFaceCache.rest = rest;
          permissionFaceCache.catalog = hooks?.permissionCatalog;
        }
        return permissionFaceCache;
      }

      /**
       * 槽运行时会把 inject 结果里的 `hooks.xxx` 绑成 `useXxx` 可观察 hook；包一层时
       * 运行时只认本条目的 inject，宿主的 hook 得在这里自己绑（同一语义的 useSyncExternalStore）。
       */
      function observableHookOf(store) {
        let hook = permissionHookCache?.get(store);
        if (!hook) {
          const subscribe = (listener) => store.subscribe(listener);
          hook = (selector) =>
            React.useSyncExternalStore(subscribe, () => (typeof selector === 'function' ? selector(store.getSnapshot()) : store.getSnapshot()));
          permissionHookCache?.set(store, hook);
        }
        return hook;
      }

      function renderPermissionSeat(props, ctx, self) {
        const entry = shadowedPermissionEntry(ctx, self);
        // 宿主没有权限条目（权限预设插件被禁用）：与宿主一致，什么都不画。
        if (!entry) return null;
        const selection = typeof props.useProjection === 'function' ? props.useProjection('permissions') : undefined;
        const mode = selection?.currentValue;
        const face = permissionFace(entry, props.sessionId);
        const extra = face.catalog ? { usePermissionCatalog: observableHookOf(face.catalog) } : {};
        return h(
          'div',
          { className: 'dsc-perm', 'data-dsc-perm': PERMISSION_TONE[mode] ?? 'default' },
          h(entry.component, { ...props, ...face.rest, ...extra }),
        );
      }

      // ------------------------------------------------------------------
      // 插件装配
      // ------------------------------------------------------------------

      return {
        inject: ['slots', 'sessions', 'remote', 'uiWorkspace', 'locale', 'modelDirectories', 'sidebarRight'],
        apply(ctx) {
          let lang = 'zh';
          try {
            const active = ctx.locale?.getLocale?.()?.active;
            if (typeof active === 'string') lang = active.toLowerCase().startsWith('zh') ? 'zh' : 'en';
          } catch (error) {
            lang = 'zh';
          }
          ctx.effect(() => ctx.locale.register(NS, DICTS), PLUGIN_ID + ': dictionaries');
          const t = ctx.locale.bind(NS);

          // 幂等注入：HMR 重建时若上一份样式的清理没跑到，旧标签会和新标签级联叠加，
          // 合并出错误的定位规则（历史 bug：面板被推离胶囊）。先扫掉再插入，保证唯一。
          for (const stale of document.head.querySelectorAll('style[data-plugin="' + PLUGIN_ID + '"]')) stale.remove();
          const style = document.createElement('style');
          style.textContent = CSS;
          style.setAttribute('data-plugin', PLUGIN_ID);
          document.head.appendChild(style);
          ctx.effect(() => () => style.remove(), PLUGIN_ID + ': styles');

          const actions = {
            /**
             * 打开一个子智能体子会话。continuable / one-shot 的子会话打进**右侧边栏**
             * （官方 openChildAside 同款：sidebarRight.openResource + subagentchat 资源），
             * 不再在对话上方弹嵌套窗口；external 或 sidebarRight 缺席时退回原 openSession。
             */
            openSession(address) {
              try {
                if (address && typeof address === 'object'
                  && (address.mode === 'continuable' || address.mode === 'one-shot')
                  && ctx.sidebarRight && typeof ctx.sidebarRight.openResource === 'function') {
                  const resource = 'dsh-resource:subagentchat/session/'
                    + encodeURIComponent(address.childSessionId)
                    + '?parent=' + encodeURIComponent(address.parentSessionId)
                    + '&mode=' + encodeURIComponent(address.mode);
                  ctx.sidebarRight.openResource(resource, { kind: 'subagentchat', preferNewPane: true });
                  return { ok: true, aside: true };
                }
                ctx.uiWorkspace.openSession(address);
              } catch (error) {
                console.error('[' + PLUGIN_ID + '] openSession failed', error);
              }
            },
            /**
             * 请求中断一个正在运行的子会话。
             * DSH 0.2.2-rc.5 起端点为 `subagents.interruptByUser(childId)`，
             * 成功返回 `{ accepted: true }`；更早的 Host 退回
             * `interruptByParent(childId, parentId, 'continuable')`（RemoteResult 形状）。
             */
            async stopSubagent(parentSessionId, childId) {
              const subagents = ctx.remote?.subagents;
              if (!subagents) return { ok: false };
              if (typeof subagents.interruptByUser === 'function') return subagents.interruptByUser(childId);
              if (typeof subagents.interruptByParent === 'function') return subagents.interruptByParent(childId, parentSessionId, 'continuable');
              return { ok: false };
            },
            refreshProjections(targetSessionId) {
              try {
                ctx.sessions.refreshProjections(targetSessionId);
              } catch (error) {
                /* 目标不可用时静默：目录行保持可展开，再点一次即可 */
              }
            },
            agentTeamsSetEnabled(targetSessionId, enabled) {
              const teams = ctx.remote?.agentTeams;
              if (!teams || typeof teams.setEnabled !== 'function') return { ok: false, error: { message: 'agentTeams service unavailable' } };
              return teams.setEnabled(targetSessionId, enabled);
            },
          };

          let disposeDock = null;
          let alive = true;
          let currentJobs = undefined;
          let dockServices = null; // { models, sessions } — 模型目录服务到位后重挂 dock，模型胶囊随之出现
          /** （重新）注册 dock 条目；jobs 服务晚到时带上它重挂一次。 */
          const mount = (jobs) => {
            currentJobs = jobs;
            if (disposeDock) disposeDock();
            const entryProps = (props) => ({
              ...props,
              jobs,
              actions,
              lang,
              t,
              models: dockServices ? dockServices.models : null,
              sessions: dockServices ? dockServices.sessions : null,
            });
            disposeDock = ctx.slots.inject(SLOT, () =>
              ctx.slots.register({ name: SLOT, id: TODO_ID, priority: TODO_PRIORITY, order: 0, locale: NS }, (props) =>
                h(StatusBoundary, { fallbackProps: entryProps(props) }, h(StatusDock, entryProps(props)))),
            );
          };
          mount(undefined);
          ctx.effect(
            () => () => {
              alive = false;
            },
            PLUGIN_ID + ': lifetime',
          );
          ctx.inject(['jobs'], (scope) => {
            mount(scope.jobs);
            return () => {
              if (alive) mount(undefined);
            };
          });
          // 对话流中的子智能体工具卡（keyed 命中替换内置 DetailsRow；出错时它接管）。
          ctx.slots.inject('tool.call.toolview', () => {
            ctx.slots.register({ name: 'tool.call.toolview', key: 'subagent', priority: -1, locale: NS }, (props) => h(SubagentToolRow, { ...props, lang }));
            ctx.slots.register({ name: 'tool.call.toolview', key: 'subagent_fork', priority: -1, locale: NS }, (props) => h(SubagentToolRow, { ...props, lang }));
          });
          // 会话时间线里的回合触发标记（团队消息、子智能体结算…）：keyed 接管，
          // 事件带上发送者的头像脸（九色板取色）与身份（senderSessionId ↔ 会话标题）。
          ctx.slots.inject('conversation.chat.node', () => {
            ctx.slots.register({ name: 'conversation.chat.node', key: 'turn-trigger', priority: -1, locale: NS }, (props) => h(TriggerNode, props));
          });
          // 权限模式触发器配色：同格更优优先级胜出，原样渲染被遮蔽的宿主条目，外面套一层上色属性。
          ctx.slots.inject(PERMISSION_SLOT, () => {
            const PermissionSeat = (props) => renderPermissionSeat(props, ctx, PermissionSeat);
            try {
              // 不写 id：与宿主条目落进同一个选举格（同模型座位）。
              return ctx.slots.register({ name: PERMISSION_SLOT, priority: -2, order: 0, locale: PERMISSION_LOCALE }, PermissionSeat);
            } catch (error) {
              console.error('[' + PLUGIN_ID + '] permission seat registration failed', error);
              return undefined;
            }
          });
          // 回合收尾扩展位实验（v0.2.5/0.2.6）已撤：每个完成回合的收尾行都会出现一枚
          // 悬空的刷新图标，观感突兀；刷新按钮回到 dock 行最左（见 StatusRow）。
          // 模型目录服务到位后：① dock 重挂出「模型」胶囊（100% 可靠的入口）；
          // ② 尝试替换 composer 自带的模型座位（同一份目录状态，双入口即时同步）。
          // 座位槽位的选举由宿主控制、逐页表现不一——dock 胶囊是保底入口。
          const setupModelServices = (models, sessions) => {
            dockServices = { models, sessions };
            mount(currentJobs);
            // 账本诊断：座位键的弃用事件 + 双视图（赢家/全量）实时进 dock 行。
            try {
              if (typeof ctx.slots.onEntryError === 'function') {
                ctx.slots.onEntryError((key, registration, error, info) => {
                  if (String(key).indexOf('conversation.input.model') < 0) return;
                  SEAT_DEBUG.state = info && info.abdicated ? 'abdicated' : 'entry-error';
                  SEAT_DEBUG.detail = String(error && error.message || error).slice(0, 90);
                });
              }
            } catch (diagError) {
              /* 诊断失败不影响主流程 */
            }
            const mountModelSeat = () => {
              ctx.slots.inject('conversation.input.model', () => {
                try {
                  // 不写 id：与宿主条目同样由系统生成 id → 落进同一个选举格，
                  // priority -1 即可压过宿主（若写不同 id，会各自成格、宿主先注册先赢）。
                  const disposeSeat = ctx.slots.register(
                    {
                      name: 'conversation.input.model',
                      priority: -2,
                      order: 0,
                      locale: NS,
                      inject: (sessionId) => {
                        let directory;
                        let seatAvailable = false;
                        let seatFailed = false;
                        try {
                          directory = models.directoryFor(sessionId);
                          seatAvailable = sessions.subagentAddress(sessionId) === undefined;
                        } catch (injectError) {
                          SEAT_DEBUG.state = 'inject-fail';
                          SEAT_DEBUG.detail = String(injectError && injectError.message || injectError).slice(0, 90);
                          directory = undefined;
                          seatAvailable = true;
                          seatFailed = true;
                        }
                        return {
                          available: seatAvailable,
                          seatFailed,
                          directory: seatAvailable && !seatFailed ? directory.store : undefined,
                          load: () => {
                            if (seatAvailable && directory) directory.load().catch(() => { /* 面板内呈现 */ });
                          },
                          resolveText: (text) => badgeText(ctx.locale && typeof ctx.locale.resolveText === 'function' ? ctx.locale.resolveText : undefined, text),
                          select: (selection) => (seatAvailable && directory ? directory.select(selection) : Promise.resolve(undefined)),
                        };
                      },
                    },
                    (props) => h(ModelSeat, props),
                  );
                  SEAT_DEBUG.state = 'registered';
                  try {
                    const dump = (list) => (list || []).map((e) => {
                      const o = e.options || {};
                      return (o.id === undefined ? '∅' : String(o.id)) + '/p' + (o.priority === undefined ? '?' : o.priority);
                    }).join('|');
                    SEAT_DEBUG.ledger = ('win[' + dump(ctx.slots.entriesOfSlot('conversation.input.model')) + '] all[' + dump(ctx.slots.entries('conversation.input.model')) + ']').slice(0, 110);
                  } catch (diagError) {
                    /* 诊断失败不影响主流程 */
                  }
                  return disposeSeat;
                } catch (error) {
                  SEAT_DEBUG.state = 'reg-error';
                  SEAT_DEBUG.detail = String(error && error.message || error).slice(0, 90);
                  console.error('[' + PLUGIN_ID + '] model seat registration failed', error);
                  return undefined;
                }
              });
            };
            try {
              mountModelSeat();
            } catch (seatError) {
              SEAT_DEBUG.state = 'reg-error';
              SEAT_DEBUG.detail = String(seatError && seatError.message || seatError).slice(0, 90);
              console.error('[' + PLUGIN_ID + '] model seat registration failed', seatError);
            }
          };
          try {
            setupModelServices(ctx.modelDirectories, ctx.sessions);
          } catch (error) {
            SEAT_DEBUG.state = 'svc-error';
            SEAT_DEBUG.detail = String(error && error.message || error).slice(0, 90);
            ctx.inject(['modelDirectories', 'sessions'], (scope) => setupModelServices(scope.modelDirectories, scope.sessions));
          }
        },
      };
    },
  });
})();
