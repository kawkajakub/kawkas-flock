import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { CostumeKey, Flock, FlockView, Lang, OwnPlan, Panel, Past, Pause, PlanView, RowView, Run, RunStatus, Ui } from '../types'
import { COSTUME_COLOR } from './costumes'
import { DONE_MS, PANE_HEAD_H, PANE_PLAN_H, PANE_ROW_H, gridSvg, gridTiles, lineSvg, paneHeaderSvg, paneRowSvg, timelineHeight, timelineSvg } from './draw'
import type { PaneWords } from './draw'
import { COSTUME_KEYS } from './keys'
import {
  barText,
  completed,
  donePlanOf,
  emptyFlock,
  fmtTime,
  fromKawkasRules,
  fromSavvy,
  mergePlan,
  pickPlan,
  planLabel,
  planSigOf,
  reported,
  spanText,
  spawned,
  stepBrief,
  stepped,
  viewOf,
  withForeignSteps,
} from './model'
import type { Usage } from './model'
import { stringsOf } from './strings'

// The engine side of the flock: state, hooks, the two tools, the `/kawki` command and the side pane. All logic lives
// in model.ts (pure) and all drawing in draw.ts (pure); this module reads state, calls them, and writes state back.
// Above the prompt the flock draws nothing: the Kawka's Rules and savvy-progress bands stay as they are.

const PANE = 'kawkas-flock'

const flockAtom = atom({ plugin: 'kawkas-flock', key: 'flock' } as const, emptyFlock())
const planAtom = atom({ plugin: 'kawkas-flock', key: 'plan' } as const, null)
// `ui.dismissed` holds the plan (its signature) the pane last opened for, NO_PLAN when there was none, '' before the
// first opening of the session: a pane the person closed opens by itself again only for another plan. Session only (no
// `lasts`). `ui.isOpen` is unused since the flock moved from the band to the pane.
const NO_PLAN = '-'
const uiAtom = atom({ plugin: 'kawkas-flock', key: 'ui' } as const, { isOpen: false, dismissed: '' })
const nowAtom = atom({ plugin: 'kawkas-flock', key: 'now' } as const, 0)
// The pane's folds (collapse/expand, finished rows folded, timeline folded), as savvy-progress's agents pane keeps them.
const panelAtom = atom({ plugin: 'kawkas-flock', key: 'panel' } as const, { isCompact: false, isDoneCollapsed: false, isTimelineCollapsed: false })
// True once this process's session start has run. Kept by the host for the session only (no `lasts`): a
// reload or re-enable of the plugin, which runs `session.start` again, does not reopen a pane the person closed,
// while the next process (a new or resumed session) starts from false.
const startedAtom = atom({ plugin: 'kawkas-flock', key: 'started' } as const, false)

// Other plugins' state: read, never written. Not declared in our contract, so read as unknown.
const KR_PLAN = { plugin: 'kawkas-rules', key: 'plan' } as const
const SAVVY_FLOW = { plugin: 'savvy-progress', key: 'flow' } as const
const SAVVY_AGENTS = { plugin: 'savvy-progress', key: 'agents' } as const

const OWN_PROGRESS = 'mcp__kawkas-flock__progress'
const OWN_STEP = 'mcp__kawkas-flock__step'
const KR_PROGRESS = 'mcp__kawkas-rules__progress'
const SAVVY_STEP = 'mcp__savvy-progress__step'
const SAVVY_PANE = 'savvy-agents'

const MAX_ALT = 39
const STATUSES: readonly string[] = ['running', 'done', 'failed']

// ---- state read back from the transcript (an older version or a hand edit may have left anything)

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const fin = (v: unknown, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : d)
const isCostume = (v: unknown): v is CostumeKey => typeof v === 'string' && COSTUME_KEYS.includes(v as CostumeKey)

const asPauses = (v: unknown): Pause[] | undefined =>
  Array.isArray(v) ? v.slice(0, 50).filter((p): p is Pause => isObj(p) && Number.isFinite(p.from) && Number.isFinite(p.to)) : undefined

const asRun = (v: unknown): Run | null => {
  if (!isObj(v) || typeof v.id !== 'string' || !isCostume(v.costume) || !STATUSES.includes(String(v.status))) return null
  const r = v as unknown as Run
  return {
    ...r,
    type: typeof r.type === 'string' ? r.type : '',
    description: typeof r.description === 'string' ? r.description : '',
    model: typeof r.model === 'string' ? r.model : 'unknown',
    startedAt: fin(r.startedAt),
    pauses: asPauses(r.pauses),
    contextTokens: fin(r.contextTokens),
    contextMax: fin(r.contextMax),
    tokens: fin(r.tokens),
    costUsd: fin(r.costUsd),
    requests: fin(r.requests),
    epoch: fin(r.epoch),
  }
}

const asPast = (v: unknown): Past | undefined =>
  isObj(v) ? { done: fin(v.done), failed: fin(v.failed), tokens: fin(v.tokens), costUsd: fin(v.costUsd), from: fin(v.from), to: fin(v.to) } : undefined

const asFlock = (v: unknown): Flock => {
  if (!isObj(v) || !Array.isArray(v.runs)) return emptyFlock()
  return {
    runs: v.runs.slice(0, 200).map(asRun).filter((r): r is Run => r !== null),
    deck: Array.isArray(v.deck) ? v.deck.filter(isCostume) : [],
    epoch: fin(v.epoch),
    epochAt: typeof v.epochAt === 'number' && Number.isFinite(v.epochAt) ? v.epochAt : undefined,
    planSig: typeof v.planSig === 'string' ? v.planSig : '',
    donePlan: typeof v.donePlan === 'string' ? v.donePlan : undefined,
    past: asPast(v.past),
  }
}

const asPlan = (v: unknown): OwnPlan | null =>
  isObj(v) && typeof v.title === 'string' && Array.isArray(v.tasks) ? (v as unknown as OwnPlan) : null

const asUi = (v: unknown): Ui =>
  isObj(v) ? { isOpen: v.isOpen === true, dismissed: typeof v.dismissed === 'string' ? v.dismissed : '' } : { isOpen: false, dismissed: '' }

const asPanel = (v: unknown): Panel =>
  isObj(v)
    ? { isCompact: v.isCompact === true, isDoneCollapsed: v.isDoneCollapsed === true, isTimelineCollapsed: v.isTimelineCollapsed === true }
    : { isCompact: false, isDoneCollapsed: false, isTimelineCollapsed: false }

const valueOf = (got: unknown): unknown => (isObj(got) ? got.value : undefined)

// Another plugin's state value, or undefined when it is not installed or the read is refused.
async function readKawkasRulesPlan($: EngineInterface): Promise<unknown> {
  try {
    return valueOf(await $.state.get(KR_PLAN as never))
  } catch {
    return undefined
  }
}

async function readSavvyFlow($: EngineInterface): Promise<unknown> {
  try {
    return valueOf(await $.state.get(SAVVY_FLOW as never))
  } catch {
    return undefined
  }
}

async function readSavvyAgents($: EngineInterface): Promise<unknown> {
  try {
    return valueOf(await $.state.get(SAVVY_AGENTS as never))
  } catch {
    return undefined
  }
}

async function toolNames($: EngineInterface): Promise<Set<string>> {
  try {
    return new Set((await $.tool.list()).map(t => t.name))
  } catch {
    return new Set()
  }
}

const clipAlt = (s: string): string => ([...s].length > MAX_ALT ? [...s].slice(0, MAX_ALT - 1).join('') + '…' : s)

const GLYPH: Record<RunStatus, string> = { running: '●', done: '✓', failed: '✗' }

type Words = PaneWords & { pane: string; empty: string; opened: string; closed: string; collapse: string; expand: string; finished: string }
const WORDS: Record<Lang, Words> = {
  pl: { pane: 'Stadko kawek', empty: 'Na razie żadna kawka nie pracuje.', opened: 'Stadko kawek otwarte.', closed: 'Stadko kawek zamknięte.', cost: 'Koszt', tokens: 'Tokeny', time: 'Czas', ctx: 'kontekst', collapse: 'Zwiń', expand: 'Rozwiń', finished: 'Zakończone' },
  en: { pane: "Kawka's flock", empty: 'No agents yet.', opened: "Kawka's flock opened.", closed: "Kawka's flock closed.", cost: 'Cost', tokens: 'Tokens', time: 'Time', ctx: 'context', collapse: 'Collapse', expand: 'Expand', finished: 'Finished' },
}

/** A Text or Button line on the desktop is about 20 px: the backdrop counts it taller, so it never ends short. */
const TEXT_LINE_H = 24
const GRID_ALT = 'dotted grid'
const isFinished = (row: RowView): boolean => row.state === 'done' || row.state === 'failed'

// ---- tools

const PROGRESS_SPEC = {
  name: 'progress',
  description:
    "Kawka's Flock: show the task plan's progress in the side pane \"Stadko kawek\". Call it once you have split a request " +
    'into 2 or more tasks (title + tasks, each with its complexity level Z0-Z5), again with `done` each time a task is ' +
    'finished and accepted, and once at the end with finished: true. Fields left out keep their value; a new title starts ' +
    'a new plan. Main session only.',
  inputSchema: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'Short name of the whole job, a few words.' },
      tasks: {
        type: 'array',
        description: 'The planned tasks in order.',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string', description: 'A few words.' },
            level: { type: 'string', enum: ['Z0', 'Z1', 'Z2', 'Z3', 'Z4', 'Z5'] },
          },
          required: ['title', 'level'],
        },
      },
      done: { type: 'integer', minimum: 0, description: 'Number of tasks finished and accepted.' },
      finished: { type: 'boolean', description: 'True once the whole job is done.' },
    },
  },
  isDeferred: false,
} as const

const STEP_SPEC = {
  name: 'step',
  description:
    "Kawka's Flock, for subagents: report progress on your own task to the side pane \"Stadko kawek\". Right after reading " +
    'the brief, call it with `total` (your plan in 3-8 steps) and `done: 0`; call it again as each step finishes. ' +
    'Cheap and silent: it only draws a bar.',
  inputSchema: {
    type: 'object',
    properties: {
      done: { type: 'integer', minimum: 0, description: 'Steps finished so far.' },
      total: { type: 'integer', minimum: 1, description: 'Steps planned; may change if the plan changes.' },
      note: { type: 'string', description: 'The step in progress, a few words.' },
    },
    required: ['done'],
  },
  isDeferred: false,
} as const

type Settings = { lang: Lang; hideOthers: boolean; ownTools: 'auto' | 'always' | 'never'; stepReports: boolean; openOnStart: boolean }

// True while /agents-info runs: savvy-progress's agents pane may open beside ours.
let isAgentsInfo = false

// Module scope is fine here: register sets it again on every (re)load.
let cfg: Settings = { lang: 'pl', hideOthers: true, ownTools: 'auto', stepReports: false, openOnStart: true }
const words = (): Words => WORDS[cfg.lang]

// Our registered tools, by the full name the engine gave each. A reload drops both the registrations and this map.
// Never disposed: taking a plugin's last tool away is told to the person as "MCP server kawkas-flock disconnected".
const owned = new Map<'progress' | 'step', string>()
let toolsBusy: Promise<void> = Promise.resolve()
// The 1 s clock: a second session.start re-arms it instead of adding another.
let ticker: { cancel: () => void } | null = null
// Ticks with a bird running since the last look for missed completions.
const STALE_TICKS = 30
let sinceStale = 0

async function syncTools($: EngineInterface): Promise<void> {
  if (cfg.ownTools === 'never') return
  const names = await toolNames($)
  const isAlways = cfg.ownTools === 'always'
  if (!owned.has('progress') && (isAlways || !names.has(KR_PROGRESS))) owned.set('progress', (await $.tool.register(PROGRESS_SPEC)).tool)
  if (!owned.has('step') && (isAlways || !names.has(SAVVY_STEP))) owned.set('step', (await $.tool.register(STEP_SPEC)).tool)
}

// One at a time: the deferred start, prompt.submit and a spawn may overlap.
async function ensureTools($: EngineInterface): Promise<void> {
  toolsBusy = toolsBusy.then(() => syncTools($)).catch(() => undefined)
  return toolsBusy
}

async function currentPlan($: EngineInterface): Promise<PlanView | null> {
  const [own, kr, savvy] = await Promise.all([read($, planAtom), readKawkasRulesPlan($), readSavvyFlow($)])
  return pickPlan(asPlan(own), fromKawkasRules(kr), fromSavvy(savvy))
}

async function isPaneOpen($: EngineInterface): Promise<boolean> {
  try {
    return (await $.ui.panes()).some(p => p.id === PANE)
  } catch {
    return false
  }
}

// Writes `now` once a second: while the pane is open and a bird is running, and for a moment after a bird finished,
// so the once-only cuckoo ends in the drawing and a later redraw does not play it again. While a bird runs it also
// looks for missed completions, every STALE_TICKS.
async function tick($: EngineInterface): Promise<void> {
  const flock = asFlock(await read($, flockAtom))
  const isRunning = flock.runs.some(r => r.status === 'running')
  const lastEnd = Math.max(0, ...flock.runs.map(r => fin(r.endedAt)))
  sinceStale = isRunning ? sinceStale + 1 : 0
  if (sinceStale >= STALE_TICKS) {
    sinceStale = 0
    await closeStale($, false).catch(() => undefined)
  }
  if (!isRunning && !lastEnd) return
  const at = await $.clock.now()
  const isTail = lastEnd > 0 && at - lastEnd <= DONE_MS + 1000
  if (!isTail && !(isRunning && (await isPaneOpen($)))) return
  await update($, nowAtom, () => at)
}

/** Counts one model request of a subagent. Never throws: on an error the pane misses one step, the agent's turn goes on. */
export async function countStep($: EngineInterface, agentId: string, usage: Usage, model: string, effort?: string, startedAt?: number): Promise<void> {
  try {
    const flock = asFlock(await read($, flockAtom))
    if (!flock.runs.some(r => r.agentId === agentId)) return
    await update($, flockAtom, prev => stepped(asFlock(prev), agentId, usage, model, effort, startedAt), { lasts: 'transcript' })
  } catch {
    // As said above.
  }
}

const ALIVE: readonly string[] = ['pending', 'running', 'paused']

// Runs left `running` whose `turn.complete` was missed (an earlier process, a reload, a stopped agent): an agent the
// engine lists as completed is done; one it lists as failed or killed, or no longer lists, is failed. A workflow's
// agents are never listed, nor is one in the cloud (no request of it is seen here), so such a one counts as failed
// only when the process that ran it is gone (`isNewProcess`).
async function closeStale($: EngineInterface, isNewProcess: boolean): Promise<void> {
  const flock = asFlock(await read($, flockAtom))
  // Only the runs known before the list was asked for: one spawned meanwhile is not in it.
  const ids = new Set(flock.runs.filter(r => r.status === 'running').map(r => r.id))
  if (!ids.size) return
  const tasks = new Map((await $.agent.list()).map(a => [a.id, String(a.taskStatus)]))
  const at = await $.clock.now()
  const ended = (r: Run): RunStatus | null => {
    const task = tasks.get(r.agentId ?? r.id)
    if (task === undefined && !isNewProcess && (r.isWorkflow === true || r.requests === 0)) return null
    return task !== undefined && ALIVE.includes(task) ? null : task === 'completed' ? 'done' : 'failed'
  }
  // Nothing to close, nothing to write.
  if (!flock.runs.some(r => ids.has(r.id) && ended(r))) return
  await update(
    $,
    flockAtom,
    prev => {
      const f = asFlock(prev)
      return {
        ...f,
        runs: f.runs.map((r): Run => {
          const status = r.status === 'running' && ids.has(r.id) ? ended(r) : null
          return status ? { ...r, status, endedAt: at, epoch: f.epoch } : r
        }),
      }
    },
    { lasts: 'transcript' },
  )
}

type Shown = { view: FlockView; at: number }

// What the pane shows now, or null when there is nothing (no plan and no run). Reads only, so a render hook may
// call it: the reads subscribe the drawing.
async function shownOf($: EngineInterface): Promise<Shown | null> {
  const [rawFlock, rawPlan, tickAt, kr, flow, savvyAgents] = await Promise.all([
    read($, flockAtom),
    read($, planAtom),
    read($, nowAtom),
    readKawkasRulesPlan($),
    readSavvyFlow($),
    readSavvyAgents($),
  ])
  const flock = withForeignSteps(asFlock(rawFlock), savvyAgents)
  const plan = pickPlan(asPlan(rawPlan), fromKawkasRules(kr), fromSavvy(flow))
  // No clock here: the ticking `now`, or the latest moment the flock itself knows.
  const at = Math.max(fin(tickAt), ...flock.runs.map(r => Math.max(fin(r.startedAt), fin(r.endedAt))))
  // The pane is the expanded list, always.
  const view = viewOf(flock, plan, { isOpen: true, dismissed: '' }, at, cfg.lang)
  return view ? { view, at } : null
}

// Before an opening: `now` is set, and the plan it opens for is remembered, so closing the pane afterwards holds.
async function beforeOpen($: EngineInterface, planSig: string): Promise<void> {
  await update($, uiAtom, prev => ({ ...asUi(prev), dismissed: planSig || NO_PLAN }))
  const at = await $.clock.now()
  await update($, nowAtom, () => at)
}

async function openPane($: EngineInterface): Promise<void> {
  await beforeOpen($, planSigOf(await currentPlan($)))
  await $.ui.open({ id: PANE, title: words().pane })
}

// Opens the pane, or closes it when it is up; true when it ends up open.
async function togglePane($: EngineInterface): Promise<boolean> {
  if (await isPaneOpen($)) {
    await $.ui.close({ id: PANE })
    return false
  }
  await openPane($)
  return true
}

// Opens the pane by itself at a spawn: the first of the session, or the first of a plan it has not opened for yet.
// Every other spawn leaves the person's choice.
async function autoOpen($: EngineInterface): Promise<void> {
  const { planSig } = asFlock(await read($, flockAtom))
  const { dismissed } = asUi(await read($, uiAtom))
  if (dismissed !== '' && (planSig === '' || planSig === dismissed)) return
  await beforeOpen($, planSig)
  void $.ui.open({ id: PANE, title: words().pane })
}

// Opens the pane at a process's session start (the setting openOnStart), on its empty state while no agent works.
// Closed by the person, it stays closed until a new plan (autoOpen) or the next session.
async function startOpen($: EngineInterface): Promise<void> {
  await beforeOpen($, planSigOf(await currentPlan($)))
  void $.ui.open({ id: PANE, title: words().pane }).catch(() => undefined)
}

/** A planned row's title with its number in the plan, as in the mockup ('4. Sprawdzam fakty'). */
const numbered = (row: RowView): RowView => {
  const n = /^plan:(\d+)$/.exec(row.key)
  return row.state === 'planned' && n ? { ...row, title: `${Number(n[1]) + 1}. ${row.title}` } : row
}

export const register: Register = (on, options) => {
  cfg = {
    lang: options.language === 'en' ? 'en' : 'pl',
    hideOthers: options.hideOthers !== 'no',
    ownTools: options.ownTools === 'always' || options.ownTools === 'never' ? options.ownTools : 'auto',
    stepReports: options.stepReports === 'all',
    openOnStart: options.openOnStart !== 'no',
  }
  const { hideOthers, stepReports } = cfg

  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await $.command.register({
      name: 'kawki',
      description: "Show or hide Kawka's flock: the subagents and planned tasks, with cost, tokens and time (`/kawki open` brings it forward)",
    })
    // kawkas-rules and savvy-progress register their tools after their own `next(e)`, so after this hook: decide
    // once they had the chance, and never register a tool of ours that one of theirs already provides.
    if (cfg.ownTools === 'always') await ensureTools($)
    else $.clock.after(500, () => void ensureTools($))
    ticker?.cancel()
    ticker = $.clock.every(1000, () => void tick($).catch(() => undefined))
    sinceStale = 0
    const isReload = (await read($, startedAtom).catch(() => true)) === true
    if (!isReload) await update($, startedAtom, () => true).catch(() => undefined)
    await closeStale($, !isReload).catch(() => undefined)
    if (cfg.openOnStart && !isReload) await startOpen($).catch(() => undefined)
    return started
  })

  on('prompt.submit', async ($, e, next) => {
    await ensureTools($)
    return next(e)
  }).catch(($, e, next) => next(e))

  on('command.run', { command: 'kawki' }, async ($, e) => {
    // `/kawki open` opens the pane, or brings it forward from behind another tab, without toggling it.
    if ((e.args ?? '').trim() === 'open') {
      await openPane($)
      return { text: words().opened }
    }
    const isOpen = await togglePane($)
    return { text: isOpen ? words().opened : words().closed }
  })

  // ---- tools

  on('tool.call', { tool: OWN_PROGRESS }, async ($, e) => {
    if (e.agentId) return { result: 'ignored: only the main session reports the plan' }
    const plan = await update($, planAtom, prev => mergePlan(asPlan(prev), e), { lasts: 'transcript' })
    return { result: `ok: ${plan ? planLabel(plan) : '…'}` }
  })

  on('tool.call', { tool: OWN_STEP }, async ($, e) => {
    const agentId = e.agentId
    if (!agentId) return { result: 'ignored: only subagents report steps' }
    let isMatched = false
    await update(
      $,
      flockAtom,
      prev => {
        const got = reported(asFlock(prev), agentId, e)
        isMatched = got.isMatched
        return got.flock
      },
      { lasts: 'transcript' },
    )
    return { result: isMatched ? 'ok' : `ignored: no flock row for agent ${agentId}` }
  })

  // ---- agents

  on('agent.spawn', async ($, e, next) => {
    let prompt = e.prompt
    if (stepReports && !e.subagentType.startsWith('savvy-') && !prompt.includes(SAVVY_STEP) && !prompt.includes(OWN_STEP)) {
      const names = await toolNames($)
      const tool = names.has(SAVVY_STEP) ? SAVVY_STEP : (owned.get('step') ?? '')
      if (tool) prompt += stepBrief(tool)
    }
    const started = await next(prompt === e.prompt ? e : { ...e, prompt })
    if (started.deny !== undefined) return started

    // Drawn before `update`, which may run its change more than once.
    const rand = Array.from({ length: 12 }, () => Math.random())
    const at = await $.clock.now()
    const plan = await currentPlan($)
    const sig = planSigOf(plan)
    await update(
      $,
      flockAtom,
      prev =>
        spawned(
          asFlock(prev),
          {
            id: started.agentId ?? e.tool_use_id,
            ...(started.agentId ? { agentId: started.agentId } : {}),
            type: e.subagentType,
            description: e.description,
            model: started.model,
            at,
            isWorkflow: e.workflow !== undefined,
            donePlan: donePlanOf(plan),
          },
          sig,
          rand,
        ),
      { lasts: 'transcript' },
    )
    await autoOpen($).catch(() => undefined)
    return started
  }).catch(($, e, next) => next(e))

  // No `.catch` here: one that calls `next(e)` would send the model request a second time.
  on('turn.step', async function* ($, e, next) {
    const { agentId } = e
    // When the request began: where the break of an agent resumed by a message ends.
    const startedAt = agentId ? await $.clock.now().catch(() => undefined) : undefined
    const result = yield* next(e)
    const { usage } = result
    if (agentId && usage) await countStep($, agentId, usage, usage.model || e.model, typeof e.effort === 'string' ? e.effort : undefined, startedAt)
    return result
  })

  on('turn.complete', async ($, e, next) => {
    const agentId = e.agentId
    if (agentId) {
      try {
        const flock = asFlock(await read($, flockAtom))
        if (flock.runs.some(r => r.agentId === agentId)) {
          const at = await $.clock.now()
          await update($, flockAtom, prev => completed(asFlock(prev), agentId, e.reason === 'answer', at, e.usage), { lasts: 'transcript' })
        }
      } catch {
        // The pane misses one completion; the turn goes on.
      }
    }
    return next(e)
  })

  // ---- the side pane: layout A of the mockups, the expanded list always

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const w = words()
    const r = $.ui.resolve(e)
    const { Box, Text, Button } = r
    const shown = await shownOf($)
    if (!shown) {
      return (
        <Box flexDirection="column">
          <Text dimColor>{w.empty}</Text>
        </Box>
      )
    }
    const { view, at } = shown
    const p = asPanel(await read($, panelAtom))
    const rows = view.rows.map(numbered)
    // The model orders rows running, failed, done, planned: the finished ones are one block, folded as one. Their
    // number is the whole batch's, also of rows the list had no room for.
    const shownRows = p.isDoneCollapsed ? rows.filter(row => !isFinished(row)) : rows
    const before = shownRows.filter(row => row.state === 'running')
    const after = shownRows.filter(row => row.state !== 'running')

    const toggleCompact = (
      <Button
        key="flock-compact"
        label={p.isCompact ? w.expand : w.collapse}
        plain
        onPress={() => update($, panelAtom, prev => ({ ...asPanel(prev), isCompact: !asPanel(prev).isCompact }))}
      />
    )
    const toggleDone = (
      <Button
        key="flock-done"
        label={`${p.isDoneCollapsed ? '▸' : '▾'} ${w.finished} · ${view.finished}`}
        plain
        onPress={() => update($, panelAtom, prev => ({ ...asPanel(prev), isDoneCollapsed: !asPanel(prev).isDoneCollapsed }))}
      />
    )

    const timeline = view.timeline
    const timelineWord = stringsOf(cfg.lang).timeline
    const toggleTimeline = (
      <Button
        key="flock-timeline-fold"
        label={`${p.isTimelineCollapsed ? '▸' : '▾'} ${timelineWord}`}
        plain
        onPress={() => update($, panelAtom, prev => ({ ...asPanel(prev), isTimelineCollapsed: !asPanel(prev).isTimelineCollapsed }))}
      />
    )

    // The folded pane's own line of numbers: the fullest context of the agents (running ones first), the tokens, the
    // time and the cost. A Text wraps, so at any width all of it shows.
    const compactInfo = [view.ctxPct === null ? '' : `${w.ctx} ${view.ctxPct}%`, view.header.tokens, view.header.time, view.header.cost].filter(Boolean).join(' · ')

    // The terminal's element table is completed with an `Svg` that draws nothing: test the surface too.
    if (e.surface !== 'terminal' && 'Svg' in r) {
      const { Svg } = r
      // No width or height on the Svgs: each takes its own size up to the pane's width and scales down past it, so a
      // narrower pane than bodyColumns suggests shrinks the drawings instead of cutting their right side.
      const W = Math.max(160, Math.min(1200, fin(e.props.bodyColumns, 60) * 8 - 8))
      const hd = view.header
      if (p.isCompact) {
        return (
          <Box flexDirection="column" gap={1}>
            <Svg key="flock-line" source={lineSvg(view.line, W, at, { thin: true })} alt={clipAlt(view.line.summary || hd.title)} />
            <Text dimColor wrap="wrap">
              {compactInfo}
            </Text>
            {toggleCompact}
          </Box>
        )
      }
      const rowSvg = (row: RowView) => (
        <Svg
          key={`flock-row-${row.key}`}
          source={paneRowSvg(row, W, at, w)}
          alt={clipAlt(`${row.costumeName}: ${row.title}`)}
        />
      )
      const lines = 1 + (view.finished > 0 ? 1 : 0) + (timeline ? 1 : 0)
      const timelineH = timeline && !p.isTimelineCollapsed ? timelineHeight(timeline.bars.length) : 0
      // The drawings scale down in a pane narrower than W but the button lines do not: they count half again.
      const gridH = PANE_HEAD_H + timelineH + Math.round(lines * TEXT_LINE_H * 1.5) + shownRows.reduce((sum, row) => sum + (row.state === 'planned' ? PANE_PLAN_H : PANE_ROW_H), 0)
      return (
        <Box flexDirection="column">
          {/* The dotted grid sizes the pane; the content lies over it, as an absolute Box paints over what is before it. */}
          {gridTiles(gridH).map((tileH, i) => (
            <Svg key={`flock-grid-${i}`} source={gridSvg(W, tileH)} alt={GRID_ALT} />
          ))}
          <Box flexDirection="column" position="absolute" top={0} left={0} right={0}>
            <Svg
              key="flock-header"
              source={paneHeaderSvg(hd, W, w)}
              alt={clipAlt(`${hd.title}: ${hd.cost}, ${hd.time}`)}
            />
            {toggleCompact}
            {timeline && toggleTimeline}
            {timeline && !p.isTimelineCollapsed && (
              <Svg
                key="flock-timeline"
                source={timelineSvg(timeline, W)}
                alt={clipAlt(`${timelineWord}: ${timeline.bars.length + timeline.hidden}, ${fmtTime(timeline.span)}`)}
              />
            )}
            {before.map(rowSvg)}
            {view.finished > 0 && toggleDone}
            {after.map(rowSvg)}
          </Box>
        </Box>
      )
    }

    const cols = Math.max(20, fin(e.props.bodyColumns, 60))
    const barW = Math.max(6, Math.min(30, cols - 34))
    const hd = view.header
    const head = (
      <Box flexDirection="row" justifyContent="space-between">
        <Text bold wrap="truncate-end">
          {hd.title}
        </Text>
        {toggleCompact}
      </Box>
    )
    const totals = (
      <Text dimColor wrap="wrap">
        {[hd.hiddenRows > 0 ? `+${hd.hiddenRows}` : '', hd.cost, hd.tokens, hd.time].filter(Boolean).join(' · ')}
      </Text>
    )
    if (p.isCompact) {
      return (
        <Box flexDirection="column">
          {head}
          <Text dimColor wrap="wrap">
            {compactInfo}
          </Text>
          <Text wrap="truncate-end">
            {rows.map(row => (
              <Text key={`flock-glyph-${row.key}`} color={row.costume ? COSTUME_COLOR[row.costume] : undefined} dimColor={!row.costume}>
                {`${row.state === 'planned' ? '◷' : GLYPH[row.state]} `}
              </Text>
            ))}
          </Text>
        </Box>
      )
    }
    const textRow = (row: RowView) => {
      const color = row.costume ? COSTUME_COLOR[row.costume] : undefined
      const glyph = row.state === 'planned' ? '◷' : GLYPH[row.state]
      const meta = [row.costumeName, row.meta].filter(Boolean).join(' · ')
      const step = [row.steps, row.note].filter(Boolean).join(' · ')
      const stats = row.state === 'planned' ? row.statusWord : [`${w.ctx} ${row.ctxPct}%`, row.tokens, row.cost, row.time].filter(Boolean).join(' · ')
      // Beside the bar while it fits the width; otherwise on a line of its own that wraps, never cut.
      const isBeside = 2 + barW + 1 + [...stats].length <= cols
      return (
        <Box key={`flock-row-${row.key}`} flexDirection="column" marginTop={1}>
          <Text wrap="truncate-end">
            <Text color={color} dimColor={!color}>
              {glyph}
            </Text>
            <Text bold={row.state !== 'planned'} dimColor={row.state === 'planned'}>{` ${row.title}`}</Text>
          </Text>
          <Text wrap="truncate-end">
            <Text color={color} dimColor={!color}>
              {`  ${meta}`}
            </Text>
            <Text dimColor>{step ? ` · ${step}` : ''}</Text>
          </Text>
          <Text wrap="truncate-end">
            <Text color={color} dimColor={!color}>{`  ${barText(row.pct, barW)}`}</Text>
            {isBeside && <Text dimColor>{` ${stats}`}</Text>}
          </Text>
          {!isBeside && (
            <Text dimColor wrap="wrap">
              {`  ${stats}`}
            </Text>
          )}
        </Box>
      )
    }
    // The timeline in letters: the glyph and the costume in a column, then the bar, its axis' length under them.
    const spanW = Math.max(6, Math.min(60, cols - 16))
    return (
      <Box flexDirection="column">
        {head}
        {totals}
        {timeline && (
          <Box key="flock-timeline" flexDirection="column" marginTop={1}>
            {toggleTimeline}
            {!p.isTimelineCollapsed &&
              timeline.bars.map(bar => (
                <Text key={`flock-time-${bar.key}`} color={COSTUME_COLOR[bar.costume]} wrap="truncate-end">
                  {`${GLYPH[bar.state]} ${[...bar.costumeName].slice(0, 12).join('').padEnd(12)} ${spanText(bar, timeline.span, spanW)}`}
                </Text>
              ))}
            {!p.isTimelineCollapsed && (
              <Text dimColor wrap="truncate-end">
                {`${(timeline.hidden > 0 ? `+${timeline.hidden}` : '').padEnd(15)}0${fmtTime(timeline.span).padStart(spanW - 1)}`}
              </Text>
            )}
          </Box>
        )}
        {before.map(textRow)}
        {view.finished > 0 && (
          <Box key="flock-done-head" marginTop={1}>
            {toggleDone}
          </Box>
        )}
        {after.map(textRow)}
      </Box>
    )
  })

  // savvy-progress opens its agents pane by itself (`void $.ui.open`), at a session's start too: the flock pane shows
  // the same, so that one stays shut, unless the person asks for it. The engine marks an opening a person caused
  // (`isByPerson`: a button, a command typed at this machine), wherever savvy-progress stands in the chain; the flag
  // covers an /agents-info without that mark, when savvy-progress stands beneath the flock.
  on('command.run', { command: 'agents-info' }, async ($, e, next) => {
    isAgentsInfo = true
    try {
      return await next(e)
    } finally {
      isAgentsInfo = false
    }
  })

  on('ui.open', { id: SAVVY_PANE }, async ($, e, next) => {
    if (!hideOthers || isAgentsInfo || next.origin.isByPerson) return next(e)
    return { value: { isPlaced: false as const, reason: 'kawkas-flock: the agents are shown in the flock pane' } }
  }).catch(($, e, next) => next(e))
}
