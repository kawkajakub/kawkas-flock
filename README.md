<p align="center"><img src=".claude-plugin/icon.png" width="160" alt="Kawka's Flock icon: three pixel-art jackdaws on a wire, dressed as a firefighter, a wizard and an astronaut"></p>

# Kawka's Flock

Part of Kawka's plugins: https://github.com/kawkajakub/kawkas-rules

A Claude Code plugin (Polish name: *Stadko kawek*) that shows your subagents as a flock of pixel-art jackdaws in
costumes, one jackdaw per agent, in a band above the prompt. Labels are in Polish by default; English is a setting.

## What you see

**Collapsed: one line above the prompt.** The flock of jackdaws, "+N" for tasks that are planned but not started yet,
one total bar stitched together from each agent's costume pattern, and the percent done.

**Expanded: a list above that line**, one compact row per agent:
- the jackdaw in its costume and the agent's task,
- the costume name, the model and the effort,
- steps done out of planned, and the agent's own bar in its costume pattern,
- context used, tokens, estimated cost and time,
- the status,

and the totals for the whole plan.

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
also after a reload or when the agent is resumed.

## Cost

The cost is an estimate, shown as "≈$": token counts multiplied by a built-in table of list prices (as of 2026-10-10).
It is not a bill.

Credit: the agent tracking and the price table are adapted from savvy-progress by johnnyvizz (MIT).

## Working with other plugins

- **Kawka's Rules** and **savvy-progress**: the flock shows the plan reported to Kawka's Rules
  (`mcp__kawkas-rules__progress`) and to savvy-progress (its `progress` and `step` tools). Since it shows the same
  thing, it hides the rows of those two bands and keeps the savvy-progress agents panel closed (setting `hideOthers`).
- **Without them**, the flock adds its own tools, `mcp__kawkas-flock__progress` and `mcp__kawkas-flock__step`
  (setting `ownTools`).

## Settings

| Setting | Values (default first) | What it does |
|---|---|---|
| `language` | `pl`, `en` | Labels of the band: Polish or English. |
| `hideOthers` | `yes`, `no` | `yes`: hide the rows of kawkas-rules and savvy-progress and keep the savvy-progress agents panel closed, since the flock shows the same; `no`: leave them. |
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

Icon: three jackdaws from the costume gallery (firefighter, wizard, astronaut) on a wire, drawn by `make_icon.py`
(`python make_icon.py .claude-plugin/icon.png`).

## Tests

From this folder:
```
claude plugin test .
claude plugin validate .
```

## Version history
- 0.1.0 — first version.

## License

MIT, see `LICENSE`.
