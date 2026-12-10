import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { CostumeKey, Flock, FlockView, Lang, OwnPlan, PlanView, Run, RunStatus, Ui } from '../types'
import { COSTUME_COLOR } from './costumes'
import { DONE_MS, HEAD_H, LINE_H, ROW_H, headerSvg, lineSvg, rowSvg } from './draw'
import { COSTUME_KEYS } from './keys'
import {
  barText,
  completed,
  emptyFlock,
  fromKawkasRules,
  fromSavvy,
  mergePlan,
  pickPlan,
  planLabel,
  planSigOf,
  reported,
  spawned,
  stepBrief,
  stepped,
  viewOf,
  withForeignSteps,
} from './model'

// The engine side of the flock: state, hooks, the two tools and the band. All logic lives in model.ts (pure) and
// all drawing in draw.ts (pure); this module reads state, calls them, and writes state back.

const PLUGIN = 'kawkas-flock'

const flockAtom = atom({ plugin: 'kawkas-flock', key: 'flock' } as const, emptyFlock())
const planAtom = atom({ plugin: 'kawkas-flock', key: 'plan' } as const, null)
const uiAtom = atom({ plugin: 'kawkas-flock', key: 'ui' } as const, { isOpen: false, dismissed: '' })
const nowAtom = atom({ plugin: 'kawkas-flock', key: 'now' } as const, 0)

// Other plugins' state: read, never written. Not declared in our contract, so read as unknown.
const KR_PLAN = { plugin: 'kawkas-rules', key: 'plan' } as const
const SAVVY_FLOW = { plugin: 'savvy-progress', key: 'flow' } as const
const SAVVY_AGENTS = { plugin: 'savvy-progress', key: 'agents' } as const

const OWN_PROGRESS = 'mcp__kawkas-flock__progress'
const OWN_STEP = 'mcp__kawkas-flock__step'
const KR_PROGRESS = 'mcp__kawkas-rules__progress'
const SAVVY_STEP = 'mcp__savvy-progress__step'
const SAVVY_PANE = 'savvy-agents'

/** The line Svg inside the toggle Button (a card): a click anywhere on the flock toggles. Switched on after a desktop check. */
const IS_CARD_TOGGLE = false

const MAX_ALT = 39
const STATUSES: readonly string[] = ['running', 'done', 'failed']

// ---- state read back from the transcript (an older version or a hand edit may have left anything)

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const fin = (v: unknown, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : d)
const isCostume = (v: unknown): v is CostumeKey => typeof v === 'string' && COSTUME_KEYS.includes(v as CostumeKey)

const asRun = (v: unknown): Run | null => {
  if (!isObj(v) || typeof v.id !== 'string' || !isCostume(v.costume) || !STATUSES.includes(String(v.status))) return null
  const r = v as unknown as Run
  return {
    ...r,
    type: typeof r.type === 'string' ? r.type : '',
    description: typeof r.description === 'string' ? r.description : '',
    model: typeof r.model === 'string' ? r.model : 'unknown',
    startedAt: fin(r.startedAt),
    contextTokens: fin(r.contextTokens),
    contextMax: fin(r.contextMax),
    tokens: fin(r.tokens),
    costUsd: fin(r.costUsd),
    requests: fin(r.requests),
    epoch: fin(r.epoch),
  }
}

const asFlock = (v: unknown): Flock => {
  if (!isObj(v) || !Array.isArray(v.runs)) return emptyFlock()
  return {
    runs: v.runs.slice(0, 200).map(asRun).filter((r): r is Run => r !== null),
    deck: Array.isArray(v.deck) ? v.deck.filter(isCostume) : [],
    epoch: fin(v.epoch),
    planSig: typeof v.planSig === 'string' ? v.planSig : '',
  }
}

const asPlan = (v: unknown): OwnPlan | null =>
  isObj(v) && typeof v.title === 'string' && Array.isArray(v.tasks) ? (v as unknown as OwnPlan) : null

const asUi = (v: unknown): Ui =>
  isObj(v) ? { isOpen: v.isOpen === true, dismissed: typeof v.dismissed === 'string' ? v.dismissed : '' } : { isOpen: false, dismissed: '' }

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

// ---- tools

const PROGRESS_SPEC = {
  name: 'progress',
  description:
    "Kawka's Flock: show the task plan's progress in the band above the prompt. Call it once you have split a request " +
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
    "Kawka's Flock, for subagents: report progress on your own task to the band above the prompt. Right after reading " +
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

type Settings = { lang: Lang; hideOthers: boolean; ownTools: 'auto' | 'always' | 'never'; stepReports: boolean }

// Module scope is fine here: register sets it again on every (re)load.
let cfg: Settings = { lang: 'pl', hideOthers: true, ownTools: 'auto', stepReports: false }

// Our registered tools: the full name the engine gave each, and how to take it off again. A reload drops both the
// registrations and this map.
const owned = new Map<'progress' | 'step', { tool: string; dispose: () => Promise<void> }>()
let toolsBusy: Promise<void> = Promise.resolve()
// The 1 s clock: a second session.start re-arms it instead of adding another.
let ticker: { cancel: () => void } | null = null

async function syncTools($: EngineInterface): Promise<void> {
  const names = await toolNames($)
  const want = {
    progress: cfg.ownTools === 'always' || (cfg.ownTools === 'auto' && !names.has(KR_PROGRESS)),
    step: cfg.ownTools === 'always' || (cfg.ownTools === 'auto' && !names.has(SAVVY_STEP)),
  }
  if (want.progress && !owned.has('progress')) owned.set('progress', await $.tool.register(PROGRESS_SPEC))
  if (want.step && !owned.has('step')) owned.set('step', await $.tool.register(STEP_SPEC))
  for (const name of ['progress', 'step'] as const) {
    const got = owned.get(name)
    if (!want[name] && got) {
      owned.delete(name)
      await got.dispose()
    }
  }
}

// One at a time: session.start and prompt.submit may overlap.
async function ensureTools($: EngineInterface): Promise<void> {
  toolsBusy = toolsBusy.then(() => syncTools($)).catch(() => undefined)
  return toolsBusy
}

async function currentPlan($: EngineInterface): Promise<PlanView | null> {
  const [own, kr, savvy] = await Promise.all([read($, planAtom), readKawkasRulesPlan($), readSavvyFlow($)])
  return pickPlan(asPlan(own), fromKawkasRules(kr), fromSavvy(savvy))
}

// Writes `now` once a second: while the list is open and a bird is running, and for a moment after a bird finished,
// so the once-only cuckoo ends in the drawing and a later redraw does not play it again.
async function tick($: EngineInterface): Promise<void> {
  const ui = asUi(await read($, uiAtom))
  const flock = asFlock(await read($, flockAtom))
  const isLive = ui.isOpen && flock.runs.some(r => r.status === 'running')
  const lastEnd = Math.max(0, ...flock.runs.map(r => fin(r.endedAt)))
  if (!isLive && !lastEnd) return
  const at = await $.clock.now()
  if (!isLive && at - lastEnd > DONE_MS + 1000) return
  await update($, nowAtom, () => at)
}

const ALIVE: readonly string[] = ['pending', 'running', 'paused']

// Runs left `running` whose `turn.complete` was missed (an earlier process, a reload): an agent the engine lists as
// completed is done; one it lists as failed or killed, or no longer lists, is failed.
async function closeStale($: EngineInterface): Promise<void> {
  const flock = asFlock(await read($, flockAtom))
  if (!flock.runs.some(r => r.status === 'running')) return
  const tasks = new Map((await $.agent.list()).map(a => [a.id, String(a.taskStatus)]))
  const at = await $.clock.now()
  const ended = (r: Run): RunStatus | null => {
    const task = tasks.get(r.agentId ?? r.id)
    return task !== undefined && ALIVE.includes(task) ? null : task === 'completed' ? 'done' : 'failed'
  }
  await update(
    $,
    flockAtom,
    prev => {
      const f = asFlock(prev)
      return {
        ...f,
        runs: f.runs.map((r): Run => {
          const status = r.status === 'running' ? ended(r) : null
          return status ? { ...r, status, endedAt: at } : r
        }),
      }
    },
    { lasts: 'transcript' },
  )
}

type Band = { view: FlockView; ui: Ui; at: number }

// What the band draws now, or null when it draws nothing (no plan and no run, or the close button hid it).
// Reads only, so a render hook may call it: the reads subscribe the drawing.
async function bandOf($: EngineInterface): Promise<Band | null> {
  const [rawFlock, rawPlan, rawUi, tickAt, kr, flow, savvyAgents] = await Promise.all([
    read($, flockAtom),
    read($, planAtom),
    read($, uiAtom),
    read($, nowAtom),
    readKawkasRulesPlan($),
    readSavvyFlow($),
    readSavvyAgents($),
  ])
  const flock = withForeignSteps(asFlock(rawFlock), savvyAgents)
  const ui = asUi(rawUi)
  const plan = pickPlan(asPlan(rawPlan), fromKawkasRules(kr), fromSavvy(flow))
  // No clock here: the ticking `now`, or the latest moment the flock itself knows.
  const at = Math.max(fin(tickAt), ...flock.runs.map(r => Math.max(fin(r.startedAt), fin(r.endedAt))))
  const view = viewOf(flock, plan, ui, at, cfg.lang)
  return view && ui.dismissed !== view.sig ? { view, ui, at } : null
}

export const register: Register = (on, options) => {
  cfg = {
    lang: options.language === 'en' ? 'en' : 'pl',
    hideOthers: options.hideOthers !== 'no',
    ownTools: options.ownTools === 'always' || options.ownTools === 'never' ? options.ownTools : 'auto',
    stepReports: options.stepReports === 'all',
  }
  const { hideOthers, stepReports } = cfg

  on('session.start', async ($, e, next) => {
    const started = await next(e)
    await ensureTools($)
    ticker?.cancel()
    ticker = $.clock.every(1000, () => void tick($).catch(() => undefined))
    await closeStale($).catch(() => undefined)
    return started
  })

  on('prompt.submit', async ($, e, next) => {
    await ensureTools($)
    return next(e)
  }).catch(($, e, next) => next(e))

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
      const tool = names.has(SAVVY_STEP) ? SAVVY_STEP : (owned.get('step')?.tool ?? '')
      if (tool) prompt += stepBrief(tool)
    }
    const started = await next(prompt === e.prompt ? e : { ...e, prompt })
    if (started.deny !== undefined) return started

    // Drawn before `update`, which may run its change more than once.
    const rand = Array.from({ length: 12 }, () => Math.random())
    const at = await $.clock.now()
    const sig = planSigOf(await currentPlan($))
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
          },
          sig,
          rand,
        ),
      { lasts: 'transcript' },
    )
    return started
  }).catch(($, e, next) => next(e))

  on('turn.step', async function* ($, e, next) {
    const result = yield* next(e)
    const agentId = e.agentId
    const usage = result.usage
    if (!agentId || !usage) return result
    const flock = asFlock(await read($, flockAtom))
    if (!flock.runs.some(r => r.agentId === agentId)) return result
    const model = usage.model || e.model
    const effort = typeof e.effort === 'string' ? e.effort : undefined
    await update($, flockAtom, prev => stepped(asFlock(prev), agentId, usage, model, effort), { lasts: 'transcript' })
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
        // The band misses one completion; the turn goes on.
      }
    }
    return next(e)
  })

  // ---- the band

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const band = await bandOf($)
    if (!band) return next(e)
    const { view, at } = band
    const r = $.ui.resolve(e)
    const { Box, Button } = r

    const sig = view.sig
    const toggle = () => update($, uiAtom, prev => ({ ...asUi(prev), isOpen: !asUi(prev).isOpen }))
    const dismiss = () => update($, uiAtom, prev => ({ ...asUi(prev), dismissed: sig }))
    const isOpen = view.line.isOpen
    const dismissButton = <Button key="flock-dismiss" label="✕" plain role="dismiss" onPress={dismiss} />

    // Rows the band may take: the line, the header and the list.
    const maxRows = Math.max(1, Math.round(fin(e.props.maxRows, 20)))

    // The terminal's element table is completed with an `Svg` that draws nothing: test the surface too.
    if (e.surface !== 'terminal' && 'Svg' in r) {
      const { Svg } = r
      const W = Math.max(180, Math.min(1600, fin(e.props.bodyColumns, 100) * 8 - 64))
      const room = Math.max(0, maxRows - 2)
      const rows = isOpen ? view.rows.slice(0, room) : []
      const header = { ...view.header, hiddenRows: view.header.hiddenRows + (isOpen ? view.rows.length - rows.length : 0) }
      const list = isOpen && rows.length > 0 ? (
        <Box flexDirection="column">
          <Svg key="flock-header" source={headerSvg(header, W)} alt={clipAlt(header.title)} width={W} height={HEAD_H} />
          {rows.map(row => (
            <Svg
              key={`flock-row-${row.key}`}
              source={rowSvg(row, W, at)}
              alt={clipAlt(`${row.costumeName}: ${row.title}`)}
              width={W}
              height={ROW_H}
            />
          ))}
        </Box>
      ) : null
      const line = IS_CARD_TOGGLE ? (
        <Box flexDirection="row" alignItems="center" gap={1}>
          <Button key="flock-toggle" plain label={view.line.summary} onPress={toggle}>
            <Svg source={lineSvg(view.line, W, at, { chevron: true })} alt={clipAlt(view.line.summary)} width={W} height={LINE_H} />
          </Button>
          {dismissButton}
        </Box>
      ) : (
        <Box flexDirection="row" alignItems="center" gap={1}>
          <Svg source={lineSvg(view.line, W, at)} alt={clipAlt(view.line.summary)} width={W} height={LINE_H} />
          <Button key="flock-toggle" plain label={isOpen ? '▴' : '▾'} onPress={toggle} />
          {dismissButton}
        </Box>
      )
      return (
        <Box flexDirection="column">
          {list}
          {line}
        </Box>
      )
    }

    return terminal(r, view, Math.max(0, maxRows - 1), fin(e.props.bodyColumns, 80), toggle, dismissButton)
  })

  // The terminal: one line, and when open one line per row above it.
  const terminal = (
    r: ReturnType<EngineInterface['ui']['resolve']>,
    view: FlockView,
    room: number,
    cols: number,
    toggle: () => unknown,
    dismissButton: unknown,
  ) => {
    const { Box, Text, Button } = r
    const { line } = view
    const rows = line.isOpen ? view.rows.slice(0, room) : []
    const more = line.planned + line.hiddenBirds
    const barW = Math.max(6, Math.min(30, cols - 20 - line.birds.length * 2))
    const pct = line.isFinished ? 1 : line.percent / 100
    return (
      <Box flexDirection="column">
        {rows.map(row => {
          const color = row.costume ? COSTUME_COLOR[row.costume] : undefined
          const glyph = row.state === 'planned' ? '◷' : GLYPH[row.state]
          const stats = [row.steps, row.time, row.cost].filter(Boolean).join(' · ')
          return (
            <Box key={`flock-row-${row.key}`}>
              <Text wrap="truncate-end">
                <Text color={color} dimColor={!color}>
                  {glyph} {row.costumeName}
                </Text>
                {` ${row.title}  `}
                <Text color={color} dimColor={!color}>
                  {barText(row.pct, 10)}
                </Text>
                <Text dimColor>{stats ? ` ${stats}` : ` ${row.statusWord}`}</Text>
              </Text>
            </Box>
          )
        })}
        <Box flexDirection="row" gap={1}>
          <Text wrap="truncate-end">
            <Text>◆ </Text>
            {line.birds.map((b, i) => (
              <Text key={`b${i}`} color={b.costume ? COSTUME_COLOR[b.costume] : undefined}>
                {b.state === 'planned' ? '◷' : GLYPH[b.state]}
              </Text>
            ))}
            {more > 0 ? <Text dimColor>{` +${more}`}</Text> : null}
            <Text>{` ${barText(pct, barW)} `}</Text>
            <Text bold>{`${line.percent}%`}</Text>
          </Text>
          <Button key="flock-toggle" plain label={line.isOpen ? '▴' : '▾'} onPress={toggle} />
          {dismissButton as never}
        </Box>
      </Box>
    )
  }

  // ---- the other bands: ours replaces them while it draws

  on('ui.render', { component: 'AbovePromptList' }, async ($, e, next) => {
    if (!hideOthers) return next(e)
    const rows = e.props.rows
    const ours = rows.filter(row => row.plugin === PLUGIN)
    // Ours stands in for theirs only while it draws something.
    if (!ours.length || !(await bandOf($))) return next(e)
    const rest = rows.filter(row => row.plugin !== PLUGIN && row.plugin !== 'kawkas-rules' && row.plugin !== 'savvy-progress')
    return next({ ...e, props: { ...e.props, rows: [...rest, ...ours] } })
  }).catch(($, e, next) => next(e))

  // savvy-progress opens its agents pane by itself (`void $.ui.open`): the flock shows the same, so it stays shut.
  on('ui.open', { id: SAVVY_PANE }, async ($, e, next) => {
    // An idle flock leaves the pane alone, so /agents-info still opens it.
    if (!hideOthers || !(await bandOf($))) return next(e)
    return { value: { isPlaced: false as const, reason: 'kawkas-flock: the agents are shown in the band above the prompt' } }
  }).catch(($, e, next) => next(e))
}
