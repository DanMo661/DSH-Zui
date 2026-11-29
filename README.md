# DSH-Zui

**ZCode 风格的 DeepSeek Harness 界面增强包**：把 composer 的模型选择器换成 ZCode 双栏面板与思考强度滑杆，给权限模式档位上 ZCode 的配色，把输入框上方的待办面板换成会出会退的状态胶囊，给子智能体加上九色头像、实时卡片与命令目录，并在模型触发器旁显示 GLM Coding Plan 的额度圆环。

<p align="center">
  <img src="assets/model-picker.png" width="46%" alt="模型选择面板：双栏 provider/模型 + 思考强度滑杆 + 智能体团队协作开关" />
  &nbsp;
  <img src="assets/quota-ring.png" width="30%" alt="额度圆环：模型触发器左侧显示 5 小时窗口已用 34%，悬浮面板列出 5 小时 / 每周 / 工具三个窗口、进度条与重置时间" />
</p>
<p align="center">
  <img src="assets/activity-capsule.png" width="30%" alt="活动胶囊：子智能体在跑时「活跃中」，点开是运行名册" />
  &nbsp;
  <img src="assets/turn-summary.png" width="30%" alt="活动全部结束后的「已完成」总结：本轮用量 + 已结束的子智能体 + 目录入口，常驻" />
</p>

A ZCode-style UI pack for [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness):
a two-pane model picker with the thought-effort slider, the agent-team switch, ZCode-colored
permission modes, an animated status capsule row (live agents → turn summary), a command
directory, and a GLM Coding Plan quota ring next to the model trigger. The UI is pure client
code; the only Host-side piece is one authenticated route that fetches the quota with an API key
that never leaves the Host process.

> 配图均由本插件渲染：除权限配色图是真机上只裁下触发器的截图外，其余以示例数据渲染，
> 不含任何真实会话内容。

> **ZCode 开源移植声明**：模型选择双栏面板、思考强度滑杆（渐变、气泡流动、档位圆点、白色滑块）、
> 模型切换 Toast、权限模式配色规则、子智能体头像九色板与脸部动作、状态胶囊及其出退场动效、额度圆环的几何均改编自
> 智谱开源的 ZCode（[zai-org/ZCode](https://github.com/zai-org/ZCode)，Apache-2.0），
> 详见 [NOTICE.md](NOTICE.md)。

## 功能

### 模型选择面板（替换 composer 自带的「选择模型」）

- **ZCode 双栏**：左列 provider（账号优先排序），右列模型与视觉徽标；与 `/model` 弹窗共享同一份
  会话目录状态，两边即时同步
- **思考强度滑杆**（ZCode `composer-thought-slider` 移植）：最高档蓝→绿渐变淡入、气泡流动、
  档位圆点、白色滑块；GLM FlashX / Highspeed 走高速档变体——填充条在所有档位都是蓝色（blue-500），
  只有最高档叠上蓝→紫渐变
- **切换不闪不晃**：面板打开期间换模型、换档位，浮层纹丝不动。切换后宿主会在后台重拉一遍模型列表，
  已有列表时不再显示「正在刷新模型列表…」那一行（它会把列表顶下去再弹回来，是晃动的真因）；
  提交期间行不变灰、焦点不丢（`aria-disabled` + 点击守卫防重复提交，进行中的那一行用行内 spinner 提示）；
  档位名在触发器里占固定宽度，换档位时触发器一个像素都不挪
- **拖动即所见**：拖动过程滑块完全跟手，松手才提交，面板保持打开方便比较档位；提交失败自动
  回弹并提示
- **切换提示**：换模型后顶部居中弹出「已从 X 切换至 Y」（文案取自 ZCode 规格），3 秒自动消失（时长为本插件自定）
- 底部同时提供**智能体团队协作**开关

### 额度圆环（模型触发器左侧）

- **只在走 GLM Coding Plan 路由时出现**：当前会话选中的 provider id 含 `coding`（如 `zai-coding-cn`）才请求数据、
  才画圆环；按量计费的 glm 路由和其它 provider 完全不渲染、零请求
- **数字 = 5 小时窗口的已用百分比**，弧长与之相同。环的几何借 ZCode 的 context 环（viewBox 24 / r 10 / stroke 4），
  缩到 18px；色彩按已用比例分三档（本插件自定）：<60% 绿、60–85% 黄、≥85% 红，取 DSH 的 state 色
- **盒子恒定**：圆环是固定的 ghost 按钮，数字槽按最宽的「100%」占位——加载中、个位数、三位数之间宽度一个像素
  都不动；composer 行宽 ≤ 420px 时只留环、不显示数字
- **悬停 / 键盘聚焦 / 点击**都能打开面板：悬停打开的移开即收，在面板里点过一下就钉住。面板是标题 + 套餐档位徽标 +
  刷新按钮，状态行（「更新于 HH:mm」，数据过期时换成「数据可能过期 · 缓存于 HH:mm」），5 小时 / 每周 / 工具（月）
  各一行（缺的窗口不画）——大号已用百分比 + 细进度条 + 重置时间（5 小时只给 `HH:mm`，周 / 工具只给「M月D日」），
  底部是「打开官方用量页」
- **状态**：首次加载中环变暗、无数字；上游失败但 Host 还有旧数据时照常显示，面板里标过期；没有任何数据时的失败
  是环变暗 + 感叹号（悬停 title 是错误信息）；凭据未配置或两条路由都不在时不渲染
- **刷新节奏**：页面可见且活跃时 60 秒一轮，闲置 5 分钟降到 5 分钟一轮，页面隐藏即停；失败按 30 / 60 / 120 / 300 秒
  退避。打开面板立即请求一次（受 Host 缓存约束），面板里的刷新按钮带 `?force=1`

### 状态胶囊行（替换输入框上方的内置待办面板）

- 左侧**待办胶囊**：`处理中 2/5`，点开完整待办列表（进行中是旋转弧线，自动滚动定位）
- **活动胶囊**只在有东西可看时出现（ZCode `ConversationStatusPanel` 的「明细 / 历史」模型）：
  - **活跃中 N**：有子智能体 / 后台任务 / 工作流在跑时出现，头像堆是最多 3 枚运行中的子智能体
    （超出部分不显示）；点开是运行名册——运行中的子智能体（耗时 + 停止）、后台任务、
    运行中的命令全部列出，本轮已结束的成员补足到共 7 行，超出部分不渲染也不滚动
  - **已完成 N**：活动全部停下就出现（不等回合收尾），并且**跟待办胶囊一样常驻**——下一条消息
    只把明细收进历史，刷新页面、切走再切回都还在。N = 本轮成功的 + 更早成功的子智能体与工作流；
    本轮有失败显示「失败 N」，只有被停掉的显示「已停止 N」；点开是本轮用量小结与本轮已结束的明细，
    更早的成功单独一行
  - **只剩历史目录**：更早跑过子智能体 / 工作流、本轮什么都没用时，胶囊停在「已完成 N」（没有成功项
    就是 0），点开只有目录入口
  - **什么都不画**：从没出现过活动就没有胶囊（更早只有后台任务的也不画）
- **出会退**：状态切换时胶囊从输入框下方弹上来（位移 32px、缩放 .96→1、260ms），退场沉回输入框
  之下（180ms）——ZCode `ConversationBottomDockTransition` 的参数；页面加载 / 切会话时直接就位、
  不播入场（`AnimatePresence initial={false}`）；`prefers-reduced-motion` 下不动画
- 底部三个目录入口（胶囊在时可用）：
  - **子智能体目录**：可逐层展开嵌套目录，点行跳转子会话；列表限高 7 行（335px），超出在列表内滚动，标题行不动
  - **工作流目录**：本会话的工作流运行与成员进度
  - **命令目录**：对话窗口里的全部运行命令（运行中呼吸灯 + 命令文本），新的在前；列表同样限高 7 行、内部滚动，
    入口上显示总数

前台 shell 调用不算活动（宿主把每条命令都登记成一条任务）：否则每跑一条命令，胶囊就弹上来又沉下去。

### 权限模式配色（ZCode `display.tsx` 的规则）

composer 左下角的权限档位按当前模式着色，文字与图标同色，悬停与展开都不回退：

| 模式 | 颜色（浅色 / 深色） | 依据 |
| --- | --- | --- |
| 完全权限 | `#e07b00` / `#ff8a30` | ZCode 高权限档的 `--color-warning`（原配） |
| 工作区内修改 | `#0066dd` / `#80beff` | 对应 ZCode guarded 档的 `--color-icon-blue` |
| 仅可查看 | `#1e8a3e` / `#46bf72` | ZCode 无对应彩色档，自定：`--color-success`（最安全） |
| 自动审查 | `#9e77ed` / `#a888f2` | ZCode 无对应彩色档，自定：`--color-terminal-bright-magenta` |

宿主自定义的其他预设不着色；触发器本身仍是宿主组件，本插件只在同一选举格里以更优优先级
包一层 `data-dsc-perm` 供 CSS 上色；本插件这一层出任何错都会让位，宿主触发器原样复位。

<p>
  <img src="assets/permission-modes.png" width="170" alt="四种权限模式的触发器配色：完全权限橙、工作区内修改蓝、仅可查看绿、自动审查紫（真机截图）" />
</p>

### 对话流增强

- **子智能体工具卡**：接管时间线里的 `subagent` / `subagent_fork` 卡片，头像 + 实时状态 + 计时。
  派发那一刻卡片从下方 4px 浮现（ZCode `.wf-arrive`，200ms）；回执到达不等于干完——卡片跟着
  子会话的真实运行状态走，停下了才换成完成态。刷新页面加载的历史卡是完成态，不动画
- **回合触发标记**：团队消息、子智能体结算等触发徽标带上发送者的九色头像脸与会话名

### 一眼可辨的头像

每个子智能体按会话 id 稳定取色（ZCode 同款九色）——名册、胶囊头像堆、时间线卡片、触发标记里
同一个智能体恒定同色。运行中的脸按 ZCode `startFaceMotion` 的原样动作盯着活干：眨眼、左右巡视、
偶尔换成专注 / 疑惑的表情；已完成是 happy 眼 + 绿色对勾，异常结束是 pill 眼 + 灰色方块，静止不动。

### 失败兜底

面板渲染出错时先由插件自己的兜底胶囊接管（8 秒自动重试真实 UI）；兜底再崩才由内置面板回位。
最坏情况只是回到原样，功能不丢。

## 安装

### 方式 A：让 DSH 会话里的 Agent 装

```
请用 plugin_manager 的 install_bundle 安装 https://github.com/DanMo661/DSH-Zui
```

### 方式 B：图形界面

**插件管理 → 添加插件**，粘贴 Git 仓库地址、npm 包名或本地目录。

### 方式 C：`dsh` 命令行（安装时提供了 `dsh` 命令的话）

```bash
# GitHub 仓库
dsh plugin --profile <你的 profile> add github:DanMo661/DSH-Zui
# 本地目录
dsh plugin --profile <你的 profile> add link:<本目录的绝对路径>
```

`dsh plugin` 后面就是 pnpm 的参数；Desktop 的 profile 名为 `desktop`，需要先打开过一次 DSH。
安装后**重启 DSH**（Host 要加载新的 Loader 条目），再**刷新页面**。

额度圆环依赖 Host 侧的一条路由（见「工作原理 › 额度路由」）：

- 已经装了第三方的 `dsh-glm-quota-dock`：它注册的 `/api/glm-quota` 与本插件的路由 payload 同形，圆环会退而用它，
  所以升级本插件后**刷新页面就能看到**；重启 DSH 之后改走本插件自己的路由
- 没装它：要先**重启 DSH** 让本插件的 Host 半部加载，圆环才会出现（在那之前两条路由都是 404，圆环不画）
- 两者可以共存，各画各的，互不影响

卸载：**插件管理**里移除，或 `dsh plugin --profile <你的 profile> remove dsh-pulse`
（`dsh-pulse` 是本插件的安装标识 / npm 包名，展示名为 DSH-Zui）。卸载或禁用后内置面板原样回来。

## 工作原理

零构建；运行时只依赖 DSH 下发的 React（声明为 `peerDependencies`，不需要自己安装），按官方插件
规范不引入 Harness Client 包。界面全部在 `client.js`；`index.js` 是 Host 半部，只做一件事——
代浏览器去查 GLM Coding Plan 的额度（见下面的「额度路由」）。

| 接管点 | 机制 |
| --- | --- |
| 待办面板 | 内置待办面板注册在 list slot `conversation.input.dock`（id `todo`）；本插件用同一 id + 更低 priority 干净遮蔽，出错自动回退 |
| 模型选择 | 接管 slot `conversation.input.model` 的座位选举（priority −2），复用宿主 `modelDirectories` 服务的同一份会话目录；接管失败时条目弃用，内置选择器顶回 |
| 额度圆环 | 长在模型座位里（触发器左侧）；数据来自 Host 半部注册的 `GET /api/dsh-pulse/quota`，这条路由 404 / 非 JSON / 未配置时退回同形的 `/api/glm-quota` |
| 权限模式配色 | 在 slot `conversation.input.permission` 的同一选举格里以更优优先级胜出，原样渲染被遮蔽的宿主条目（透传它的 hook / select / locale），只套一层 `data-dsc-perm`；出错即让位 |
| 工具卡 / 触发标记 | keyed 接管 `tool.call.toolview` 的 `subagent` / `subagent_fork` 与 `conversation.chat.node` 的 `turn-trigger` |
| 命令目录 | 折叠对话快照里的 `tool-call` 根节点（运行中 + 已完成），本地纯函数选择器，按快照身份缓存 |

除额度外，数据全部来自 DSH 现成的客户端标准来源，不新增 RPC，不碰模型上下文：待办
（`useProjection("todos")`）、子智能体（`subagentCatalog` 投影 + `useSessions` 摘要）、
运行状态与权限模式（`useSessionStatus`、`useProjection("permissions")`）、工作流（`workflow-run` 节点）、
回合时间线（对话快照的 `timeline`：每个回合的起止与状态，以及最近一条真实用户消息所在的回合）、
后台任务（`ctx.jobs`，可选）、模型目录（`ctx.modelDirectories`，可选）。
总结不靠页面内存：从持久数据推导——目录投影没有数量上限、刷新和重启后都在；子智能体按派发调用的回合
（或创建时间落在哪个回合）分成「本轮」与「历史」，真实用户消息所在的回合是边界（系统续跑开的回合不推进它）。
`jobs` 服务到位或撤离时 dock 条目只重渲染、不重挂。
浮层用 JS 实测定位，位置直接写进 style（不经 React 状态：内容变高、触发器移动的当帧就位，不会先画一帧
「底边脱开再跳回」）：打开期间钉住宽度；锚点只是变宽变窄时浮层不挪（居中的胶囊看中点、贴右的模型触发器
看右沿），真正平移（窗口缩放、侧栏开合、上方行数增减）时才跟随；内容变高时底边仍贴着触发器。
打开时焦点移入面板，关闭后还给触发器。

### 额度路由（Host 半部）

`index.js` 用 `connection.fetch.register` 注册一条经鉴权的精确路由 `GET /api/dsh-pulse/quota[?force=1]`
（在 `/api` 信任栅栏与浏览器鉴权之后，只有 owner 可达；`?force=1` 绕过 Host 缓存）。它在 Host 进程内按引用名从
DSH 的凭据服务解析 API key（默认 `ZAI_CODING_CN_API_KEY`，与 `zai-coding-cn` 路由读的是同一条），调官方的
`GET {endpoint}/api/monitor/usage/quota/limit`，把结果以 JSON 下发。**key 不出 Host 进程**：不进 payload、日志或
错误文本（上游若把 key 回显进数据，也一律脱敏成 `[redacted]`）。60 秒内存缓存（下限 30 秒）+ 并发去重；上游失败
时回上一次成功的旧数据并标 `stale`。响应恒为 HTTP 200、`cache-control: no-store`：

| 情形 | payload |
| --- | --- |
| 新鲜成功 | `{ ok:true, configured:true, quota, fetchedAt, cached:false }` |
| 命中缓存 | 同上，`cached:true`（`fetchedAt` 仍是上次成功拉取的时刻） |
| 上游失败有缓存 | 上次成功 payload + `cached:true, stale:true, lastError` |
| 上游失败无缓存 | `{ ok:false, configured:true, error, fetchedAt }` |
| 凭据未配置 / 凭据服务不可用 | `{ ok:false, configured:false, error, fetchedAt }` |

`quota` 原样透传上游的 `data`（`limits` 数组 + `level`）。插件条目的 `config`：

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `endpoint` | `https://open.bigmodel.cn` | 上游站点；必须是 http(s) URL，尾部斜杠会去掉 |
| `apiKeyRef` | `ZAI_CODING_CN_API_KEY` | 凭据引用名（环境变量名风格） |
| `minIntervalSec` | `60` | Host 缓存的新鲜期（秒）；低于 30 按 30 算 |
| `apiKey` | 无 | 内联 key，仅作兜底、不推荐（明文进配置，加载时会 warn）；设了就不再问凭据服务 |

非法配置会让 Host 半部加载失败并给出明确信息（界面其余部分不受影响）；`connection` 服务缺席时只是
`console.warn` 一次、不注册路由。Host 半部随 Loader 条目加载，所以**改动它需要重启 DSH**。

## 兼容性

在 DeepSeek Harness **0.2.2-rc.5**（Desktop，Windows）上开发并实测；遮蔽机制与标准 props 自
0.2.2-rc.1 起一致。`jobs`、`modelDirectories`、`remote`、`sidebarRight` 都是可选服务：缺席的
宿主上对应功能（后台任务名册、模型面板、停止子智能体、右侧边栏跳转）不出现或退回内置实现，
其余部分照常。停止子智能体优先走 `subagents.interruptByUser`（rc.5+），旧版自动退回
`interruptByParent`。额度圆环还需要 Host 侧的 `connection` 与 `credentials` 服务（DSH 标配）：它们缺席时
Host 半部只是不激活，浏览器侧完全不受影响。

## 已知限制

- **跑起来的子智能体不区分「失败」和「被取消」**：投影只提供上一轮是否正常完成，两类都显示为「已结束」，
  总结里计入「已停止」；只有派发本身就失败的调用（回执 isError、没有子会话）才记「失败」
- **运行中的成员不封顶**：名册只在「已结束」上有名额（补足到共 7 行）；同时在跑的成员再多也全部列出
- **头像最多 3 枚**：更多的运行中子智能体不进头像堆，也没有溢出计数
- **命令目录只覆盖对话窗口**：列出窗口里的全部命令（新的在前，列表限高 7 行、内部滚动）；对话快照是分页窗口，
  滚出去的更早命令要先把对话往上翻加载出来才会出现——这本身不多发请求
- **额度圆环只认 provider id 含 `coding` 的路由**：按量计费的 glm 路由不显示；环上的数字只取 5 小时窗口，周 / 工具
  额度只在面板里看
- **没有重置卡**：ZCode 的「正在重置 / 一键重置」依赖 ZCode 登录 JWT + 业务 JWT，仅凭 API key 调不了，这里不做
  （数据结构里给 `resets` 留了位，恒为 null）；面板里给的是官方用量页入口
- **额度数据来自上游接口，套餐形状变了就不画**：按官方 `quota/limit` 响应认 5 小时 / 周 / 工具三个窗口，一个都
  认不出时圆环不出现；上游接口没有在本仓库里对着真实账号验证过，字段以官方为准
- **目录入口随胶囊出现**：从没出现过活动就没有胶囊，三个目录要等胶囊出现（有活动或在总结态）才能进
- **更早成功的工作流只算对话窗口里的**：对话快照是分页窗口（刷新后带回最近约 2 个回合、上限 500 条
  消息），更早的工作流运行滚出窗口后不再计数。子智能体不受影响——目录投影是完整的，「已完成 N」里的
  子智能体数刷新前后一致
- **后台任务名册是宿主进程内存**：刷新页面还在，重启 DSH 后清空——此前成功结束的后台任务不再计入
- **对话窗口从回合中间开始时**（单回合超过 500 条消息）：更早的分不清属于哪个回合，一律算本轮
- **触发标记的时间格式在加载时取定**：运行中切换 DSH 语言后，其余文案跟着语言即时切换，
  只有回合触发徽标上的时间要刷新后才换成新格式
- **超时后被「提升」为后台的前台命令**：结算 5 秒后才计入活动（给任务行留出比工具结果晚结的余量）
- **任务与工具调用按命令全文对账**：宿主没有暴露两者的 id 关联。`run_in_background` 的调用优先
  认领，但同一条命令在几秒内既跑后台又跑前台、且后台调用已不在对话窗口里时，仍可能归错
- **Goal 条不在同一行**：自带的目标条（`/goal`）仍在胶囊行下方

## 开发与测试

零构建：改 `client.js` 保存即可（已安装的副本由 DSH 的 HMR 热更新）。仓库自带一套离线测试台
（`test/`，不进发布包）：

```bash
node test/run.cjs
```

需要 Node ≥ 20 和本机的 Chrome / Edge（不在常见位置时用 `ZUI_CHROME` 指定可执行文件）。测试页用
React 18 的 UMD 构建，缺失时会从 CDN 下载到 `test/vendor/`；宿主服务全部由 `test/harness.js` 模拟，
不需要安装 DSH，额度路由由测试台里的 `window.fetch` 替身接管（不碰真实网络）。`ZUI_CLIENT=<路径>\client.js`
可以把被测对象指向任意副本（比如新 clone 的那一份），`ZUI_HOST=<路径>\index.js` 同理指向 Host 半部。

| 套件 | 覆盖 |
| --- | --- |
| `test-host.cjs` | Host 半部（纯 Node，不需要浏览器）：Config 校验与默认值、路由注册与 connection 缺席时的降级、key 解析与请求头、五种 payload、缓存 / 最小间隔 / 并发去重、超时与非 200 / 业务失败的降级、key 不泄漏（哨兵 key） |
| `test-dock.cjs` | 活动胶囊三态与出退场编排、总结常驻（下一轮只收明细、页面加载 / 重挂不播入场）、本轮 / 历史的划分（真实用户消息边界、系统续跑、滚出窗口、重新派发、派发失败）、浮层定位与跟随（含逐帧取证：内容变高不脱开、横向平移跟随）、前台 / 后台任务判别、`jobs` 服务晚到与撤离、目录视图限高 7 行与命令目录全量 |
| `test-quota.cjs` | 额度圆环：出现条件与两条路由的先后 / 回退、环的数字与弧长、三档颜色、面板行与重置时间格式（含跨天的 5 小时、h23）、缺窗口 / 缺字段、stale / 错误 / 未配置、盒子恒定与面板不横移（含窄 composer）、用量页入口、悬停 / 聚焦 / 点击、刷新节奏与失败退避 |
| `test-tool.cjs` / `test-toolcard.cjs` | 瓦片脸动作、子智能体工具卡的状态来源与到场动画 |
| `test-perm.cjs` | 权限触发器四档配色（明 / 暗）、透传与出错让位 |
| `test-model.cjs` | 模型面板结构、滑杆渐变（普通 / 高速档）与键盘焦点环、切换 Toast 的计时、浮层焦点；真机几何（触发器贴右）下打开面板切换模型 / 档位的逐帧取证：浮层不挪、行不变灰、焦点不丢、不重复提交、面板变矮不脱开、横向平移跟随 |
| `lint.cjs`（门禁） | 字典中英对齐、没人用的 key / CSS 类、引用了不存在的 key |

每套结尾都会断言页面没有未捕获的错误，渲染崩溃不会被「PASS」掩盖。`node test/shots.cjs` 以示例数据
重新生成配图到 `test/shots/`。

## 许可与致谢

MIT，见 [LICENSE](LICENSE)。

模型选择双栏面板、思考强度滑杆（含渐变/气泡/档位动画）、模型切换 Toast、权限模式配色规则、
子智能体头像九色板与脸部动作、状态胶囊及其出退场动效、额度圆环的几何改编自 ZCode
（[zai-org/ZCode](https://github.com/zai-org/ZCode)，Apache-2.0），详见 [NOTICE.md](NOTICE.md)。
Host 侧额度路由的做法参考了 [Everglow28/dsh-glm-quota-dock](https://github.com/Everglow28/dsh-glm-quota-dock)（MIT），
面板里「打开官方用量页」的地址与打开方式也与它一致。
