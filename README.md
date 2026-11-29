# DSH-Zui

**ZCode 风格的 DeepSeek Harness 界面增强包**：把 composer 的模型选择器换成 ZCode 双栏面板与思考强度滑杆，把输入框上方的待办面板换成状态胶囊，给子智能体加上九色头像、实时卡片与命令目录。

<p align="center">
  <img src="assets/model-picker.png" width="72%" alt="模型选择面板：双栏 provider/模型 + 思考强度滑杆 + 智能体团队协作开关" />
</p>
<p align="center">
  <img src="assets/activity-capsule.png" width="30%" alt="活动胶囊：常驻名册 + 子智能体目录/命令目录" />
</p>

A ZCode-style UI pack for [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness):
a two-pane model picker with the thought-effort slider, the agent-team switch, a status
capsule row with a persistent subagent roster, and a command directory — all pure client UI.

> **ZCode 开源移植声明**：模型选择双栏面板、思考强度滑杆（渐变、气泡流动、档位圆点、白色滑块）、
> 子智能体头像九色板与状态胶囊均改编自智谱开源的 ZCode
> （[zai-org/ZCode](https://github.com/zai-org/ZCode)，Apache-2.0），详见 [NOTICE.md](NOTICE.md)。

## 功能

### 模型选择面板（替换 composer 自带的「选择模型」）

- **ZCode 双栏**：左列 provider（账号优先排序），右列模型与视觉徽标；与 `/model` 弹窗共享同一份
  会话目录状态，两边即时同步
- **思考强度滑杆**（ZCode `composer-thought-slider` 移植）：最高档蓝→绿渐变淡入、气泡流动、
  档位圆点、白色滑块；GLM FlashX / Highspeed 自动走蓝→紫变体
- **拖动即所见**：拖动过程滑块完全跟手，松手才提交，面板保持打开方便比较档位；提交失败自动
  回弹并提示
- 底部同时提供**智能体团队协作**开关

### 状态胶囊行（替换输入框上方的内置待办面板）

- 左侧**待办胶囊**：`处理中 2/5`，点开完整待办列表（进行中是旋转弧线，自动滚动定位）
- 右侧**活动胶囊**：最多 3 枚**运行中**子智能体的头像 + `活跃中 N`；点开是常驻名册——
  运行中的子智能体（耗时 + 停止）、后台任务、已结束的成员，名册封顶 7 行不滚动
- 全部完成时顶部显示各类用量小结；底部三个目录入口：
  - **子智能体目录**：可逐层展开嵌套目录，点行跳转子会话
  - **工作流目录**：本会话的工作流运行与成员进度
  - **命令目录**：会话里全部运行命令（运行中呼吸灯 + 命令文本），最近 7 条

### 对话流增强

- **子智能体工具卡**：接管时间线里的 `subagent` / `subagent_fork` 卡片，头像 + 实时状态 + 计时
- **回合触发标记**：团队消息、子智能体结算等触发徽标带上发送者的九色头像脸与会话名

### 一眼可辨的头像

每个子智能体按会话 id 稳定取色（ZCode 同款九色）——名册、胶囊头像堆、时间线卡片、触发标记里
同一个智能体恒定同色；运行中会眨眼，已完成带绿色对勾，异常结束是灰色方块。

### 失败兜底

面板渲染出错时先由插件自己的兜底胶囊接管（8 秒自动重试真实 UI）；兜底再崩才由内置面板回位。
最坏情况只是回到原样，功能不丢。

## 安装

### 方式 A：让 DSH 会话里的 Agent 装

```
请用 plugin_manager 的 install_bundle 安装 https://github.com/DanMo661/DSH-Zui
```

### 方式 B：`dsh` CLI（GitHub）

```bash
dsh plugin --profile <你的 profile> add github:DanMo661/DSH-Zui
```

### 方式 C：`dsh` CLI（本地目录）

```bash
dsh plugin --profile <你的 profile> add link:<本目录的绝对路径>
```

安装后**重启 DSH**（Host 要加载新的 Loader 条目），再**刷新页面**。
卸载：`dsh plugin --profile <你的 profile> remove dsh-pulse`（`dsh-pulse` 是本插件的安装标识/
npm 包名，展示名为 DSH-Zui）。卸载或禁用后内置面板原样回来。

## 工作原理

零构建、零依赖（只依赖 DSH 下发的 React；按官方插件规范不引入 Harness Client 包），Host 半边是
空实现，全部功能在 `client.js`。

| 接管点 | 机制 |
| --- | --- |
| 待办面板 | 内置待办面板注册在 list slot `conversation.input.dock`（id `todo`）；本插件用同一 id + 更低 priority 干净遮蔽，出错自动回退 |
| 模型选择 | 接管 slot `conversation.input.model` 的座位选举（priority −2），复用宿主 `modelDirectories` 服务的同一份会话目录；接管失败时条目弃用，内置选择器顶回 |
| 工具卡 / 触发标记 | keyed 接管 `tool.call.toolview` 的 `subagent` / `subagent_fork` 与 `conversation.chat.node` 的 `turn-trigger` |
| 命令目录 | 折叠对话快照里的 `tool-call` 根节点（运行中 + 已完成），本地纯函数选择器，按快照身份缓存 |

全部数据来自 DSH 现成的客户端标准来源，不新增 RPC，不碰模型上下文：待办
（`useProjection("todos")`）、子智能体（`subagentCatalog` 投影 + `useSessions` 摘要）、
运行状态（`useSessionStatus`）、工作流（`workflow-run` 节点）、后台任务（`ctx.jobs`，可选）、
模型目录（`ctx.modelDirectories`）。浮层用 CSS 锚点定位（与自带菜单同机制），旧内核自动退回
JS 定位。

## 兼容性

在 DeepSeek Harness **0.2.2-rc.5**（Desktop，Windows）上开发并实测；遮蔽机制与标准 props 自
0.2.2-rc.1 起一致。停止子智能体优先走 `subagents.interruptByUser`（rc.5+），旧版自动退回
`interruptByParent`。

## 已知限制

- **子智能体不区分「失败」和「被取消」**：投影只提供上一轮是否正常完成，两类都显示为「已结束」
- **名册封顶 7 行**：更早的已结束成员收进子智能体目录（数据不丢）
- **命令目录只列最近 7 条**：更早的命令暂不入册
- **Goal 条不在同一行**：自带的目标条（`/goal`）仍在胶囊行下方
- **名册是页面级的**：刷新页面后常驻列表清空，之后从子智能体目录看历史

## 许可与致谢

MIT，见 [LICENSE](LICENSE)。

模型选择双栏面板、思考强度滑杆（含渐变/气泡/档位动画）、子智能体头像九色板与状态胶囊的视觉设计
改编自 ZCode（[zai-org/ZCode](https://github.com/zai-org/ZCode)，Apache-2.0），详见
[NOTICE.md](NOTICE.md)。
