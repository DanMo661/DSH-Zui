<div align="center">

<img src="icon.svg" width="88" height="88" alt="DSH-Zui" />

# DSH-Zui

**ZCode 风格的 DeepSeek Harness 界面增强包**

模型选择双栏面板与思考强度滑杆 · 会出会退的状态胶囊 · 子智能体头像与实时卡片 · 权限模式配色 · GLM Coding Plan 额度圆环

[![License](https://img.shields.io/badge/license-MIT-2da442)](LICENSE)
[![Version](https://img.shields.io/badge/version-0.7.0-4D6BFE)](package.json)
[![ZCode](https://img.shields.io/badge/ported%20from-ZCode%20(Apache--2.0)-8250df)](NOTICE.md)

**简体中文** · [English](README.en.md)

</div>

## 它长什么样

DSH-Zui 只改输入框附近这一小块：左下角的权限档位、上方一行状态胶囊、右下角的额度圆环和模型选择器。其余界面原样不动。

<div align="center">
  <img src="assets/hero-light.png" width="49%" alt="浅色主题下的输入区：权限档位着色、状态胶囊行、额度圆环与模型选择器" />
  <img src="assets/hero-dark.png" width="49%" alt="深色主题下的同一块输入区" />
</div>

## 一览

| | 功能 | 一句话 |
| --- | --- | --- |
| 🎛️ | [模型选择面板](#模型选择面板) | 双栏 provider / 模型，带思考强度滑杆，切换时纹丝不动 |
| ◔ | [额度圆环](#额度圆环) | GLM Coding Plan 的 5 小时用量，悬停看周 / 工具额度与重置时间 |
| ◉ | [状态胶囊](#状态胶囊) | 子智能体在跑时「活跃中」，停下后「已完成」常驻，点开是名册与目录 |
| 😀 | [子智能体卡片](#对话里的子智能体卡片) | 派发那一步浮上来一张带表情的卡片，运行中会眨眼 |
| 🛡️ | [权限模式配色](#权限模式配色) | 完全权限橙、工作区内修改蓝、仅可查看绿、自动审查紫 |

## 模型选择面板

替换输入框自带的「选择模型」。左列 provider，右列模型与徽标，底部是 ZCode 的思考强度滑杆：拖到最高档时蓝→绿渐变淡入、气泡从右往左流动；GLM FlashX / Highspeed 走高速档变体，全程蓝底、最高档叠蓝→紫。

面板打开期间换模型、换档位，浮层一个像素都不挪——行不变灰、焦点不丢，宿主后台重拉列表时也不再出现「正在刷新」那一行把内容顶下去。

<div align="center">
  <img src="assets/model-picker-light.png" width="49%" alt="模型选择面板：双栏 provider / 模型、思考强度滑杆、团队协作开关" />
  <img src="assets/model-picker-dark.png" width="49%" alt="深色主题下的模型选择面板" />
</div>

拖动过程滑块完全跟手，松手才提交，面板保持打开方便比较档位；提交失败自动回弹。换模型后顶部弹「已从 X 切换至 Y」，3 秒消失。底部附带智能体团队协作开关。

## 额度圆环

当前会话走 GLM Coding Plan 路由时，模型选择器左边多一个圆环：数字是 **5 小时窗口的已用百分比**，弧长跟随，已用低于 60% 绿、60–85% 黄、85% 以上红。

鼠标放上去立刻展开面板：5 小时、每周、工具（月）三个窗口各自的已用百分比、进度条与重置时间，套餐档位，刷新按钮，以及官方用量页入口。移开即收。按量计费的 glm 路由和其他 provider 不显示、零请求。

<div align="center">
  <img src="assets/quota-ring-light.png" width="49%" alt="额度圆环与悬浮面板：5 小时 34%、每周 12%、工具 3%，各自的进度条和重置时间" />
  <img src="assets/quota-ring-dark.png" width="49%" alt="深色主题下的额度面板" />
</div>

API key 只在 Host 进程内使用，不进浏览器、不进日志。没有「重置卡」——ZCode 的那个功能要 ZCode 登录凭据，仅凭 API key 调不了，这里给的是官方用量页入口。

## 状态胶囊

替换输入框上方的内置待办面板。左边待办胶囊（`处理中 2/5`）不变；右边是活动胶囊，有东西可看时才出现：

- **活跃中 N** —— 子智能体、后台任务或工作流在跑。头像堆是最多 3 枚运行中的头像，点开是运行名册，可以就地停止。
- **已完成 N** —— 活动一停就出现，并且**跟待办胶囊一样常驻**：下一条消息只把明细收进历史，刷新页面、切走再切回都还在。N 是本轮加上更早成功的子智能体与工作流数。
- 本轮有失败显示「失败 N」，只有被停掉的显示「已停止 N」。

状态切换时胶囊从输入框下方浮上来，退场沉回去（ZCode 的 `ConversationBottomDockTransition`）；页面加载和切会话时直接就位，不播入场。

胶囊在时，点开还有三个目录：**子智能体目录**（可逐层展开，点行在右侧边栏打开子会话，列表限高 7 行）、**工作流目录**、**命令目录**（对话里的全部命令）。

<div align="center">
  <img src="assets/capsule-live.png" width="49%" alt="活跃中胶囊与运行名册：两枚运行中的头像、后台命令、目录入口" />
  <img src="assets/capsule-summary.png" width="49%" alt="已完成胶囊与本轮总结：两个已结束的子智能体、用量小结" />
</div>

子智能体目录限高 7 行、超出滚动，可逐层展开嵌套；点一行，那个子会话在右侧边栏打开。

<div align="center">
  <img src="assets/capsule-directory.png" width="62%" alt="子智能体目录：限高 7 行、内部滚动，可逐层展开" />
</div>

前台命令不算活动——否则每跑一条命令胶囊都会弹一下。

## 对话里的子智能体卡片

派发子智能体的那一步，时间线里浮上来一张卡片：头像、任务名、实时状态与计时。运行中的脸会眨眼、左右看、偶尔换成专注或疑惑的表情；停下了才换成完成态——回执到了不等于干完。派发本身就失败的，是一张哭丧脸加红色感叹号。

每个子智能体按会话 id 稳定取色（ZCode 同款九色），名册、胶囊头像堆、时间线卡片里同一个智能体恒定同色。

<div align="center">
  <img src="assets/tool-cards.png" width="49%" alt="时间线里的三张子智能体卡片：运行中、已完成、异常结束" />
</div>

## 权限模式配色

左下角的权限档位按当前模式着色，文字与图标同色，悬停和展开都不回退。完全权限沿用 ZCode 高权限档的橙色；工作区内修改对应 ZCode 的 guarded 蓝；仅可查看和自动审查在 ZCode 里没有彩色档，分别取绿与紫。宿主自定义的其他档位不着色。

<div align="center">
  <img src="assets/permission-modes-light.png" width="49%" alt="四种权限模式的触发器：完全权限橙、工作区内修改蓝、仅可查看绿、自动审查紫" />
  <img src="assets/permission-modes-dark.png" width="49%" alt="深色主题下的四种权限模式" />
</div>

触发器本身仍是宿主组件——本插件只在同一选举格里包一层供 CSS 上色，出任何错都会让位，宿主触发器原样复位。

## 安装

**让 DSH 会话里的 Agent 装**（最省事）：

```
请用 plugin_manager 的 install_bundle 安装 https://github.com/DanMo661/DSH-Zui
```

**图形界面**：插件管理 → 添加插件，粘贴仓库地址。

**命令行**：

```bash
dsh plugin --profile desktop add github:DanMo661/DSH-Zui
```

装完**重启 DSH**，再刷新页面。零构建、零运行时依赖：界面全部在 `client.js`，React 由 DSH 下发。卸载或禁用后，内置面板原样回来。

## 它怎么工作

全部通过 DSH 的标准插槽接入，不碰模型上下文：

| 接管点 | 机制 |
| --- | --- |
| 待办面板 | 同一 id + 更低 priority 遮蔽内置 Todo dock，出错自动回退 |
| 模型选择 | 接管 `conversation.input.model`，复用宿主 `modelDirectories` 的同一份目录 |
| 权限配色 | 在 `conversation.input.permission` 同一选举格里包一层宿主触发器 |
| 工具卡 | 接管 `tool.call.toolview` 的 `subagent` / `subagent_fork` |
| 额度圆环 | 长在模型座位里，数据来自 Host 侧的一条鉴权路由 |

活动胶囊的「已完成」不靠页面内存：从会话的持久数据推导——子智能体目录投影、对话快照里的回合时间线、任务名册。所以刷新、重启后总结还在。真实用户消息所在的回合是「本轮」与「历史」的边界。

额度路由（`index.js`）在 Host 进程内按引用名从 DSH 凭据服务取 key，调官方的 `quota/limit` 接口，60 秒缓存，并发去重，key 不进 payload、日志或错误文本。浏览器先打这条路由，没加载时退回同形的 `/api/glm-quota`（第三方 `dsh-glm-quota-dock` 的路由），所以已经装了那个插件的话刷新页面就能看到圆环。配置字段：`endpoint`（默认 `https://open.bigmodel.cn`）、`apiKeyRef`（默认 `ZAI_CODING_CN_API_KEY`）、`minIntervalSec`（默认 60，下限 30）。

## 兼容性与限制

在 DeepSeek Harness **0.2.2-rc.5**（Desktop，Windows）上开发并实测。`jobs`、`modelDirectories`、`remote`、`sidebarRight`、`connection`、`credentials` 都是可选服务，缺席时对应功能不出现或退回内置实现，其余照常。

需要知道的几条：

- **额度圆环只认 provider id 含 `coding` 的路由**，只取 5 小时窗口；周 / 工具额度在面板里看
- **没有重置卡**（见上）
- **跑起来的子智能体不区分「失败」和「被取消」**，都显示为「已结束」；只有派发本身就失败的才记「失败」
- **对话窗口之外的更早命令 / 工作流**要先把对话往上翻加载出来才会出现；子智能体不受影响
- **超时后被提升为后台的前台命令**，结算 5 秒后才计入活动
- **面板渲染出错**先由插件自己的兜底胶囊接管（8 秒重试），再崩才回到内置面板——最坏只是回到原样

## 开发与测试

改 `client.js` 保存即可，已安装的副本由 DSH 的 HMR 热更新。仓库自带一套离线测试台，不需要安装 DSH：

```bash
node test/run.cjs
```

需要 Node ≥ 20 和本机的 Chrome / Edge。331 项检查，覆盖胶囊三态与出退场编排、总结常驻、本轮 / 历史划分、浮层逐帧定位、额度圆环与两条路由的回退、模型面板切换时逐帧不动、Host 侧额度路由（纯 Node）与 key 不泄漏。每套结尾都断言页面没有未捕获的错误。`node test/shots.cjs` 以示例数据重新生成 README 配图。

## 许可与致谢

MIT，见 [LICENSE](LICENSE)。

模型选择面板、思考强度滑杆、模型切换 Toast、权限模式配色规则、子智能体九色头像与脸部动作、状态胶囊及其出退场动效、额度圆环的几何，均改编自智谱开源的 [ZCode](https://github.com/zai-org/ZCode)（Apache-2.0）。Host 侧额度路由的做法参考了 [Everglow28/dsh-glm-quota-dock](https://github.com/Everglow28/dsh-glm-quota-dock)（MIT）。详见 [NOTICE.md](NOTICE.md)。
