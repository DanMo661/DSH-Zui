<div align="center">

<img src="icon.svg" width="88" height="88" alt="DSH-Zui" />

# DSH-Zui

**A ZCode-style interface pack for DeepSeek Harness**

Two-pane model picker with a thought-effort slider · status capsules that come and go · subagent face cards · permission mode colors · GLM Coding Plan quota ring

[![License](https://img.shields.io/badge/license-MIT-2da442)](LICENSE)
[![Version](https://img.shields.io/badge/version-0.8.0-4D6BFE)](package.json)
[![ZCode](https://img.shields.io/badge/ported%20from-ZCode%20(Apache--2.0)-8250df)](NOTICE.md)

[简体中文](README.md) · **English**

</div>

## What it looks like

It changes only one small area, around the input box. The rest of the interface stays exactly as it is.

<div align="center">
  <img src="assets/hero-light.png" width="49%" alt="The input area in the light theme" />
  <img src="assets/hero-dark.png" width="49%" alt="The input area in the dark theme" />
</div>

## At a glance

| | Feature | In one line |
| --- | --- | --- |
| 🎛️ | [Model picker](#model-picker) | Two panes for picking a model, a thought-effort slider, and a panel that does not budge while you switch |
| ◔ | [Quota ring](#quota-ring) | Two concentric rings for the 5-hour and weekly quota; hover for details |
| ◉ | [Status capsules](#status-capsules) | Who is running and who is done; click for the roster and directories |
| 😀 | [Subagent cards](#subagent-cards) | Every subagent you dispatch gets an animated card |
| 🛡️ | [Permission mode colors](#permission-mode-colors) | Four permission modes, four colors |

## Model picker

Replaces the input box's built-in model selector: providers on the left, models on the right, and a thought-effort slider at the bottom. Switch models or effort levels with the panel open and it does not budge; once you switch, a notice at the top reads "Switched from X to Y".

<div align="center">
  <img src="assets/model-picker-light.png" width="49%" alt="Model picker" />
  <img src="assets/model-picker-dark.png" width="49%" alt="The model picker in the dark theme" />
</div>

## Quota ring

When you are on a GLM Coding Plan, a pair of concentric rings appears to the left of the model picker: the outer ring is the 5-hour window, green below 60%, amber from 60 to 85%, red above; the inner ring is the weekly window, always blue until it turns amber at 60% and red at 85%. The number beside the rings is still the 5-hour percentage. Hover to open a panel with usage and reset times for the 5-hour, weekly and tool windows.

<div align="center">
  <img src="assets/quota-ring-light.png" width="49%" alt="The quota ring and its hover panel" />
  <img src="assets/quota-ring-dark.png" width="49%" alt="The quota panel in the dark theme" />
</div>

## Status capsules

Status capsules above the input box. While subagents or background tasks are running, the capsule reads "Active N"; click to open the roster and stop any of them in place. When they finish it reads "Done N", and it stays: it is still there after a page reload or after you switch away and come back.

The capsule also holds three directories: subagents, workflows and commands. Click any row in the subagent directory, and that subagent's session opens in the right sidebar. Every roster and directory row shows the model and effort that subagent is using.

<div align="center">
  <img src="assets/capsule-live.png" width="49%" alt="The Active capsule and its roster" />
  <img src="assets/capsule-summary.png" width="49%" alt="The Done capsule and the turn summary" />
</div>

<div align="center">
  <img src="assets/capsule-directory.png" width="62%" alt="The subagent directory" />
</div>

## Subagent cards

Where a subagent is dispatched, a card appears in the conversation: task name, live status, a timer, and an animated face. Each subagent has a fixed color, the same one in the roster, the capsules and the card.

<div align="center">
  <img src="assets/tool-cards.png" width="49%" alt="Subagent cards in the conversation" />
</div>

## Permission mode colors

The permission control at the bottom left changes color with the current mode: full access orange, workspace write blue, read only green, auto review purple.

<div align="center">
  <img src="assets/permission-modes-light.png" width="49%" alt="The four permission modes" />
  <img src="assets/permission-modes-dark.png" width="49%" alt="The four permission modes in the dark theme" />
</div>

## Install

**Ask the agent in a DSH session** (easiest):

```
Please install https://github.com/DanMo661/DSH-Zui with plugin_manager install_bundle
```

**GUI**: Plugin manager → Add plugin, paste the repository URL.

**Command line**:

```bash
dsh plugin --profile desktop add github:DanMo661/DSH-Zui
```

After installing, **restart DSH** and reload the page. Once uninstalled or disabled, the UI returns to the original.

## Compatibility and limits

- Built and tested on DeepSeek Harness 0.2.2-rc.5 (Desktop, Windows).
- The quota ring appears only with a GLM Coding Plan: the outer ring and the number are the 5-hour window, the inner ring is the weekly window.
- The quota ring reads your GLM Coding Plan API key on this machine and uses it only to query the official usage endpoint; it is not sent anywhere else.
- To give a subagent a different model, tick the allowed models under Subagents in the DSH settings and ask the agent to pick one when it dispatches; the plugin only shows the model, it does not switch it.

## License and credits

MIT, see [LICENSE](LICENSE). The interface is adapted from [ZCode](https://github.com/zai-org/ZCode) (Apache-2.0), open-sourced by Zhipu AI. See [NOTICE.md](NOTICE.md).
