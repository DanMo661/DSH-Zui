<div align="center">

<img src="icon.svg" width="88" height="88" alt="DSH-Zui" />

# DSH-Zui

**A ZCode-style interface pack for DeepSeek Harness**

Two-pane model picker with a thought-effort slider · animated status capsules · subagent faces and live cards · colored permission modes · GLM Coding Plan quota ring

[![License](https://img.shields.io/badge/license-MIT-2da442)](LICENSE)
[![Version](https://img.shields.io/badge/version-0.7.0-4D6BFE)](package.json)
[![ZCode](https://img.shields.io/badge/ported%20from-ZCode%20(Apache--2.0)-8250df)](NOTICE.md)

[简体中文](README.md) · **English**

</div>

## What it looks like

DSH-Zui touches one small area: the corner around the composer. The permission trigger at bottom left, a row of status capsules above the input, the quota ring and model picker at bottom right. Everything else stays as it is.

<div align="center">
  <img src="assets/hero-light.png" width="49%" alt="The composer area in the light theme: colored permission trigger, status capsule row, quota ring and model picker" />
  <img src="assets/hero-dark.png" width="49%" alt="The same area in the dark theme" />
</div>

## At a glance

| | Feature | In one line |
| --- | --- | --- |
| 🎛️ | [Model picker](#model-picker) | Two panes, a thought-effort slider, and a panel that never twitches while you switch |
| ◔ | [Quota ring](#quota-ring) | GLM Coding Plan 5-hour usage; hover for weekly / tool quotas and reset times |
| ◉ | [Status capsules](#status-capsules) | "Active" while agents run, a "Done" summary that stays, with rosters and directories inside |
| 😀 | [Subagent cards](#subagent-cards-in-the-timeline) | A card with a face floats in at dispatch and blinks while it works |
| 🛡️ | [Permission colors](#permission-mode-colors) | Full access orange, workspace-write blue, read-only green, auto-review purple |

## Model picker

Replaces the composer's built-in model selector. Providers on the left, models and badges on the right, ZCode's thought-effort slider at the bottom: at the top level a blue→green gradient fades in and bubbles drift right to left. GLM FlashX / Highspeed use the high-speed variant — blue throughout, blue→purple at max.

Switch models or effort levels with the panel open and it does not move a pixel. Rows don't grey out, focus stays put, and the host's background list reload no longer pushes the content down with a "refreshing" row.

<div align="center">
  <img src="assets/model-picker-light.png" width="49%" alt="Model picker: provider / model panes, effort slider, agent-team switch" />
  <img src="assets/model-picker-dark.png" width="49%" alt="The model picker in the dark theme" />
</div>

The slider follows your drag exactly and commits on release, with the panel left open so you can compare levels; a failed commit rolls back. Switching models shows "Switched from X to Y" at the top for 3 seconds. The agent-team switch sits underneath.

## Quota ring

When the session runs on a GLM Coding Plan route, a ring appears to the left of the model picker. The number is the **5-hour window's used percentage**; the arc follows it. Green below 60% used, amber from 60 to 85, red above.

Hover and a panel opens at once: used percentage, progress bar and reset time for the 5-hour, weekly and monthly tool windows, the plan tier, a refresh button and a link to the official usage page. Move away and it closes. Pay-as-you-go glm routes and other providers get no ring and zero requests.

<div align="center">
  <img src="assets/quota-ring-light.png" width="49%" alt="Quota ring and its panel: 5-hour 34%, weekly 12%, tool 3%, each with a bar and reset time" />
  <img src="assets/quota-ring-dark.png" width="49%" alt="The quota panel in the dark theme" />
</div>

The API key is used inside the Host process only — it never reaches the browser or the logs. There are no "reset cards": ZCode's version needs ZCode login tokens, which an API key cannot stand in for, so this gives you the usage page instead.

## Status capsules

Replaces the built-in to-do panel above the composer. The to-do capsule on the left (`In progress 2/5`) stays; the activity capsule on the right appears when there is something to see:

- **Active N** — subagents, background jobs or workflows are running. The avatar stack shows up to 3 running faces; open it for the roster with stop buttons.
- **Done N** — appears as soon as everything stops, and **stays, just like the to-do capsule**: the next message only folds the details into history, and it survives a reload or switching sessions. N counts this turn's successes plus earlier ones.
- Failures this turn show "Failed N"; only-stopped shows "Stopped N".

Capsules float up from under the composer on state changes and sink back on exit (ZCode's `ConversationBottomDockTransition`); on page load and session switches they are simply there, no entrance.

While the capsule is up, it opens into three directories: **subagents** (expandable, a row opens that subagent's session in the right sidebar, capped at 7 rows), **workflows**, and **commands** (every command in the conversation).

<div align="center">
  <img src="assets/capsule-live.png" width="49%" alt="Active capsule and roster: two running faces, a background command, directory entries" />
  <img src="assets/capsule-summary.png" width="49%" alt="Done capsule and turn summary: two finished subagents, usage line" />
</div>

The subagent directory is capped at 7 rows with internal scrolling and expands into nested agents; click a row and that subagent's session opens in the right sidebar.

<div align="center">
  <img src="assets/capsule-directory.png" width="62%" alt="Subagent directory: capped at 7 rows with internal scrolling, expandable" />
</div>

Foreground commands don't count as activity — otherwise the capsule would pop on every single command.

## Subagent cards in the timeline

At the dispatch step a card floats into the timeline: face, task name, live status and a timer. The running face blinks, glances around and occasionally shifts to a focused or puzzled look; it only switches to a finished state when the subagent actually stops — a receipt is not a result. A dispatch that fails outright gets a sad face with a red exclamation badge.

Each subagent takes a stable color from its session id (ZCode's nine-color palette), so the same agent is the same color in the roster, the avatar stack and the timeline.

<div align="center">
  <img src="assets/tool-cards.png" width="49%" alt="Three subagent cards: running, done, ended abnormally" />
</div>

## Permission mode colors

The permission trigger at bottom left takes the current mode's color, text and icon alike, and keeps it on hover and while expanded. Full access uses ZCode's high-privilege orange; workspace-write matches ZCode's guarded blue. Read-only and auto-review have no colored counterpart in ZCode and get green and purple here. Host-defined presets stay untouched.

<div align="center">
  <img src="assets/permission-modes-light.png" width="49%" alt="The four permission triggers: full access orange, workspace-write blue, read-only green, auto-review purple" />
  <img src="assets/permission-modes-dark.png" width="49%" alt="The four modes in the dark theme" />
</div>

The trigger is still the host's own component — this plugin only wraps it in the same election cell for CSS, and backs off on any error so the host trigger returns untouched.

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

Then **restart DSH** and reload the page. No build step, no runtime dependencies: the UI lives in `client.js` and React is supplied by DSH. Uninstall or disable, and the built-in panels come right back.

## How it works

Everything plugs into DSH's standard slots and never touches the model's context:

| Surface | Mechanism |
| --- | --- |
| To-do panel | Shadows the built-in Todo dock with the same id at a lower priority; falls back on error |
| Model picker | Takes over `conversation.input.model`, reusing the host's `modelDirectories` |
| Permission colors | Wraps the host trigger in the same `conversation.input.permission` cell |
| Tool cards | Takes over `tool.call.toolview` for `subagent` / `subagent_fork` |
| Quota ring | Lives in the model seat; data from one authenticated Host route |

The "Done" summary does not rely on page memory: it is derived from durable session data — the subagent catalog projection, the conversation snapshot's turn timeline and the job roster — which is why it survives a reload or a restart. The turn holding the latest real user message is the boundary between "this turn" and "history".

The quota route (`index.js`) resolves the key from DSH's credential service inside the Host process, calls the official `quota/limit` endpoint, caches for 60 seconds with in-flight dedupe, and keeps the key out of payloads, logs and error text. The browser tries this route first and falls back to the same-shaped `/api/glm-quota` (from the third-party `dsh-glm-quota-dock`) when it is not loaded yet — so if you have that plugin installed, a page reload is enough to see the ring. Config: `endpoint` (default `https://open.bigmodel.cn`), `apiKeyRef` (default `ZAI_CODING_CN_API_KEY`), `minIntervalSec` (default 60, floor 30).

## Compatibility and limits

Built and tested on DeepSeek Harness **0.2.2-rc.5** (Desktop, Windows). `jobs`, `modelDirectories`, `remote`, `sidebarRight`, `connection` and `credentials` are all optional services: where one is missing the matching feature is absent or falls back to the built-in one, and the rest keeps working.

Worth knowing:

- **The quota ring only appears on routes whose provider id contains `coding`**, and only reflects the 5-hour window; weekly / tool quotas live in the panel
- **No reset cards** (see above)
- **A subagent that ran does not distinguish "failed" from "cancelled"** — both show as "Ended"; only a dispatch that fails outright counts as "Failed"
- **Commands and workflows older than the loaded conversation window** appear once you scroll up and load them; subagents are not affected
- **A foreground command promoted to background after a timeout** counts as activity 5 seconds after the call settles
- **If a panel throws**, the plugin's own fallback capsule takes over (retries after 8 seconds), and only if that throws too does the built-in panel return — the worst case is the original UI

## Development and tests

Edit `client.js` and save; an installed copy hot-reloads through DSH's HMR. An offline test harness ships in the repo and needs no DSH:

```bash
node test/run.cjs
```

Requires Node ≥ 20 and a local Chrome / Edge. 331 checks covering capsule states and transitions, the persistent summary, this-turn / history boundaries, frame-by-frame popover positioning, the quota ring and route fallback, a model panel that holds still frame by frame, and the Host quota route (pure Node) including key-leak probes. Every suite ends by asserting there were no uncaught page errors. `node test/shots.cjs` regenerates the README images from sample data.

## License and credits

MIT, see [LICENSE](LICENSE).

The model picker, thought-effort slider, model-switch toast, permission color rules, nine-color subagent faces and their motion, status capsules and their transitions, and the quota ring geometry are adapted from the open-source [ZCode](https://github.com/zai-org/ZCode) (Apache-2.0). The Host-side quota route follows [Everglow28/dsh-glm-quota-dock](https://github.com/Everglow28/dsh-glm-quota-dock) (MIT). See [NOTICE.md](NOTICE.md).
