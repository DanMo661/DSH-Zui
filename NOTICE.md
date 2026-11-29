# NOTICE

本插件以 MIT 许可证发布（见 `LICENSE`）。以下部分包含或改编自第三方作品：

## ZCode — 界面组件与动效

- 来源：[zai-org/ZCode](https://github.com/zai-org/ZCode)（仓库根目录 `LICENSE` 为 Apache License 2.0）
  - `packages/ui/src/chat-input-toolbar/composer-thought-slider.css`（思考强度滑杆）
  - `packages/ui/src/chat-input-toolbar/ComposerModelMenu.tsx`（模型选择菜单结构）
  - `packages/ui/src/chat-input-toolbar/display.tsx`（权限模式触发器的配色规则）
  - `packages/ui/src/components/workflow-timeline/WorkflowAgentFace.tsx`（瓦片脸）
  - `packages/ui/src/components/workflow-timeline/workflow-face-motion.ts`（瓦片脸动作）
  - `packages/ui/src/v4/ConversationStatusPanel.tsx`（状态胶囊的信息架构与「明细 / 历史」模型）
  - `docs/ui/chat-summary-panel.md`（状态胶囊各阶段的展示契约）
  - `packages/ui/src/v4/ConversationBottomDockTransition.tsx`（底部 dock 的出场 / 退场）
  - `packages/ui/src/styles.css`（`.wf-face*` 关键帧、`.wf-arrive`、主题色 token）
  - `docs/ui/model-switch-toast.md`（模型切换 Toast 的展示契约与文案）
  - `packages/ui/src/components/ai-elements/context.tsx`（额度圆环的几何；该文件本身派生自 vercel/ai-elements）
- 版权：ZCode 贡献者
- 许可证：Apache License 2.0（全文见 `LICENSES/ZCode-APACHE-2.0.txt`）

### 各部分的改编说明

**思考强度滑杆**（`EffortSlider` + `EFFORT_BUBBLES` / `HIGHSPEED_BUBBLES` + `.dsc-slider-*` 样式）
按 ZCode `composer-thought-slider` 移植：气泡种子、白色滑块、填充公式、最高档 `oklch shorter hue`
蓝→绿渐变淡入、GLM FlashX/Highspeed 的高速档变体（`data-highspeed`：填充条在所有档位都是
blue-500，最高档叠 blue-500→purple-500 的 oklab 渐变）与快速气泡、`prefers-reduced-motion`
降级——均来自原实现；轨道高度按 DSH composer 的紧凑档等比缩小。

**模型选择双栏面板**的结构（provider 列 + 模型列 + 底部档位区）参考 `ComposerModelMenu`。
提交进行中用 `aria-disabled`（不用原生 `disabled`，避免整列变灰与焦点丢失）、靠点击守卫防重复提交的
做法，同样参考了 `ComposerModelMenu` 里的注释与实现；触发器里档位名占固定宽度、内容靠右排是本插件自实现。

**模型切换 Toast** 的文案（「已从 X 切换至 Y」/ `Switched from X to Y`）与顶部居中来自
`docs/ui/model-switch-toast.md`；3 秒自动消失与出场动效为本插件自实现。

**瓦片脸**（`Face` 组件 + `startFaceMotion` + `.dsc-face-*` 样式）移植自 `WorkflowAgentFace` 与
`workflow-face-motion.ts`：圆角方块 + 两只眼、六套眼睛轮廓（dots / pill / happy / focused / sad / confused）、
完成 / 停止 / 失败徽标的路径（失败徽标的感叹号按本头像的徽标圆心与半径换算），以及眨眼 → 左右巡视 →
偶尔换表情的动作状态机（时序与概率照抄）。DSH 提供 running / done / ended / idle 四种子会话事实，对应
原版的 scanning / content / idle / waiting；派发本身就失败的调用（回执 isError、没有子会话）记为 failed，
用 sad 眼 + 失败徽标。原版的 sleepy 眼没有可映射的状态，未移植。

**活动胶囊**（`ActivityCapsule` + `deriveActivity` + `scopeActivity`）的「明细 / 历史」模型、
`activityResult` 标签口径（活跃中 > 失败 > 已完成；有失败即失败、无成功且有停止即已停止）、
成功数跨轮累计而下一条真实用户消息只收起明细、只剩历史目录时显示「已完成 0」、活动一停就出总结，
均照 `ConversationStatusPanel` 与 `docs/ui/chat-summary-panel.md`（2026-11-13 起的常驻规则）。
数据侧用 DSH 的回合时间线（真实用户消息所在的回合为边界）代替 ZCode 的 `activitySummaryDismissed` /
`completedActivityCount` 投影；「更早的成功数」那一行浮层文案为本插件自加。

**出场 / 退场**（`Presence` + `.dsc-presence-*` 样式）的位移、缩放、时长与曲线来自
`ConversationBottomDockTransition`；编排方式由 AnimatePresence 改为本插件内的最小等价实现。

**到场动画**（`.dsc-arrive`）与动作时长 / 曲线 token 来自 `styles.css` 的 `.wf-arrive`。

**额度圆环**（`quotaRingSvg` + `.dsc-quota*` 样式）的几何借自 `context.tsx` 的 `ContextIcon`：viewBox 24、
半径 10、描边 4、轨道 opacity .25、弧 opacity .7、圆头端点、从 12 点方向起画（rotate −90°）、弧长 = 已用比例；
尺寸从 ZCode 的 14px 放到 18px。已用比例的色彩阈值（<60 绿、60–85 黄、≥85 红，取 DSH 的 state 色）、数字槽定宽、
悬停 / 聚焦 / 点击打开的面板与「打开官方用量页」入口都是本插件自实现；ZCode 的重置卡（依赖 ZCode 登录 JWT +
业务 JWT，仅凭 API key 调不了）没有移植。`context.tsx` 的文件头写明它派生自 vercel/ai-elements
（Copyright 2023 Vercel, Inc.，Apache License 2.0），ZCode 做了本地集成与适配；本插件只借了上述几何常量。

**权限模式配色**的规则来自 `display.tsx`（高权限档持续保持 warning 色，hover 与展开不回退；
guarded 档用 icon-blue），色值为 ZCode `theme-zai-light` / `theme-zai-dark` 的 token 实值。
「仅可查看」「自动审查」两档在 ZCode 中没有对应的彩色档，配色为本插件自定。

未复制 ZCode 的数据模型、浮层实现或样式体系；除上述字面色值外，界面颜色均取 DSH 的
`--dsw-alias-*` 变量。

## dsh-glm-quota-dock — GLM Coding Plan 额度路由（Host 侧）的做法

- 来源：[Everglow28/dsh-glm-quota-dock](https://github.com/Everglow28/dsh-glm-quota-dock) 的 `index.js`
- 版权：dsh-glm-quota-dock contributors
- 许可证：MIT（全文见本节末尾）

### 改编说明

**额度路由**（`index.js` 的 `Config` / `apply` / `getQuota` / `refresh` / `resolveKey` / `fetchQuota`）
按 dsh-glm-quota-dock 的 Host 半部改写：

- `export const inject = ["connection", "credentials"]`，以及
  `ctx.get("connection").fetch.register({ path, methods, requestBody: "buffered", fetch })`
  注册一条精确 Fetch 路由的调用形态；
- 零依赖的最小 Standard Schema `Config`：`~standard.validate` 同步返回 `{ value }` 或 `{ issues }`，顺手补默认值；
- key 的解析顺序：内联 `apiKey` 兜底，否则 `credentials.resolve(apiKeyRef)` 取 `{ value }`；
  默认值 `ZAI_CODING_CN_API_KEY`、`https://open.bigmodel.cn`、缓存 60 秒（下限 30 秒）、超时 20 秒；
- 上游调用：`GET {endpoint}/api/monitor/usage/quota/limit`，`Authorization` 为裸 key（不加 Bearer），
  按 `{ code: 200, success, data }` 信封判断成败；
- 带最小间隔的内存缓存、进行中请求去重、失败时回退旧数据的编排；
- payload 的字段词汇：`ok` / `configured` / `quota` / `fetchedAt` / `cached` / `stale` / `lastError`。

以下为本插件自己的做法，与原版不同：connection 服务缺席时只 `console.warn` 并返回空的 disposer，
不让插件加载失败（原版直接抛错，浏览器半边会跟着消失）；缓存与去重状态属于每一次 `apply`，不是模块级；
上游若把 key 回显进 data / msg / 错误文本，一律脱敏为 `[redacted]`；错误文本截断到 200 字。
没有移植原版的 `model-usage` 请求、下发给客户端的轮询参数和自更新（pnpm）路由。

浏览器半边（`client.js` 的 `useQuota` / `QuotaRing`）另有两处与它保持一致：面板里「打开官方用量页」的地址
`https://bigmodel.cn/coding-plan/personal/usage` 与打开方式（新标签页 + `rel="noopener"`）；以及把它注册的
`/api/glm-quota` 作为本插件路由缺席时的回退——两条路由的 payload 同形，所以同一个解析器都能消费。

### 许可证全文

```
MIT License

Copyright (c) 2026 dsh-glm-quota-dock contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
