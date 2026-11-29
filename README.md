# DSH-Zui

**ZCode 风格的 DeepSeek Harness 界面增强包**：把 composer 的模型选择器换成 ZCode 双栏面板与思考强度滑杆，给权限模式档位上 ZCode 的配色，把输入框上方的待办面板换成会出会退的状态胶囊，给子智能体加上九色头像、实时卡片与命令目录。

<p align="center">
  <img src="assets/model-picker.png" width="46%" alt="模型选择面板：双栏 provider/模型 + 思考强度滑杆 + 智能体团队协作开关" />
</p>
<p align="center">
  <img src="assets/activity-capsule.png" width="30%" alt="活动胶囊：子智能体在跑时「活跃中」，点开是运行名册" />
  &nbsp;
  <img src="assets/turn-summary.png" width="30%" alt="活动全部结束后的「已完成」总结：本轮用量 + 已结束的子智能体 + 目录入口，常驻" />
</p>

A ZCode-style UI pack for [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness):
a two-pane model picker with the thought-effort slider, the agent-team switch, ZCode-colored
permission modes, an animated status capsule row (live agents → turn summary), and a command
directory — all pure client UI.

> 配图均由本插件渲染：除权限配色图是真机上只裁下触发器的截图外，其余以示例数据渲染，
> 不含任何真实会话内容。

> **ZCode 开源移植声明**：模型选择双栏面板、思考强度滑杆（渐变、气泡流动、档位圆点、白色滑块）、
> 模型切换 Toast、权限模式配色规则、子智能体头像九色板与脸部动作、状态胶囊及其出退场动效均改编自
> 智谱开源的 ZCode（[zai-org/ZCode](https://github.com/zai-org/ZCode)，Apache-2.0），
> 详见 [NOTICE.md](NOTICE.md)。

## 功能

### 模型选择面板（替换 composer 自带的「选择模型」）

- **ZCode 双栏**：左列 provider（账号优先排序），右列模型与视觉徽标；与 `/model` 弹窗共享同一份
  会话目录状态，两边即时同步
- **思考强度滑杆**（ZCode `composer-thought-slider` 移植）：最高档蓝→绿渐变淡入、气泡流动、
  档位圆点、白色滑块；GLM FlashX / Highspeed 自动走蓝→紫变体
- **拖动即所见**：拖动过程滑块完全跟手，松手才提交，面板保持打开方便比较档位；提交失败自动
  回弹并提示
- **切换提示**：换模型后顶部居中弹出「已从 X 切换至 Y」（文案取自 ZCode 规格），3 秒自动消失（时长为本插件自定）
- 底部同时提供**智能体团队协作**开关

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
  - **子智能体目录**：可逐层展开嵌套目录，点行跳转子会话
  - **工作流目录**：本会话的工作流运行与成员进度
  - **命令目录**：会话里全部运行命令（运行中呼吸灯 + 命令文本），最近 7 条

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

卸载：**插件管理**里移除，或 `dsh plugin --profile <你的 profile> remove dsh-pulse`
（`dsh-pulse` 是本插件的安装标识 / npm 包名，展示名为 DSH-Zui）。卸载或禁用后内置面板原样回来。

## 工作原理

零构建；运行时只依赖 DSH 下发的 React（声明为 `peerDependencies`，不需要自己安装），按官方插件
规范不引入 Harness Client 包。Host 半边是空实现，全部功能在 `client.js`。

| 接管点 | 机制 |
| --- | --- |
| 待办面板 | 内置待办面板注册在 list slot `conversation.input.dock`（id `todo`）；本插件用同一 id + 更低 priority 干净遮蔽，出错自动回退 |
| 模型选择 | 接管 slot `conversation.input.model` 的座位选举（priority −2），复用宿主 `modelDirectories` 服务的同一份会话目录；接管失败时条目弃用，内置选择器顶回 |
| 权限模式配色 | 在 slot `conversation.input.permission` 的同一选举格里以更优优先级胜出，原样渲染被遮蔽的宿主条目（透传它的 hook / select / locale），只套一层 `data-dsc-perm`；出错即让位 |
| 工具卡 / 触发标记 | keyed 接管 `tool.call.toolview` 的 `subagent` / `subagent_fork` 与 `conversation.chat.node` 的 `turn-trigger` |
| 命令目录 | 折叠对话快照里的 `tool-call` 根节点（运行中 + 已完成），本地纯函数选择器，按快照身份缓存 |

全部数据来自 DSH 现成的客户端标准来源，不新增 RPC，不碰模型上下文：待办
（`useProjection("todos")`）、子智能体（`subagentCatalog` 投影 + `useSessions` 摘要）、
运行状态与权限模式（`useSessionStatus`、`useProjection("permissions")`）、工作流（`workflow-run` 节点）、
回合时间线（对话快照的 `timeline`：每个回合的起止与状态，以及最近一条真实用户消息所在的回合）、
后台任务（`ctx.jobs`，可选）、模型目录（`ctx.modelDirectories`，可选）。
总结不靠页面内存：从持久数据推导——目录投影没有数量上限、刷新和重启后都在；子智能体按派发调用的回合
（或创建时间落在哪个回合）分成「本轮」与「历史」，真实用户消息所在的回合是边界（系统续跑开的回合不推进它）。
`jobs` 服务到位或撤离时 dock 条目只重渲染、不重挂。
浮层用 JS 实测定位：打开期间冻结水平位置与宽度，内容变高时底边仍贴着触发器；打开时焦点移入面板，
关闭后还给触发器。

## 兼容性

在 DeepSeek Harness **0.2.2-rc.5**（Desktop，Windows）上开发并实测；遮蔽机制与标准 props 自
0.2.2-rc.1 起一致。`jobs`、`modelDirectories`、`remote`、`sidebarRight` 都是可选服务：缺席的
宿主上对应功能（后台任务名册、模型面板、停止子智能体、右侧边栏跳转）不出现或退回内置实现，
其余部分照常。停止子智能体优先走 `subagents.interruptByUser`（rc.5+），旧版自动退回
`interruptByParent`。

## 已知限制

- **跑起来的子智能体不区分「失败」和「被取消」**：投影只提供上一轮是否正常完成，两类都显示为「已结束」，
  总结里计入「已停止」；只有派发本身就失败的调用（回执 isError、没有子会话）才记「失败」
- **运行中的成员不封顶**：名册只在「已结束」上有名额（补足到共 7 行）；同时在跑的成员再多也全部列出
- **头像最多 3 枚**：更多的运行中子智能体不进头像堆，也没有溢出计数
- **命令目录只列最近 7 条**：更早的命令暂不入册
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
不需要安装 DSH。`ZUI_CLIENT=<路径>\client.js` 可以把被测对象指向任意副本（比如新 clone 的那一份）。

| 套件 | 覆盖 |
| --- | --- |
| `test-dock.cjs` | 活动胶囊三态与出退场编排、总结常驻（下一轮只收明细、页面加载 / 重挂不播入场）、本轮 / 历史的划分（真实用户消息边界、系统续跑、滚出窗口、重新派发、派发失败）、浮层定位与跟随、前台 / 后台任务判别、`jobs` 服务晚到与撤离 |
| `test-tool.cjs` / `test-toolcard.cjs` | 瓦片脸动作、子智能体工具卡的状态来源与到场动画 |
| `test-perm.cjs` | 权限触发器四档配色（明 / 暗）、透传与出错让位 |
| `test-model.cjs` | 模型面板结构、滑杆渐变与键盘焦点环、切换 Toast 的计时、浮层焦点 |
| `lint.cjs`（门禁） | 字典中英对齐、没人用的 key / CSS 类、引用了不存在的 key |

每套结尾都会断言页面没有未捕获的错误，渲染崩溃不会被「PASS」掩盖。`node test/shots.cjs` 以示例数据
重新生成配图到 `test/shots/`。

## 许可与致谢

MIT，见 [LICENSE](LICENSE)。

模型选择双栏面板、思考强度滑杆（含渐变/气泡/档位动画）、模型切换 Toast、权限模式配色规则、
子智能体头像九色板与脸部动作、状态胶囊及其出退场动效的视觉设计改编自 ZCode
（[zai-org/ZCode](https://github.com/zai-org/ZCode)，Apache-2.0），详见 [NOTICE.md](NOTICE.md)。
