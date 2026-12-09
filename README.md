<div align="center">

<img src="icon.svg" width="88" height="88" alt="DSH-Zui" />

# DSH-Zui

**ZCode 风格的 DeepSeek Harness 界面增强包**

模型选择双栏面板与思考强度滑杆 · 会出会退的状态胶囊 · 子智能体表情卡片 · 权限模式配色 · GLM Coding Plan 额度圆环

[![License](https://img.shields.io/badge/license-MIT-2da442)](LICENSE)
[![Version](https://img.shields.io/badge/version-0.8.3-4D6BFE)](package.json)
[![ZCode](https://img.shields.io/badge/ported%20from-ZCode%20(Apache--2.0)-8250df)](NOTICE.md)

**简体中文** · [English](README.en.md)

</div>

## 它长什么样

只改输入框附近这一小块，其余界面原样不动。

<div align="center">
  <img src="assets/hero-light.png" width="49%" alt="浅色主题下的输入区" />
  <img src="assets/hero-dark.png" width="49%" alt="深色主题下的输入区" />
</div>

## 一览

| | 功能 | 一句话 |
| --- | --- | --- |
| 🎛️ | [模型选择面板](#模型选择面板) | 双栏选模型，带思考强度滑杆，切换时纹丝不动 |
| ◔ | [额度圆环](#额度圆环) | 同心双环看 5 小时和每周的用量，悬停看详情 |
| ◉ | [状态胶囊](#状态胶囊) | 谁在跑、谁做完了，点开是名册和目录 |
| 😀 | [子智能体卡片](#子智能体卡片) | 派出去的每个子智能体都有一张会动的卡片 |
| 🛡️ | [权限模式配色](#权限模式配色) | 四种权限模式四种颜色 |

## 模型选择面板

替换输入框自带的模型选择器：左边 provider，右边模型，底部是思考强度滑杆。开着面板换模型、换档位，面板纹丝不动；换完顶部提示「已从 X 切换至 Y」。

<div align="center">
  <img src="assets/model-picker-light.png" width="49%" alt="模型选择面板" />
  <img src="assets/model-picker-dark.png" width="49%" alt="深色主题下的模型选择面板" />
</div>

## 额度圆环

用 GLM Coding Plan 时，模型选择器左边多一组同心双环：外环是 5 小时的已用比例，低于 60% 绿、60–85% 黄、85% 以上红；内环是每周的已用比例，固定蓝色，用到 60% 才转黄、85% 转红。环边的数字仍是 5 小时的百分比。鼠标悬停展开面板，看 5 小时、每周、工具三个窗口的用量和重置时间。

<div align="center">
  <img src="assets/quota-ring-light.png" width="49%" alt="额度圆环与悬浮面板" />
  <img src="assets/quota-ring-dark.png" width="49%" alt="深色主题下的额度面板" />
</div>

## 状态胶囊

输入框上方的状态胶囊。子智能体或后台任务在跑时显示「活跃中 N」，点开是运行名册，可以就地停止；跑完显示「已完成 N」，并且一直留着，刷新页面、切走再切回都还在。

胶囊里还有三个目录：子智能体、工作流、命令。点子智能体目录里的任意一行，它的会话就在右侧边栏打开。名册和目录的每一行右侧都标着这个子智能体在用的模型和档位。

<div align="center">
  <img src="assets/capsule-live.png" width="49%" alt="活跃中胶囊与运行名册" />
  <img src="assets/capsule-summary.png" width="49%" alt="已完成胶囊与本轮总结" />
</div>

<div align="center">
  <img src="assets/capsule-directory.png" width="62%" alt="子智能体目录" />
</div>

## 子智能体卡片

派发子智能体的那一步，对话里出现一张卡片：任务名、实时状态、计时，还有一张会动的脸。每个子智能体有固定的颜色，在名册、胶囊、卡片里都是同一个颜色。

<div align="center">
  <img src="assets/tool-cards.png" width="49%" alt="对话里的子智能体卡片" />
</div>

## 权限模式配色

左下角的权限档位随当前模式变色：完全权限橙、工作区内修改蓝、仅可查看绿、自动审查紫。

<div align="center">
  <img src="assets/permission-modes-light.png" width="49%" alt="四种权限模式" />
  <img src="assets/permission-modes-dark.png" width="49%" alt="深色主题下的四种权限模式" />
</div>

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

装完**重启 DSH**，再刷新页面。卸载或禁用后，界面原样恢复。

## 兼容性与限制

- 在 DeepSeek Harness 0.2.2-rc.5（Desktop，Windows）上开发并实测。
- 额度圆环只在 GLM Coding Plan 下出现：外环和数字是 5 小时窗口的用量，内环是每周的用量。
- 额度圆环会在本机读取 GLM Coding Plan 的 API Key，只用于向智谱官方接口查询用量，不会发往别处。
- 想让子智能体用别的模型，在 DSH 设置的「子智能体」里勾选授权的模型，再让 Agent 派发时指定；插件只负责显示，不提供切换。

## 许可与致谢

MIT，见 [LICENSE](LICENSE)。界面改编自智谱开源的 [ZCode](https://github.com/zai-org/ZCode)（Apache-2.0），详见 [NOTICE.md](NOTICE.md)。
