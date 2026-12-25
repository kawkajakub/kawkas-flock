<p align="center"><img src=".claude-plugin/icon.png" width="160" alt="Kawka's Flock icon: three flat-drawn jackdaws on a wire on a yellow tile, dressed as an astronaut, a wizard and a firefighter"></p>

# Kawka's Flock

Part of Kawka's plugins: https://github.com/kawkajakub/kawkas-rules

A Claude Code plugin (Polish name: *Stadko kawek*) that shows your subagents as a flock of pixel-art jackdaws in
costumes, one jackdaw per agent, in a side pane, like the savvy-progress agents pane. Labels are in Polish by default;
English is a setting.

## What you see

**The pane "Stadko kawek"** (English: "Kawka's flock") at the side of the conversation. It opens by itself at the
start of every session, saying "Na razie żadna kawka nie pracuje." (no agents yet) until the first agent starts
(setting `openOnStart`), and again when the first agent of a new plan starts. If you close it, it stays closed until a
new plan or the next session. The command `/kawki` shows or hides it, and `/kawki open` brings it forward.

At the top: the plan's title and three tiles, the estimated cost, the tokens and the time. Below, one row per agent:
- the jackdaw in its costume and the agent's task,
- the costume name, the model and the effort,
- steps done out of planned, and the agent's own bar in its costume pattern,
- context used, tokens, estimated cost and time,
- the status,

(a row's time is the agent's working time, without the break before it was resumed; the time at the top is the time in
which at least one agent was working)

and the tasks of the plan not started yet, dimmed at the bottom. The list shows at most 8 rows ("+N" at the top counts
the rest); up to 4 failed agents always get their place before the others. Above the prompt the flock draws nothing.

As in the savvy-progress agents pane, the rows lie over a dotted grid (light dots in the light theme, dark ones in
the dark theme), and the pane folds:
- **Zwiń / Rozwiń** (Collapse / Expand) under the header folds the whole pane into one line: the jackdaws, the total
  bar and the percentage; pressed again, the header and rows come back.
- **▾ Zakończone · N** (Finished; N counts all of them) above the finished agents folds them away (▸) or shows them again (▾); the running
  ones and the planned tasks stay.

**▾ Oś czasu** (Timeline), under the header once two agents have started, shows who worked when: one axis from the
start of the plan's first agent to now, with a few round time marks, and one bar per agent in its
costume pattern, next to the jackdaw's head (and the task, in a wide pane).
- The end of a bar says how it went: a dot where the agent works now, a check when it is done, and a red cross when it
  failed (the bar is then grey and cracked, the head upside down).
- A dashed line between two bars of one agent is the break before it was resumed. A small arrow at 0 marks an agent
  that was already working when this plan began.
- It shows the same agents as the list (at most 8, "+N" counts the rest), not the planned tasks. The heading folds it
  away (▸). Nothing in it moves: the bars of working agents grow with the pane's clock. In the terminal it is drawn
  in letters.

The bars of the list are thin (5 px): the costume pattern at half its size, the tip at full size, centred on the bar
(the train stands on its rails).

Each jackdaw shows one of four states:

| State | What it looks like |
|---|---|
| working | the jackdaw stomps, its prop moves, the bar pattern flows |
| done | a cuckoo-clock pop: the jackdaw jumps out and opens its beak three times, with confetti |
| failed | the jackdaw lies feet up with stars above it; its bar turns grey and cracked, the prop falls off |
| planned | a jackdaw without a costume sleeps (zzz); its bar is dashed |

## The 12 costumes

| Polish | English | The bar |
|---|---|---|
| Strażak | Firefighter | a red fire hose with stripes; at the tip a brass nozzle spraying water ahead of the bar |
| Kucharz | Cook | red-and-white check like a tablecloth; at the tip a pot letting off steam |
| Pirat | Pirate | a twisted rope; at the tip a mast with a black flag flapping in the wind |
| Astronauta | Astronaut | a navy sky with stars drifting backwards; at the tip a rocket with a flickering flame |
| Malarz | Painter | stripes of paint in four colours, with drops dripping from the bar; at the tip a brush |
| Detektyw | Detective | beige paper with bird footprints; at the tip a magnifying glass with a glint |
| Czarodziej | Wizard | a purple night with twinkling sparks; at the tip a shooting star |
| Ogrodnik | Gardener | grass on brown soil; at the tip a flower swaying on its stem |
| Górnik | Miner | dark rock with shining gold nuggets; at the tip a mine cart full of gold |
| Rycerz | Knight | blue-and-white diagonal stripes like a tournament lance; at the tip a lance head with a pennant |
| Pszczelarz | Beekeeper | a honeycomb; at the tip a bee buzzing up and down |
| Maszynista | Train driver | green carriages running on rails; at the tip a locomotive with a puff of smoke |

Costumes are drawn at random, without repeats, until all 12 have been used. A costume stays with its agent for good,
also after a reload or when the agent is resumed, under a later plan too (the flock remembers the last 40 agents).

## Cost

The cost is an estimate, shown as "≈$": token counts multiplied by a built-in table of API list prices (checked
2026-12-10), with cache writes counted at the 1-hour rate. It is not a bill: on a subscription you do not pay this
amount, it only shows what the same work would cost at API prices.

Credit: the agent tracking and the price table are adapted from savvy-progress by johnnyvizz (MIT).

## Working with other plugins

- **Kawka's Rules** and **savvy-progress**: the flock shows the plan reported to Kawka's Rules
  (`mcp__kawkas-rules__progress`) and to savvy-progress (its `progress` and `step` tools). Since it shows the same
  thing, it keeps the savvy-progress agents pane closed, unless you open it yourself, for example with `/agents-info` (setting
  `hideOthers`). The bands of Kawka's Rules and savvy-progress above the prompt stay as they are.
- **Without them**, the flock adds its own tools, `mcp__kawkas-flock__progress` and `mcp__kawkas-flock__step`
  (setting `ownTools`).

## Settings

| Setting | Values (default first) | What it does |
|---|---|---|
| `language` | `pl`, `en` | Labels of the pane: Polish or English. |
| `openOnStart` | `yes`, `no` | `yes`: open the pane at the start of every session (new or resumed), empty until agents work; if you close it, it stays closed until a new plan or the next session. `no`: open it only when agents start (the first of the session or of a new plan). |
| `hideOthers` | `yes`, `no` | `yes`: keep the savvy-progress agents pane closed, since the flock pane shows the same; it opens only when you open it yourself (`/agents-info`). `no`: leave it. The bands above the prompt are never hidden. |
| `ownTools` | `auto`, `always`, `never` | `auto`: add the flock's own progress and step tools only where kawkas-rules (progress) or savvy-progress (step) does not already provide one; `always`; `never`. |
| `stepReports` | `off`, `all` | `off`: only agents that report their steps on their own fill their bar (as before, for example the /savvy-flow workers); `all`: every subagent is asked, in one line of its brief, to report its steps. |

## Install

```
claude plugin marketplace add kawkajakub/kawkas-rules
claude plugin install kawkas-flock@kawkas-rules
```
Alternatively, straight from this repository:
```
claude plugin marketplace add kawkajakub/kawkas-flock
claude plugin install kawkas-flock@kawkas-flock
```
Then start a new session.

Icon: three jackdaws from the costume gallery (astronaut, wizard, firefighter) on a wire, in the same flat style as
the other Kawka plugin icons (Kawka's Rules, Kawka's Cleanup), drawn by `make_icon.py`
(`python make_icon.py .claude-plugin/icon.png`; add a second path to also save a 64 px preview).

## Tests

From this folder:
```
claude plugin test .
claude plugin validate .
```

## Version history
- 0.5.2 (25.12.2026) — in a narrow pane the time with hours (1:02:15) no longer runs out of its frame, nor does a long
  cost. The label and the number shrink together and the number sits closer to its label. The step count of an
  agent keeps clear of its other numbers.
- 0.5.1 (20.12.2026) — fixes. An agent still working when a new plan begins stays in the list when it ends, also when
  it fails. An agent resumed under a later plan keeps its costume, tokens and cost. Agents started after a plan was
  finished no longer show under its title and 100%. The time leaves out breaks: in a row those of the agent, at the top
  the time in which no agent worked. With more than 40 agents, the count, cost and tokens at the top cover all of them.
- 0.5.0 — a timeline of the agents, under the header: who worked at the same time as whom, for how long, and who
  failed. It folds under "▾ Oś czasu" (Timeline). The break of a resumed agent is now remembered and shown; breaks
  from before this version are not known, so such an agent has one unbroken bar.
- 0.4.1 — closed by hand, the pane opens by itself again only for a new plan or in a new session, not for every batch
  of agents. The savvy-progress agents pane stays closed also while the flock is idle, until you open it yourself
  (`/agents-info`). An agent whose end was missed no longer works forever: every 30 seconds the flock checks which
  agents are still there (a workflow's agents and those in the cloud are never marked as failed this way while the
  session lasts). With more than 8 rows, up to 4 failed agents are shown before the working ones, and "Zakończone · N" and the context of the folded pane
  count all agents. A fault in the flock no longer reaches an agent's request. The flock's tools say where the
  progress shows (the side pane), and the README says what the cost means.
- 0.4.0 — the pane opens at the start of every session, not only when the first agent starts (new setting
  `openOnStart`, default `yes`). Until an agent works it shows "Na razie żadna kawka nie pracuje." Closed by hand, it
  stays closed until the next batch of agents or the next session; a reload of the plugin does not reopen it.
- 0.3.2 — context, tokens and time stay visible at any pane width. In a row, the step note gives way first, then
  the cost, then the word "kontekst" (shortened to "ctx"); in a very narrow pane the numbers also reach left under
  the jackdaw and, as a last resort, shrink. The header tiles shrink their values instead of cutting them. The folded
  pane shows a line with context, tokens, time and cost, which wraps. The drawings no longer have a fixed size, so a
  pane narrower than expected scales them down instead of cutting off their right side. In the terminal, the numbers
  move to a line of their own when they do not fit beside the bar.
- 0.3.1 — the sleeping jackdaw of a planned task is easier to see in both themes: a soft grey bird on a pale tile in
  the light theme and a light grey one on a dark tile in the dark theme, instead of a half-transparent black bird
  (which nearly vanished in the dark theme). It still sleeps: closed eye, zzz, no costume. The tests no longer use
  an element query the strict validation refuses.
- 0.3.0 — the pane gets the dotted grid behind its rows and folds like the savvy-progress agents pane: Zwiń / Rozwiń
  (Collapse / Expand) turns it into one line of jackdaws with the total bar, and the finished agents fold under
  "▾ Zakończone · N" (Finished). The bars in the pane are half as thick (5 px instead of 10), with their costume
  patterns and tips kept.
- 0.2.0 — the flock moved from the band above the prompt to a side pane (layout A of the mockups), which opens by
  itself when agents start; new command `/kawki`. The Kawka's Rules and savvy-progress bands are no longer hidden.
  With `ownTools: auto` the own tools are decided after the other plugins started, so none is registered and then
  taken away (seen as "MCP server kawkas-flock disconnected").
- 0.1.0 — first version.

## License

MIT, see `LICENSE`.
