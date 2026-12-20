import type {
  BirdView,
  CostumeKey,
  Flock,
  FlockView,
  Lang,
  OwnPlan,
  Past,
  Pause,
  PlanTask,
  PlanView,
  RowView,
  Run,
  RunStatus,
  SegmentView,
  TimeBar,
  TimelineView,
  Ui,
} from '../types'
import { COSTUME_KEYS } from './keys'
import { effortWord, stringsOf } from './strings'
import type { Strings } from './strings'

// All of the flock's logic, pure: plain data in, plain data out. No clock, no randomness, no state:
// time (`at`) and random numbers come in as arguments. Only register.tsx talks to the engine.

export const MAX_RUNS = 40
export const MAX_BIRDS = 8
export const MAX_ROWS = 8
export const MAX_TASKS = 50
export const MAX_TITLE = 120
// Bounds on what a step report or a foreign state may make us draw or walk through.
const MAX_STEPS = 1000
const MAX_FOREIGN = 200
const MAX_PAUSES = 20
/** The timeline's shortest axis: two agents started a moment ago do not fill it at once. */
const MIN_SPAN = 15_000
const LEVELS: readonly string[] = ['Z0', 'Z1', 'Z2', 'Z3', 'Z4', 'Z5']

// ---- small helpers for untrusted input

type Obj = Record<string, unknown>

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
/** An own property only: a `__proto__` key or an inherited field never counts. */
const own = (o: Obj, k: string): unknown => (Object.hasOwn(o, k) ? o[k] : undefined)
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const num = (v: unknown): number => (isNum(v) ? v : 0)
const clip = (s: string, max: number = MAX_TITLE): string => (s.length > max ? s.slice(0, Math.max(1, max - 1)) + '…' : s)
const str = (v: unknown, max: number = MAX_TITLE): string => (typeof v === 'string' ? clip(v.trim(), max) : '')
const count = (v: unknown, max: number): number => Math.min(max, Math.max(0, Math.round(num(v))))
const isCostume = (v: unknown): v is CostumeKey => typeof v === 'string' && COSTUME_KEYS.includes(v as CostumeKey)

/** Savvy-progress's `norm`: how a task title and an agent description are matched. */
const norm = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

// ---- cost, window, names and formats
// Structure adapted from savvy-progress (MIT, johnnyvizz). Prices: the official Claude list prices
// (global routing; no batch, fast-mode or US-only multipliers) from
// https://platform.claude.com/docs/en/about-claude/pricing, checked 2026-12-10.

// USD per million tokens: input, output, cache read, cache write. The first row that
// matches a model id wins, so a release sits above its family.
// The engine reports tokens, not money, so the cost is an estimate. It reports one
// cache-write count with no split by lifetime; writes are priced at the 1-hour rate
// (2x input), which is what Claude Code writes on a subscription.
type Price = [input: number, output: number, cacheRead: number, cacheWrite: number]

const PRICES: [RegExp, Price][] = [
  [/(fable|mythos)-5-2(?!\d)/, [8, 40, 0.2, 16]],
  [/(fable|mythos)-5-1/, [10, 50, 0.25, 20]],
  [/fable|mythos/, [10, 50, 1, 20]],
  [/opus-5-5/, [4, 20, 0.2, 8]],
  // Retired Opus 4.1 and Opus 4 ('opus-4' with no minor version after it; a date such as -20250514 is not one).
  [/opus-4-1(?!\d)|opus-4(?!-\d{1,2}(?!\d))/, [15, 75, 1.5, 30]],
  [/opus/, [5, 25, 0.5, 10]],
  [/sonnet-5-5/, [2, 10, 0.1, 4]],
  [/sonnet-5/, [2, 10, 0.2, 4]],
  [/sonnet/, [3, 15, 0.3, 6]],
  [/haiku-5-5/, [0.1, 0.5, 0.01, 0.2]],
  [/haiku/, [1, 5, 0.1, 2]],
]

// Haiku 5.5 is priced by prompt length: a request whose prompt (input, cache reads and
// cache writes together) is over 100,000 tokens pays these prices instead.
const HAIKU_LONG_PROMPT = 100_000
const HAIKU_LONG: Price = [0.5, 2.5, 0.05, 1]

export type Usage = {
  input_tokens: number
  output_tokens: number
  cache_read_input_tokens: number
  cache_creation_input_tokens: number
}

const priceOf = (model: string, prompt: number): Price => {
  const id = model.toLowerCase()
  if (prompt > HAIKU_LONG_PROMPT && /haiku-5-5/.test(id)) return HAIKU_LONG
  return PRICES.find(([re]) => re.test(id))?.[1] ?? [4, 20, 0.2, 8]
}

// `isRequest` says the usage is one model request, which is what a prompt-length price
// is set by; a turn's sum is priced at the model's ordinary prices.
export const costOf = (model: string, u: Usage, isRequest: boolean): number => {
  const prompt = isRequest ? (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0) : 0
  const [i, o, r, w] = priceOf(model, prompt)
  return (
    ((u.input_tokens || 0) * i +
      (u.output_tokens || 0) * o +
      (u.cache_read_input_tokens || 0) * r +
      (u.cache_creation_input_tokens || 0) * w) /
    1e6
  )
}

// Haiku 4.5 and the Claude 3 models have a 200K window; the rest, Haiku 5.5 included, 1M.
export const windowOf = (model: string): number => (/haiku-4|claude-3/i.test(model) ? 200_000 : 1_000_000)

export const modelName = (id: string): string => {
  const m = /(fable|mythos|opus|sonnet|haiku)-(\d+)(?:-(\d{1,2})(?!\d))?/i.exec(id)
  const [, family = '', major = '', minor] = m ?? []
  if (!family) return id.replace(/^claude-/, '').replace(/\[.*\]$/, '') || '—'
  return `${family.charAt(0).toUpperCase()}${family.slice(1).toLowerCase()} ${major}${minor ? '.' + minor : ''}`
}

export const fmtTokens = (n: number): string =>
  n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : `${Math.round(n)}`

export const fmtCost = (usd: number): string => `$${usd < 10 ? usd.toFixed(2) : usd.toFixed(1)}`

export const fmtTime = (ms: number): string => {
  const s = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

// ---- the flock

export const emptyFlock = (): Flock => ({ runs: [], deck: [], epoch: 0, planSig: '' })

/**
 * The next costume. A non-empty deck gives its first card. An empty deck starts a new cycle of all 12:
 * Fisher-Yates driven by `rand` (numbers in [0,1); a missing or bad one counts as 0), then the costumes in
 * `busy` (worn by running birds) move to the end, order kept, so a new bird avoids them while it can.
 */
export const drawCostume = (
  deck: readonly CostumeKey[],
  busy: readonly CostumeKey[],
  rand: readonly number[],
): { costume: CostumeKey; deck: CostumeKey[] } => {
  // A deck restored from state is checked: unknown keys and repeats are dropped.
  const kept = Array.isArray(deck) ? deck.filter((k, i) => isCostume(k) && deck.indexOf(k) === i) : []
  const [first, ...rest] = kept
  if (first) return { costume: first, deck: rest }

  const cycle = [...COSTUME_KEYS]
  for (let i = cycle.length - 1, k = 0; i > 0; i--, k++) {
    const r = rand[k]
    const u = isNum(r) && r > 0 ? Math.min(r, 1 - Number.EPSILON) : 0
    const j = Math.min(i, Math.floor(u * (i + 1)))
    const t = cycle[i] as CostumeKey
    cycle[i] = cycle[j] as CostumeKey
    cycle[j] = t
  }
  const isBusy = new Set(Array.isArray(busy) ? busy : [])
  const ordered = [...cycle.filter(k => !isBusy.has(k)), ...cycle.filter(k => isBusy.has(k))]
  const [costume = 'strazak', ...left] = ordered
  return { costume, deck: left }
}

export type SpawnInfo = { id: string; agentId?: string; type: string; description: string; model: string; at: number; isWorkflow?: boolean; donePlan?: string }

/**
 * At most MAX_RUNS: the finished runs of older batches go first, then the oldest finished ones, then the oldest of
 * all. What the batch's own dropped runs worked and cost is added to `past`, so its totals stay right.
 */
const capRuns = (runs: Run[], epoch: number, before: Past | undefined): { runs: Run[]; past?: Past } => {
  let list = runs
  let past = before
  while (list.length > MAX_RUNS) {
    const old = list.findIndex(r => r.status !== 'running' && r.epoch !== epoch)
    const gone = list[old >= 0 ? old : Math.max(0, list.findIndex(r => r.status !== 'running'))] as Run
    list = list.filter(r => r !== gone)
    if (old >= 0) continue
    const to = gone.endedAt ?? gone.startedAt
    past = {
      done: (past?.done ?? 0) + (gone.status === 'done' ? 1 : 0),
      failed: (past?.failed ?? 0) + (gone.status === 'failed' ? 1 : 0),
      tokens: (past?.tokens ?? 0) + gone.tokens,
      costUsd: (past?.costUsd ?? 0) + gone.costUsd,
      from: Math.min(past?.from ?? gone.startedAt, gone.startedAt),
      to: Math.max(past?.to ?? to, to),
    }
  }
  return { runs: list, ...(past ? { past } : {}) }
}

/** The breaks of a run that works again at `at`. Work that began before the recorded end means it never stopped: no break. */
const pausesAt = (r: Run, at: number): Pause[] | undefined => {
  if (r.status === 'running' || r.endedAt === undefined || !(at > r.endedAt)) return r.pauses
  const all = [...(r.pauses ?? []), { from: r.endedAt, to: at }]
  if (all.length <= MAX_PAUSES) return all
  // Too many: the shortest one is the least loss.
  const least = all.reduce((a, b) => (b.to - b.from < a.to - a.from ? b : a))
  return all.filter(p => p !== least)
}

/**
 * A subagent started. A new batch (epoch) begins when the plan's signature changed, or when there is no plan
 * and nothing is running; finished runs of older batches are kept, hidden, while there is room, in case their agent is
 * resumed. A spawn whose id is known (a resumed agent) keeps its run and costume and runs again, the break noted.
 */
export const spawned = (flock: Flock, info: SpawnInfo, planSig: string, rand: readonly number[]): Flock => {
  const id = str(info.id, 200)
  const sig = typeof planSig === 'string' ? planSig : ''
  const isNewEpoch = sig !== flock.planSig || (sig === '' && !flock.runs.some(r => r.status === 'running'))
  const epoch = isNewEpoch ? flock.epoch + 1 : flock.epoch
  const runs = flock.runs
  const past = isNewEpoch ? undefined : flock.past
  const donePlan = str(info.donePlan, 200) || undefined
  const model = str(info.model) || 'unknown'
  const at = num(info.at)
  const epochAt = isNewEpoch ? at : flock.epochAt

  const resumed = runs.find(r => r.id === id)
  if (resumed) {
    return {
      ...flock,
      epoch,
      epochAt,
      planSig: sig,
      donePlan,
      past,
      runs: runs.map(r =>
        r.id !== id
          ? r
          : {
              ...r,
              agentId: str(info.agentId, 200) || r.agentId,
              model,
              contextMax: windowOf(model),
              status: 'running',
              endedAt: undefined,
              pauses: pausesAt(r, at),
              epoch,
            },
      ),
    }
  }

  const busy = runs.filter(r => r.status === 'running').map(r => r.costume)
  const drawn = drawCostume(flock.deck, busy, rand)
  const agentId = str(info.agentId, 200)
  const run: Run = {
    id,
    ...(agentId ? { agentId } : {}),
    type: str(info.type),
    description: str(info.description),
    model,
    status: 'running',
    startedAt: at,
    contextTokens: 0,
    contextMax: windowOf(model),
    tokens: 0,
    costUsd: 0,
    requests: 0,
    costume: drawn.costume,
    epoch,
    ...(info.isWorkflow ? { isWorkflow: true } : {}),
  }
  return { ...capRuns([...runs, run], epoch, past), deck: drawn.deck, epoch, epochAt, planSig: sig, ...(donePlan ? { donePlan } : {}) }
}

const sumTokens = (u: Usage): number =>
  num(u.input_tokens) + num(u.output_tokens) + num(u.cache_read_input_tokens) + num(u.cache_creation_input_tokens)

const cleanUsage = (u: Usage): Usage => ({
  input_tokens: Math.max(0, num(u?.input_tokens)),
  output_tokens: Math.max(0, num(u?.output_tokens)),
  cache_read_input_tokens: Math.max(0, num(u?.cache_read_input_tokens)),
  cache_creation_input_tokens: Math.max(0, num(u?.cache_creation_input_tokens)),
})

/**
 * One model request of a subagent (savvy-progress's `turn.step`): live context, tokens add up, cost adds up.
 * `at` is when the request began: an agent resumed by a message starts no new spawn, so its break ends there.
 */
export const stepped = (flock: Flock, agentId: string, usage: Usage, model: string, effort?: string, at?: number): Flock => {
  if (!agentId || !flock.runs.some(r => r.agentId === agentId)) return flock
  const u = cleanUsage(usage)
  return {
    ...flock,
    runs: flock.runs.map((r): Run => {
      if (r.agentId !== agentId) return r
      const m = str(model) || r.model
      const e = typeof effort === 'string' && effort.trim() ? str(effort, 20) : r.effort
      return {
        ...r,
        model: m,
        ...(e ? { effort: e } : {}),
        status: 'running',
        endedAt: undefined,
        pauses: pausesAt(r, num(at)),
        contextTokens: sumTokens(u),
        contextMax: windowOf(m),
        tokens: r.tokens + sumTokens(u),
        costUsd: r.costUsd + costOf(m, u, true),
        requests: r.requests + 1,
      }
    }),
  }
}

/**
 * A subagent's turn ended (savvy-progress's `turn.complete`). The turn's usage counts only when no request was seen.
 * An agent carried over from an older batch joins the current one, so its end stays in view.
 */
export const completed = (flock: Flock, agentId: string, isAnswer: boolean, at: number, usage?: Usage & { model?: string }): Flock => {
  if (!agentId || !flock.runs.some(r => r.agentId === agentId)) return flock
  return {
    ...flock,
    runs: flock.runs.map((r): Run => {
      if (r.agentId !== agentId) return r
      const fallback = r.requests === 0 && usage ? usage : null
      const model = fallback ? str(fallback.model) || r.model : r.model
      return {
        ...r,
        status: isAnswer ? 'done' : 'failed',
        endedAt: num(at),
        epoch: flock.epoch,
        ...(fallback
          ? { model, tokens: sumTokens(cleanUsage(fallback)), costUsd: costOf(model, cleanUsage(fallback), false) }
          : {}),
      }
    }),
  }
}

/** A subagent's own `step` report (savvy-progress's `step` tool): steps clamped, note clipped. */
export const reported = (flock: Flock, agentId: string, input: unknown): { flock: Flock; isMatched: boolean } => {
  if (!agentId || !flock.runs.some(r => r.agentId === agentId)) return { flock, isMatched: false }
  const o = isObj(input) ? input : {}
  const note = str(own(o, 'note'))
  return {
    isMatched: true,
    flock: {
      ...flock,
      runs: flock.runs.map((r): Run => {
        if (r.agentId !== agentId) return r
        const total = count(isNum(own(o, 'total')) ? own(o, 'total') : r.stepTotal, MAX_STEPS)
        const done = count(isNum(own(o, 'done')) ? own(o, 'done') : r.stepDone, MAX_STEPS)
        const { stepNote: _, ...rest } = r
        return { ...rest, stepTotal: total, stepDone: total ? Math.min(total, done) : done, ...(note ? { stepNote: note } : {}) }
      }),
    },
  }
}

// ---- plans

const levelOf = (v: unknown): string => {
  const t = String(typeof v === 'string' ? v : '').trim().toUpperCase()
  return LEVELS.includes(t) ? t : ''
}

const blankPlan = (): OwnPlan => ({ title: '', tasks: [], total: 0, done: 0, isFinished: false })

const isNewPlan = (prev: OwnPlan | null, title: unknown): boolean =>
  !prev || prev.isFinished || (typeof title === 'string' && clip(title.trim(), MAX_TITLE) !== prev.title)

/** Our own `progress` tool: kawkas-rules band.tsx's `merge` + `isNewPlan`, the level kept as `hint`. */
export const mergePlan = (prev: OwnPlan | null, input: unknown): OwnPlan => {
  const o = isObj(input) ? input : {}
  const title = own(o, 'title')
  const rawTasks = own(o, 'tasks')
  const rawDone = own(o, 'done')
  const base = isNewPlan(prev, title) || !prev ? blankPlan() : prev
  const tasks: PlanTask[] = Array.isArray(rawTasks)
    ? rawTasks
        .filter((t): t is Obj => isObj(t) && str(own(t, 'title')) !== '')
        .slice(0, MAX_TASKS)
        .map(t => ({ title: str(own(t, 'title')), hint: levelOf(own(t, 'level')) }))
    : base.tasks
  const total = tasks.length || base.total
  const done = Math.min(total || Infinity, Math.max(0, Math.round(isNum(rawDone) ? rawDone : base.done)))
  const isFinished = own(o, 'finished') === true
  return {
    title: str(title) || base.title,
    tasks,
    total,
    done: isFinished ? total : done,
    isFinished,
  }
}

/** '2/5 · Z3' (the level of the task being worked on), '✓' when finished, '…' with no tasks. */
export const planLabel = (p: OwnPlan): string => {
  if (p.isFinished) return '✓'
  if (!p.total) return '…'
  const hint = p.tasks[p.done]?.hint
  return `${p.done}/${p.total}${hint ? ' · ' + hint : ''}`
}

// A foreign plan: an object with a string title and numeric total and done; anything else is null.
const foreignPlan = (
  value: unknown,
  source: PlanView['source'],
  hintOf: (t: Obj) => string,
): PlanView | null => {
  if (!isObj(value)) return null
  const title = own(value, 'title')
  const total = own(value, 'total')
  const done = own(value, 'done')
  if (typeof title !== 'string' || !isNum(total) || !isNum(done)) return null
  const raw = own(value, 'tasks')
  const tasks: PlanTask[] = Array.isArray(raw)
    ? raw
        .slice(0, MAX_TASKS * 4)
        .filter((t): t is Obj => isObj(t) && str(own(t, 'title')) !== '')
        .slice(0, MAX_TASKS)
        .map(t => ({ title: str(own(t, 'title')), hint: hintOf(t) }))
    : []
  const tot = count(total, 10_000) || tasks.length
  const isFinished = own(value, 'isFinished') === true
  return { source, title: str(title), tasks, total: tot, done: isFinished ? tot : Math.min(tot, count(done, 10_000)), isFinished }
}

/** kawkas-rules' state `plan` (band.tsx's `Plan`). */
export const fromKawkasRules = (value: unknown): PlanView | null => foreignPlan(value, 'kawkas-rules', t => levelOf(own(t, 'level')))

/** savvy-progress's state `flow` (its `Flow`); the task's tier is the hint. */
export const fromSavvy = (value: unknown): PlanView | null => foreignPlan(value, 'savvy-progress', t => str(own(t, 'tier'), 20))

/** The first unfinished of own, savvy, kawkas-rules; else the first finished in that order; else null. */
export const pickPlan = (ownPlan: OwnPlan | null, kawkasRules: PlanView | null, savvy: PlanView | null): PlanView | null => {
  const list: PlanView[] = [
    ...(ownPlan ? [{ ...ownPlan, source: 'own' as const }] : []),
    ...(savvy ? [savvy] : []),
    ...(kawkasRules ? [kawkasRules] : []),
  ]
  return list.find(p => !p.isFinished) ?? list[0] ?? null
}

/** '' for no plan or a finished one, else `${source}:${title}`. */
export const planSigOf = (plan: PlanView | null): string => (plan && !plan.isFinished ? `${plan.source}:${plan.title}` : '')

/** '' unless the plan is finished, else its `${source}:${title}`: what SpawnInfo's `donePlan` takes. */
export const donePlanOf = (plan: PlanView | null): string => (plan?.isFinished ? clip(`${plan.source}:${plan.title}`, 200) : '')

/** savvy-progress's `agents`: their self-reported steps fill a run of ours that has none of its own. */
export const withForeignSteps = (flock: Flock, savvyAgents: unknown): Flock => {
  if (!Array.isArray(savvyAgents)) return flock
  const steps = new Map<string, { done: number; total: number; note: string }>()
  for (const a of savvyAgents.slice(0, MAX_FOREIGN)) {
    if (!isObj(a)) continue
    const agentId = own(a, 'agentId')
    const total = own(a, 'stepTotal')
    const done = own(a, 'stepDone')
    if (typeof agentId !== 'string' || !agentId || (!isNum(total) && !isNum(done))) continue
    const t = count(total, MAX_STEPS)
    const d = count(done, MAX_STEPS)
    steps.set(agentId, { total: t, done: t ? Math.min(t, d) : d, note: str(own(a, 'stepNote')) })
  }
  if (!steps.size) return flock
  let isChanged = false
  const runs = flock.runs.map((r): Run => {
    const s = r.agentId !== undefined ? steps.get(r.agentId) : undefined
    if (!s || r.stepTotal !== undefined || r.stepDone !== undefined) return r
    isChanged = true
    return { ...r, stepTotal: s.total, stepDone: s.done, ...(s.note ? { stepNote: s.note } : {}) }
  })
  return isChanged ? { ...flock, runs } : flock
}

// ---- the view

/** A run's progress 0..1: done 1; steps known stepDone/stepTotal (at most 0.95 while running); failed without steps 0.4; else null. */
const pctOf = (r: Run): number | null => {
  if (r.status === 'done') return 1
  if (r.stepTotal) {
    const p = Math.min(1, Math.max(0, (r.stepDone ?? 0) / r.stepTotal))
    return r.status === 'running' ? Math.min(0.95, p) : p
  }
  return r.status === 'failed' ? 0.4 : null
}

/** When a run worked, up to its end or `at`, oldest first: more than one round when it was resumed. */
const roundsOf = (r: Run, at: number): Pause[] => {
  const all: Pause[] = []
  let from = r.startedAt
  for (const p of r.pauses ?? []) {
    all.push({ from, to: Math.max(from, p.from) })
    from = Math.max(from, p.to)
  }
  all.push({ from, to: Math.max(from, r.endedAt ?? at) })
  return all
}

/** A run's working time, its breaks left out. */
const elapsed = (r: Run, at: number): number => roundsOf(r, at).reduce((sum, x) => sum + x.to - x.from, 0)

/** The time in which at least one of these rounds was going on. */
const busyTime = (rounds: Pause[]): number => {
  let sum = 0
  let end = -Infinity
  for (const { from, to } of [...rounds].sort((a, b) => a.from - b.from)) {
    sum += Math.max(0, to - Math.max(from, end))
    end = Math.max(end, to)
  }
  return sum
}

const ctxPctOf = (r: Run): number => (r.contextMax > 0 ? Math.min(100, Math.max(0, Math.round((r.contextTokens / r.contextMax) * 100))) : 0)

const metaOf = (r: Run, s: Strings): string => (r.effort ? `${modelName(r.model)} · ${effortWord(s, r.effort)}` : modelName(r.model))

const runRow = (r: Run, s: Strings, at: number): RowView => ({
  key: r.id,
  state: r.status,
  costume: r.costume,
  ...(r.endedAt !== undefined ? { endedAt: r.endedAt } : {}),
  title: r.description,
  costumeName: s.costume[r.costume] ?? r.costume,
  meta: metaOf(r, s),
  pct: pctOf(r),
  steps: r.stepTotal ? `${r.stepDone ?? 0}/${r.stepTotal}` : '',
  note: r.stepNote ?? '',
  ctxPct: ctxPctOf(r),
  tokens: fmtTokens(r.tokens),
  cost: '≈' + fmtCost(r.costUsd),
  time: fmtTime(elapsed(r, at)),
  statusWord: s.status[r.status],
})

const plannedRow = (t: PlanTask, n: number, s: Strings): RowView => ({
  key: `plan:${n}`,
  state: 'planned',
  costume: null,
  title: t.title,
  costumeName: s.asleep,
  meta: t.hint,
  pct: null,
  steps: '',
  note: '',
  ctxPct: 0,
  tokens: '',
  cost: '',
  time: '',
  statusWord: s.status.planned,
})

/** The batch's finished agents that are no longer among the runs. */
const pastCount = (flock: Flock): number => (flock.past ? flock.past.done + flock.past.failed : 0)

/**
 * The batch's agents on one axis, from its start to now (or to the last end). `shown` are the runs the list has room
 * for. What an agent did before the batch began is left out: an agent carried over from an older one starts at 0.
 */
const timelineOf = (flock: Flock, visible: readonly Run[], shown: ReadonlySet<string>, s: Strings, at: number): TimelineView | null => {
  if (visible.length < 2) return null
  const current = visible.filter(r => r.epoch === flock.epoch)
  const start = flock.epochAt ?? Math.min(...(current.length ? current : visible).map(r => r.startedAt))
  const endOf = (r: Run): number => Math.max(r.startedAt, r.endedAt ?? at)
  const bars = visible
    .filter(r => shown.has(r.id))
    .sort((a, b) => a.startedAt - b.startedAt)
    .map((r): TimeBar => {
      const all = roundsOf(r, at)
      const rounds = all.filter((x, i) => x.to > start || i === all.length - 1)
      return {
        key: r.id,
        costume: r.costume,
        state: r.status,
        costumeName: s.costume[r.costume] ?? r.costume,
        title: r.description,
        rounds: rounds.map(x => ({ from: Math.max(0, x.from - start), to: Math.max(0, x.to - start) })),
        isCut: (rounds[0]?.from ?? start) < start,
      }
    })
  return { bars, span: Math.max(MIN_SPAN, ...visible.map(r => endOf(r) - start)), hidden: visible.length + pastCount(flock) - bars.length }
}

const TICK_STEPS = [5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10_800, 21_600, 43_200, 86_400]

/** Round marks from 0 up to `span` ms, at most `max` of them after 0; the last one's label carries the unit. */
export const ticksOf = (span: number, max: number): { at: number; label: string }[] => {
  const sec = Math.max(1, num(span) / 1000)
  const most = Math.max(1, Math.floor(num(max)))
  let step = TICK_STEPS.find(x => sec / x < most + 1) ?? 86_400
  while (sec / step >= most + 1) step *= 2
  const [unit, word] = step < 60 ? [1, 's'] : step < 3600 ? [60, 'min'] : [3600, 'h']
  const n = Math.floor(sec / step)
  return Array.from({ length: n + 1 }, (_, i) => ({ at: i * step * 1000, label: `${(i * step) / unit}${i === n ? ` ${word}` : ''}` }))
}

/** Everything the band draws, or null when there is no plan and no visible run. */
export const viewOf = (flock: Flock, given: PlanView | null, ui: Ui, at: number, lang: Lang): FlockView | null => {
  const s = stringsOf(lang)
  const visible = flock.runs.filter(r => r.epoch === flock.epoch || r.status === 'running')
  // A plan already finished when these agents started is not theirs: no title, no 100% from it.
  const plan = visible.length && given?.isFinished && donePlanOf(given) === flock.donePlan ? null : given
  if (!plan && !visible.length) return null
  const past = flock.past
  const doneCount = visible.filter(r => r.status === 'done').length + (past?.done ?? 0)
  const failedCount = visible.filter(r => r.status === 'failed').length + (past?.failed ?? 0)

  const running = visible.filter(r => r.status === 'running')
  const failed = visible.filter(r => r.status === 'failed')
  const done = visible.filter(r => r.status === 'done')

  // Planned: the plan's tasks from `done` on that no run took, less one for each running run that matches no task.
  const taken = new Set(visible.map(r => norm(r.description)))
  const titles = new Set((plan?.tasks ?? []).map(t => norm(t.title)))
  const unmatched = running.filter(r => !titles.has(norm(r.description))).length
  const open =
    plan && !plan.isFinished
      ? plan.tasks
          .map((t, n) => ({ t, n }))
          .slice(plan.done)
          .filter(({ t }) => !taken.has(norm(t.title)))
      : []
  const planned = open.slice(Math.min(open.length, unmatched))

  // Rows: running (oldest first), failed, done (latest first), planned. When cutting, the latest failed
  // ones stay first, up to half the rows, so neither the running agents nor the failed ones hide the others.
  const latest = (a: Run, b: Run) => (b.endedAt ?? 0) - (a.endedAt ?? 0)
  const runningRows = [...running].sort((a, b) => a.startedAt - b.startedAt).map(r => runRow(r, s, at))
  const failedRows = [...failed].sort(latest).map(r => runRow(r, s, at))
  const otherRows = [...[...done].sort(latest).map(r => runRow(r, s, at)), ...planned.map(({ t, n }) => plannedRow(t, n, s))]
  const allRows: RowView[] = [...runningRows, ...failedRows, ...otherRows]
  const half = MAX_ROWS / 2
  const keptRows = new Set([...failedRows.slice(0, half), ...runningRows, ...failedRows.slice(half), ...otherRows].slice(0, MAX_ROWS))
  const rows = allRows.filter(row => keptRows.has(row))

  // Birds and segments: visible runs in spawn order; when cutting, running ones stay first, then the latest.
  const keep = new Set<Run>()
  for (const r of running) if (keep.size < MAX_BIRDS) keep.add(r)
  for (const r of [...visible].reverse()) if (keep.size < MAX_BIRDS) keep.add(r)
  const shown = visible.filter(r => keep.has(r))
  const birds: BirdView[] = shown.map(r => ({ costume: r.costume, state: r.status, ...(r.endedAt !== undefined ? { endedAt: r.endedAt } : {}) }))
  const segments: SegmentView[] = shown.map(r => ({ costume: r.costume, state: r.status as RunStatus, pct: pctOf(r) }))

  const meanOfRuns = (): number =>
    visible.length ? (doneCount + running.reduce((sum, r) => sum + (pctOf(r) ?? 0), 0)) / (running.length + doneCount + failedCount) : 0
  const raw =
    plan && plan.isFinished
      ? 1
      : plan && plan.total > 0
        ? (plan.done + running.reduce((sum, r) => sum + (pctOf(r) ?? 0), 0)) / plan.total
        : meanOfRuns()
  const isFinished = plan ? plan.isFinished : visible.length > 0 && !running.length
  const whole = Math.max(0, Math.min(100, Math.round(raw * 100)))
  const percent = isFinished ? (plan ? 100 : whole) : Math.min(99, whole)

  const cost = visible.reduce((sum, r) => sum + r.costUsd, past?.costUsd ?? 0)
  const tokens = visible.reduce((sum, r) => sum + r.tokens, past?.tokens ?? 0)
  const time = busyTime([...(past ? [{ from: past.from, to: past.to }] : []), ...visible.flatMap(r => roundsOf(r, at))])

  return {
    sig: `${flock.epoch}|${planSigOf(plan)}|${visible.length}`,
    line: {
      birds,
      hiddenBirds: visible.length + pastCount(flock) - shown.length,
      planned: planned.length,
      segments,
      percent,
      isRunning: running.length > 0,
      isFinished,
      isOpen: ui.isOpen === true,
      summary: s.summary({ running: running.length, done: doneCount, failed: failedCount, planned: planned.length, percent }),
    },
    header: {
      title: plan?.title || s.title,
      cost: '≈' + fmtCost(cost),
      tokens: `${fmtTokens(tokens)} ${s.tokensWord}`,
      time: fmtTime(time),
      hiddenRows: allRows.length + pastCount(flock) - rows.length,
    },
    rows,
    timeline: timelineOf(flock, visible, new Set(rows.map(row => row.key)), s, at),
    finished: doneCount + failedCount,
    ctxPct: visible.length ? Math.max(...(running.length ? running : visible).map(ctxPctOf)) : null,
  }
}

// ---- terminal and briefs

/** A terminal bar: `pct` 0..1 (null = nothing known) over `width` cells, '███░░'. */
export const barText = (pct: number | null, width: number): string => {
  const w = Math.max(1, Math.min(200, Math.round(num(width))))
  const filled = pct === null || !isNum(pct) ? 0 : Math.round(Math.max(0, Math.min(1, pct)) * w)
  return '█'.repeat(filled) + '░'.repeat(w - filled)
}

/** A terminal timeline bar of `width` cells: '█' at work ('▒' when it failed), '·' a break, blank before and after. */
export const spanText = (bar: TimeBar, span: number, width: number): string => {
  const w = Math.max(1, Math.min(200, Math.round(num(width))))
  const cells = Array.from({ length: w }, () => ' ')
  const cellOf = (ms: number) => Math.max(0, Math.min(w, Math.round((ms / Math.max(1, span)) * w)))
  const first = Math.min(w - 1, cellOf(bar.rounds[0]?.from ?? 0))
  cells.fill('·', first, cellOf(bar.rounds[bar.rounds.length - 1]?.to ?? 0))
  for (const { from, to } of bar.rounds) {
    const a = Math.min(w - 1, cellOf(from))
    cells.fill(bar.state === 'failed' ? '▒' : '█', a, Math.max(a + 1, cellOf(to)))
  }
  return cells.join('')
}

/** One paragraph for the end of a subagent's brief: how to report steps with `tool`. */
export const stepBrief = (tool: string): string =>
  `\n\nProgress reporting: call \`${tool}\` with \`total\` (your plan in 3-8 steps) and \`done: 0\` together with your first tool calls; ` +
  `then call it with \`done\` and a few-word \`note\` as each step ends. Always send it in the same message as other tool calls, ` +
  `never in a message of its own. It only draws a progress bar.`
