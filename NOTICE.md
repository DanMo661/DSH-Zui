# NOTICE

本插件以 MIT 许可证发布（见 `LICENSE`）。以下部分包含或改编自第三方作品：

## ZCode — 界面组件与动效

- 来源：[zai-org/ZCode](https://github.com/zai-org/ZCode)（仓库根目录 `LICENSE` 为 Apache License 2.0）
  - `packages/ui/src/chat-input-toolbar/composer-thought-slider.css`（思考强度滑杆）
  - `packages/ui/src/chat-input-toolbar/ComposerModelMenu.tsx`（模型选择菜单结构）
  - `packages/ui/src/chat-input-toolbar/display.tsx`（权限模式触发器的配色规则）
  - `packages/ui/src/components/workflow-timeline/WorkflowAgentFace.tsx`（瓦片脸）
  - `packages/ui/src/components/workflow-timeline/workflow-face-motion.ts`（瓦片脸动作）
  - `packages/ui/src/v4/ConversationStatusPanel.tsx`（状态胶囊的信息架构与三态模型）
  - `packages/ui/src/v4/ConversationBottomDockTransition.tsx`（底部 dock 的出场 / 退场）
  - `packages/ui/src/styles.css`（`.wf-face*` 关键帧、`.wf-arrive`、主题色 token）
  - `docs/ui/model-switch-toast.md`（模型切换 Toast 的展示契约与文案）
- 版权：ZCode 贡献者
- 许可证：Apache License 2.0（全文见 `LICENSES/ZCode-APACHE-2.0.txt`）

### 各部分的改编说明

**思考强度滑杆**（`EffortSlider` + `EFFORT_BUBBLES` / `HIGHSPEED_BUBBLES` + `.dsc-slider-*` 样式）
按 ZCode `composer-thought-slider` 移植：气泡种子、白色滑块、填充公式、最高档 `oklch shorter hue`
蓝→绿渐变淡入、GLM FlashX/Highspeed 的 oklab 蓝→紫变体与快速气泡、`prefers-reduced-motion`
降级——均来自原实现；轨道高度按 DSH composer 的紧凑档等比缩小。

**模型选择双栏面板**的结构（provider 列 + 模型列 + 底部档位区）参考 `ComposerModelMenu`。

**模型切换 Toast** 的文案（「已从 X 切换至 Y」/ `Switched from X to Y`）、顶部居中与 3 秒自动消失
来自 `docs/ui/model-switch-toast.md`；动效为本插件自实现。

**瓦片脸**（`Face` 组件 + `startFaceMotion` + `.dsc-face-*` 样式）移植自 `WorkflowAgentFace` 与
`workflow-face-motion.ts`：圆角方块 + 两只眼、五套眼睛轮廓（dots / pill / happy / focused / confused）、
完成 / 停止 / 失败徽标的路径，以及眨眼 → 左右巡视 → 偶尔换表情的动作状态机（时序与概率照抄）。
DSH 只能提供 running / done / ended / idle 四种事实，对应原版的 scanning / content / idle / waiting；
原版的 sleepy / sad 两套眼睛与对应表情没有可映射的状态，未移植。

**活动胶囊**（`ActivityCapsule` + `deriveActivity`）的「运行中 → 已完成总结」模型、
`activityResult` 标签口径（有失败即失败、无成功且有停止即已停止）与用量小结参考
`ConversationStatusPanel`；本插件额外以 DSH 的回合边界约束总结的出现时机。

**出场 / 退场**（`Presence` + `.dsc-presence-*` 样式）的位移、缩放、时长与曲线来自
`ConversationBottomDockTransition`；编排方式由 AnimatePresence 改为本插件内的最小等价实现。

**到场动画**（`.dsc-arrive`）与动作时长 / 曲线 token 来自 `styles.css` 的 `.wf-arrive`。

**权限模式配色**的规则来自 `display.tsx`（高权限档持续保持 warning 色，hover 与展开不回退；
guarded 档用 icon-blue），色值为 ZCode `theme-zai-light` / `theme-zai-dark` 的 token 实值。
「仅可查看」「自动审查」两档在 ZCode 中没有对应的彩色档，配色为本插件自定。

未复制 ZCode 的数据模型、浮层实现或样式体系；除上述字面色值外，界面颜色均取 DSH 的
`--dsw-alias-*` 变量。
