import { expect, test } from 'claude-code/testing'

import type { CostumeKey, Flock, OwnPlan, PlanView, Run } from '../types'
import { COSTUME_KEYS } from './keys'
import {
  barText,
  completed,
  costOf,
  drawCostume,
  emptyFlock,
  fmtCost,
  fmtTime,
  fmtTokens,
  fromKawkasRules,
  fromSavvy,
  MAX_BIRDS,
  MAX_ROWS,
  MAX_RUNS,
  mergePlan,
  modelName,
  pickPlan,
  planLabel,
  planSigOf,
  reported,
  spanText,
  spawned,
  stepBrief,
  stepped,
  ticksOf,
  viewOf,
  windowOf,
  withForeignSteps,
} from './model'
import type { Usage } from './model'

const rand = (seed: number): number[] => Array.from({ length: 12 }, (_, i) => (seed * 0.618 + i * 0.381) % 1)
const near = (a: number, b: number) => expect(Math.abs(a - b) < 1e-9).toBe(true)
const closed = { isOpen: false, dismissed: '' }

const spawn = (f: Flock, id: string, description = id, planSig = '', at = 0, seed = 1): Flock =>
  spawned(f, { id, agentId: id, type: 'general-purpose', description, model: 'claude-opus-5-5', at }, planSig, rand(seed))

const runOf = (f: Flock, id: string): Run => {
  const r = f.runs.find(x => x.id === id)
  if (!r) throw new Error(`no run ${id}`)
  return r
}

// ---- the deck

test('deck: 12 draws from an empty deck are all different, the 13th starts a new cycle', () => {
  let deck: CostumeKey[] = []
  const seen: CostumeKey[] = []
  for (let i = 0; i < 12; i++) {
    const d = drawCostume(deck, [], rand(3))
    seen.push(d.costume)
    deck = d.deck
  }
  expect(new Set(seen).size).toBe(12)
  expect(deck).toHaveLength(0)
  const next = drawCostume(deck, [], rand(4))
  expect(next.deck).toHaveLength(11)
  expect(COSTUME_KEYS).toContain(next.costume)
})

test('deck: busy costumes come last in a new cycle, order kept', () => {
  const busy: CostumeKey[] = ['pirat', 'strazak', 'masz']
  const d = drawCostume([], busy, rand(7))
  expect(busy).not.toContain(d.costume)
  const order = [d.costume, ...d.deck]
  expect(order.slice(-3).sort()).toEqual([...busy].sort())
  // The order among the busy ones is the shuffle's, as without them.
  const free = drawCostume([], [], rand(7))
  const shuffled = [free.costume, ...free.deck]
  expect(order.slice(-3)).toEqual(shuffled.filter(k => busy.includes(k)))
})

test('deck: the same rand gives the same order; missing numbers count as 0', () => {
  const a = drawCostume([], [], rand(5))
  const b = drawCostume([], [], rand(5))
  expect([a.costume, ...a.deck]).toEqual([b.costume, ...b.deck])
  const zero = drawCostume([], [], [])
  const zeros = drawCostume([], [], Array(12).fill(0))
  expect([zero.costume, ...zero.deck]).toEqual([zeros.costume, ...zeros.deck])
  expect(new Set([zero.costume, ...zero.deck]).size).toBe(12)
  const odd = drawCostume([], [], [NaN, -1, 5, Infinity] as number[])
  expect(new Set([odd.costume, ...odd.deck]).size).toBe(12)
})

test('deck: a deck restored from state continues; bad keys are dropped', () => {
  const d = drawCostume(['czar', 'ogrod'], ['czar'], rand(1))
  expect(d).toEqual({ costume: 'czar', deck: ['ogrod'] })
  const bad = drawCostume(['nope', 'ogrod', 'ogrod'] as unknown as CostumeKey[], [], rand(1))
  expect(bad).toEqual({ costume: 'ogrod', deck: [] })
})

test('deck: spawns wear 12 different costumes, and a 13th avoids the ones still running', () => {
  let f = emptyFlock()
  for (let i = 0; i < 12; i++) f = spawn(f, `a${i}`, `t${i}`, 'own:P', i, i)
  expect(new Set(f.runs.map(r => r.costume)).size).toBe(12)
  // Finish all but a0 and a1; the next cycle must not start with their costumes.
  for (let i = 2; i < 12; i++) f = completed(f, `a${i}`, true, 100)
  f = spawn(f, 'a12', 't12', 'own:P', 200, 99)
  const busy = [runOf(f, 'a0').costume, runOf(f, 'a1').costume]
  expect(busy).not.toContain(runOf(f, 'a12').costume)
  expect(f.deck).toHaveLength(11)
})

// ---- epochs

test('epoch: a new plan starts a new batch; finished runs of the old one are kept but hidden', () => {
  let f = spawn(emptyFlock(), 'a', 'x', 'own:One')
  f = spawn(f, 'b', 'y', 'own:One')
  expect(f.epoch).toBe(1)
  f = completed(f, 'a', true, 10)
  f = spawn(f, 'c', 'z', 'own:Two')
  expect(f.epoch).toBe(2)
  expect(f.planSig).toBe('own:Two')
  expect(f.runs.map(r => r.id)).toEqual(['a', 'b', 'c'])
  expect(viewOf(f, null, closed, 20, 'pl')?.rows.map(r => r.key)).toEqual(['b', 'c'])
})

test('epoch: without a plan, a spawn after an idle moment restarts the batch; while busy it joins', () => {
  let f = spawn(emptyFlock(), 'a')
  f = spawn(f, 'b')
  expect(f.epoch).toBe(1)
  f = completed(completed(f, 'a', true, 5), 'b', false, 6)
  f = spawn(f, 'c')
  expect(f.epoch).toBe(2)
  expect(viewOf(f, null, closed, 10, 'pl')?.rows.map(r => r.key)).toEqual(['c'])
})

test('epoch: a resumed agent keeps its run and costume and runs again', () => {
  let f = spawn(emptyFlock(), 'a', 'x', 'own:P')
  f = stepped(f, 'a', { input_tokens: 100, output_tokens: 10, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }, 'claude-opus-5-5')
  const costume = runOf(f, 'a').costume
  f = completed(f, 'a', true, 50)
  f = spawn(f, 'a', 'x', 'own:P', 60, 42)
  expect(f.runs).toHaveLength(1)
  expect(runOf(f, 'a')).toMatchObject({ status: 'running', costume, tokens: 110 })
  expect(runOf(f, 'a').endedAt).toBeUndefined()
  // Even across an idle restart (no plan, nothing running).
  let g = spawn(emptyFlock(), 'r')
  const c2 = runOf(g, 'r').costume
  g = completed(g, 'r', true, 5)
  g = spawn(g, 'r', 'r', '', 9, 77)
  expect(runOf(g, 'r')).toMatchObject({ costume: c2, status: 'running', epoch: g.epoch })
})

test('runs: at most MAX_RUNS, the oldest finished go first', () => {
  let f = spawn(emptyFlock(), 'keep', 'k', 'own:P')
  for (let i = 0; i < MAX_RUNS + 5; i++) {
    f = spawn(f, `x${i}`, `d${i}`, 'own:P', i, i)
    f = completed(f, `x${i}`, true, i + 1)
  }
  expect(f.runs).toHaveLength(MAX_RUNS)
  expect(f.runs[0]?.id).toBe('keep')
  expect(f.runs.some(r => r.id === 'x0')).toBe(false)
})

test('spawn: untrusted strings are clipped', () => {
  const f = spawned(emptyFlock(), { id: 'a', agentId: 'a', type: 'x'.repeat(500), description: 'd'.repeat(500), model: 'm'.repeat(500), at: 0 }, '', [])
  const r = runOf(f, 'a')
  expect(r.description.length).toBe(120)
  expect(r.type.length).toBe(120)
  expect(r.model.length).toBe(120)
})

// ---- steps, completion, reports

const ONE: Usage = { input_tokens: 1000, output_tokens: 500, cache_read_input_tokens: 2000, cache_creation_input_tokens: 500 }

test('stepped: context is the request, tokens and cost add up, effort kept, a finished run runs again', () => {
  let f = spawn(emptyFlock(), 'a')
  f = stepped(f, 'a', ONE, 'claude-opus-5-5', 'high')
  f = stepped(f, 'a', ONE, 'claude-opus-5-5')
  const r = runOf(f, 'a')
  expect(r).toMatchObject({ contextTokens: 4000, tokens: 8000, requests: 2, effort: 'high', contextMax: 1_000_000 })
  near(r.costUsd, 2 * costOf('claude-opus-5-5', ONE, true))
  f = completed(f, 'a', true, 9)
  expect(runOf(f, 'a').status).toBe('done')
  f = stepped(f, 'a', ONE, 'claude-opus-5-5')
  expect(runOf(f, 'a').status).toBe('running')
  expect(stepped(f, 'nobody', ONE, 'x')).toBe(f)
})

test('completed: the turn usage counts only when no request was seen', () => {
  const turn = { ...ONE, model: 'claude-sonnet-5-5' }
  let f = completed(spawn(emptyFlock(), 'a'), 'a', false, 7, turn)
  expect(runOf(f, 'a')).toMatchObject({ status: 'failed', endedAt: 7, tokens: 4000, model: 'claude-sonnet-5-5' })
  near(runOf(f, 'a').costUsd, costOf('claude-sonnet-5-5', ONE, false))
  f = stepped(spawn(emptyFlock(), 'b'), 'b', ONE, 'claude-opus-5-5')
  f = completed(f, 'b', true, 8, { ...ONE, input_tokens: 999_999 })
  expect(runOf(f, 'b').tokens).toBe(4000)
})

test('reported: steps clamped, note clipped, unknown agent not matched', () => {
  let f = spawn(emptyFlock(), 'a')
  let r = reported(f, 'a', { total: 4, done: 9, note: '  ' + 'n'.repeat(300) })
  expect(r.isMatched).toBe(true)
  expect(runOf(r.flock, 'a')).toMatchObject({ stepTotal: 4, stepDone: 4 })
  expect(runOf(r.flock, 'a').stepNote?.length).toBe(120)
  r = reported(r.flock, 'a', { done: 2 })
  expect(runOf(r.flock, 'a')).toMatchObject({ stepTotal: 4, stepDone: 2 })
  expect(runOf(r.flock, 'a').stepNote).toBeUndefined()
  r = reported(r.flock, 'a', { total: 1e12, done: -5 })
  expect(runOf(r.flock, 'a')).toMatchObject({ stepTotal: 1000, stepDone: 0 })
  expect(reported(f, 'zz', { done: 1 }).isMatched).toBe(false)
  f = reported(f, 'a', 'junk').flock
  expect(runOf(f, 'a')).toMatchObject({ stepTotal: 0, stepDone: 0 })
})

// ---- cost: savvy-progress cost.test.ts as unit cases

const TURN: Usage = { input_tokens: 1e6, output_tokens: 1e6, cache_read_input_tokens: 2e6, cache_creation_input_tokens: 1e6 }
const PRICED: readonly (readonly [model: string, shown: string])[] = [
  ['claude-fable-5-2', '$64.4'], // 8 + 40 + 2 × 0.20 + 16
  ['claude-mythos-5-2', '$64.4'],
  ['claude-opus-4-1', '$123.0'], // 15 + 75 + 2 × 1.50 + 30
  ['claude-opus-4-1-20250805', '$123.0'],
  ['claude-opus-4', '$123.0'],
  ['claude-opus-4-20250514', '$123.0'],
  ['claude-opus-4-5', '$41.0'], // 5 + 25 + 2 × 0.50 + 10: Opus 4.5 is not Opus 4
  ['claude-opus-4-5-20251101', '$41.0'],
  ['claude-opus-4-6', '$41.0'],
  ['claude-fable-5-1', '$80.5'],
  ['claude-fable-5', '$82.0'],
  ['claude-opus-5-5', '$32.4'],
  ['claude-opus-5', '$41.0'],
  ['claude-opus-4-8', '$41.0'],
  ['claude-sonnet-5-5', '$16.2'],
  ['claude-sonnet-5', '$16.4'],
  ['claude-sonnet-4-6', '$24.6'],
  ['claude-haiku-5-5', '$0.82'],
  ['claude-haiku-4-5', '$8.20'],
]
for (const [model, shown] of PRICED) {
  test(`cost: a turn on ${model} is ≈${shown}`, () => {
    expect(fmtCost(costOf(model, TURN, false))).toBe(shown)
  })
}

const LONG: Usage = { input_tokens: 20_000, output_tokens: 10_000, cache_read_input_tokens: 50_000, cache_creation_input_tokens: 50_000 }

test('cost: a Haiku 5.5 request over 100K prompt tokens pays the long-prompt prices', () => {
  near(costOf('claude-haiku-5-5', LONG, true), 0.0875)
  near(costOf('claude-haiku-5-5', LONG, false), 0.0175)
  expect(fmtCost(costOf('claude-haiku-5-5', LONG, true))).toBe('$0.09')
})

test('cost: Haiku 4.5 has one price whatever the prompt length', () => {
  near(costOf('claude-haiku-4-5', LONG, true), 0.175)
})

test('window, names and formats', () => {
  expect(windowOf('claude-haiku-5-5')).toBe(1_000_000)
  expect(windowOf('claude-haiku-4-5')).toBe(200_000)
  expect(modelName('claude-opus-5-5')).toBe('Opus 5.5')
  expect(modelName('claude-sonnet-4-6[1m]')).toBe('Sonnet 4.6')
  expect(modelName('')).toBe('—')
  expect(fmtTokens(412_300)).toBe('412k')
  expect(fmtTokens(1_250_000)).toBe('1.3M')
  expect(fmtTime(135_000)).toBe('2:15')
  expect(fmtTime(3_725_000)).toBe('1:02:05')
  expect(barText(0.6, 5)).toBe('███░░')
  expect(barText(null, 3)).toBe('░░░')
  expect(barText(7, 2)).toBe('██')
})

// ---- plans

test('mergePlan: 500 tasks become 50, odd levels dropped, a 500-char title stays the same plan', () => {
  const long = 'T'.repeat(500)
  const tasks = Array.from({ length: 500 }, (_, i) => ({ title: `task ${i}`, level: i === 0 ? 'z3' : i === 1 ? 'Z9' : 42 }))
  let p = mergePlan(null, { title: long, tasks })
  expect(p.tasks).toHaveLength(50)
  expect(p.total).toBe(50)
  expect(p.title.length).toBe(120)
  expect(p.tasks[0]?.hint).toBe('Z3')
  expect(p.tasks[1]?.hint).toBe('')
  expect(p.tasks[2]?.hint).toBe('')
  p = mergePlan(p, { title: long, done: 2 })
  expect(p).toMatchObject({ total: 50, done: 2 })
  expect(planLabel(p)).toBe('2/50')
  p = mergePlan(p, { title: 'Other' })
  expect(p).toMatchObject({ title: 'Other', total: 0, done: 0, tasks: [] })
})

test('mergePlan: done clamped, finished, labels, junk input', () => {
  let p = mergePlan(null, { title: 'Plan', tasks: [{ title: 'a', level: 'Z1' }, { title: ' ' }, { title: 'b', level: 'Z3' }, 7, null], done: 1 })
  expect(p.total).toBe(2)
  expect(planLabel(p)).toBe('1/2 · Z3')
  p = mergePlan(p, { done: 99 })
  expect(p.done).toBe(2)
  p = mergePlan(p, { finished: true })
  expect(p).toMatchObject({ isFinished: true, done: 2 })
  expect(planLabel(p)).toBe('✓')
  // A finished plan is replaced by the next report.
  expect(mergePlan(p, { done: 1 }).isFinished).toBe(false)
  expect(mergePlan(null, 'junk')).toEqual({ title: '', tasks: [], total: 0, done: 0, isFinished: false })
  expect(planLabel(mergePlan(null, null))).toBe('…')
  const evil = JSON.parse('{"__proto__": {"title": "pwn"}, "tasks": [{"__proto__": {"title": "x"}}]}')
  expect(mergePlan(null, evil)).toMatchObject({ title: '', tasks: [] })
  expect(({} as Record<string, unknown>).title).toBeUndefined()
})

const krPlan = { title: 'Kawka plan', tasks: [{ title: 'one', level: 'Z2' }, { title: 'two', level: 'Q' }], total: 2, done: 1, running: 1, isFinished: false }
const savvyFlow = { title: 'Savvy flow', total: 3, done: 0, running: 0, phase: 'delegate', isFinished: false, tasks: [{ title: 'Parse', tier: 'careful', after: [] }] }

test('fromKawkasRules / fromSavvy: real shapes', () => {
  expect(fromKawkasRules(krPlan)).toEqual({
    source: 'kawkas-rules',
    title: 'Kawka plan',
    tasks: [{ title: 'one', hint: 'Z2' }, { title: 'two', hint: '' }],
    total: 2,
    done: 1,
    isFinished: false,
  })
  expect(fromSavvy(savvyFlow)).toEqual({ source: 'savvy-progress', title: 'Savvy flow', tasks: [{ title: 'Parse', hint: 'careful' }], total: 3, done: 0, isFinished: false })
})

test('fromKawkasRules / fromSavvy: null, numbers, arrays, __proto__ keys', () => {
  for (const bad of [null, undefined, 0, 42, 'plan', [], [krPlan], { title: 5, total: 1, done: 0 }, { title: 'x' }, { title: 'x', total: NaN, done: 0 }]) {
    expect(fromKawkasRules(bad)).toBeNull()
    expect(fromSavvy(bad)).toBeNull()
  }
  const evil = JSON.parse('{"__proto__": {"title": "x", "total": 1, "done": 0}}')
  expect(fromKawkasRules(evil)).toBeNull()
  const inherited = Object.create({ title: 'x', total: 1, done: 0 })
  expect(fromSavvy(inherited)).toBeNull()
  const mixed = JSON.parse('{"title": "ok", "total": 2, "done": 5, "tasks": [{"__proto__": {"title": "x"}}, {"title": "real", "tier": 7}], "isFinished": "yes"}')
  expect(fromSavvy(mixed)).toEqual({ source: 'savvy-progress', title: 'ok', tasks: [{ title: 'real', hint: '' }], total: 2, done: 2, isFinished: false })
  const huge = fromKawkasRules({ ...krPlan, title: 'x'.repeat(999), tasks: Array.from({ length: 999 }, () => ({ title: 'y' })) })
  expect(huge?.title.length).toBe(120)
  expect(huge?.tasks).toHaveLength(50)
})

test('pickPlan: first unfinished of own, savvy, kawkas-rules; else first finished; else null', () => {
  const own: OwnPlan = { title: 'Own', tasks: [], total: 1, done: 0, isFinished: false }
  const kr = fromKawkasRules(krPlan)
  const sv = fromSavvy(savvyFlow)
  const fin = <T extends OwnPlan>(p: T): T => ({ ...p, isFinished: true })
  expect(pickPlan(own, kr, sv)?.source).toBe('own')
  expect(pickPlan(fin(own), kr, sv)?.source).toBe('savvy-progress')
  expect(pickPlan(fin(own), kr, sv && fin(sv))?.source).toBe('kawkas-rules')
  expect(pickPlan(null, kr && fin(kr), sv && fin(sv))?.source).toBe('savvy-progress')
  expect(pickPlan(fin(own), kr && fin(kr), null)?.source).toBe('own')
  expect(pickPlan(null, null, null)).toBeNull()
  expect(planSigOf(pickPlan(own, null, null))).toBe('own:Own')
  expect(planSigOf(pickPlan(fin(own), null, null))).toBe('')
  expect(planSigOf(null)).toBe('')
})

test('withForeignSteps: fills runs that have no steps of their own', () => {
  let f = spawn(spawn(emptyFlock(), 'a'), 'b')
  f = reported(f, 'b', { total: 5, done: 1 }).flock
  const agents = [
    { agentId: 'a', stepTotal: 3, stepDone: 2, stepNote: 'writing' },
    { agentId: 'b', stepTotal: 9, stepDone: 9 },
    { agentId: 'ghost', stepTotal: 1, stepDone: 1 },
    null,
    JSON.parse('{"__proto__": {"agentId": "a"}}'),
  ]
  const g = withForeignSteps(f, agents)
  expect(runOf(g, 'a')).toMatchObject({ stepTotal: 3, stepDone: 2, stepNote: 'writing' })
  expect(runOf(g, 'b')).toMatchObject({ stepTotal: 5, stepDone: 1 })
  expect(withForeignSteps(f, 'junk')).toBe(f)
  expect(withForeignSteps(f, [])).toBe(f)
})

// ---- the view

const planView = (titles: string[], done = 0, isFinished = false): PlanView => ({
  source: 'own',
  title: 'Big plan',
  tasks: titles.map(t => ({ title: t, hint: 'Z3' })),
  total: titles.length,
  done,
  isFinished,
})

test('viewOf: null when there is no plan and no visible run', () => {
  expect(viewOf(emptyFlock(), null, closed, 0, 'pl')).toBeNull()
  expect(viewOf(emptyFlock(), planView(['a']), closed, 0, 'pl')).not.toBeNull()
})

test('viewOf: counts, order, planned matching and percent with a plan (Polish)', () => {
  const plan = planView(['Write parser', 'Wire CLI', 'Test it', 'Docs', 'Ship'])
  const sig = planSigOf(plan)
  let f = spawn(emptyFlock(), 'a', 'Write parser!', sig, 0, 1)
  f = spawn(f, 'b', 'wire cli', sig, 10_000, 2)
  f = spawn(f, 'c', 'Something else', sig, 20_000, 3)
  f = spawn(f, 'd', 'Test it', sig, 30_000, 4)
  f = spawn(f, 'e', 'Docs', sig, 40_000, 5)
  f = reported(f, 'a', { total: 4, done: 2, note: 'parsing' }).flock
  f = stepped(f, 'a', ONE, 'claude-opus-5-5', 'medium')
  f = completed(f, 'd', true, 50_000)
  f = completed(f, 'e', false, 60_000)
  const v = viewOf(f, plan, { isOpen: true, dismissed: '' }, 100_000, 'pl')
  if (!v) throw new Error('no view')
  // Planned: 'Ship' is the only task no run took; 'Something else' runs and matches no task, so it takes one.
  expect(v.line.planned).toBe(0)
  expect(v.rows.map(r => r.key)).toEqual(['a', 'b', 'c', 'e', 'd'])
  expect(v.rows.map(r => r.statusWord)).toEqual(['pracuje', 'pracuje', 'pracuje', 'nie wyszło', 'gotowe'])
  expect(v.rows[0]).toMatchObject({ steps: '2/4', note: 'parsing', pct: 0.5, meta: 'Opus 5.5 · średni', tokens: '4k', time: '1:40' })
  expect(v.rows[0]?.costumeName).toBe(
    { strazak: 'Strażak', kucharz: 'Kucharz', pirat: 'Pirat', astro: 'Astronauta', malarz: 'Malarz', detektyw: 'Detektyw', czar: 'Czarodziej', ogrod: 'Ogrodnik', gornik: 'Górnik', rycerz: 'Rycerz', pszcz: 'Pszczelarz', masz: 'Maszynista' }[runOf(f, 'a').costume],
  )
  expect(v.rows[3]?.pct).toBe(0.4)
  // Percent: (done 0 + a 0.5 + b null + c null) / 5 = 10%.
  expect(v.line.percent).toBe(10)
  expect(v.line.isRunning).toBe(true)
  expect(v.line.isOpen).toBe(true)
  expect(v.line.summary).toBe('Stadko kawek: 3 pracują, 1 gotowe, 1 nie wyszło, 10%')
  expect(v.header).toMatchObject({ title: 'Big plan', tokens: '4k tokenów', hiddenRows: 0, time: '1:40' })
  expect(v.sig).toBe(`${f.epoch}|own:Big plan|5`)
  expect(v.line.birds.map(b => b.state)).toEqual(['running', 'running', 'running', 'done', 'failed'])
})

test('viewOf: planned rows and "+N", and the plan percent stays below 100 until finished', () => {
  const plan = planView(['one', 'two', 'three', 'four'], 1)
  let f = spawn(emptyFlock(), 'a', 'two', planSigOf(plan))
  f = completed(f, 'a', true, 5)
  const v = viewOf(f, plan, closed, 10, 'pl')
  expect(v?.line.planned).toBe(2)
  expect(v?.rows.slice(1).map(r => [r.title, r.state, r.costumeName, r.meta, r.statusWord])).toEqual([
    ['three', 'planned', 'śpi', 'Z3', 'czeka'],
    ['four', 'planned', 'śpi', 'Z3', 'czeka'],
  ])
  expect(v?.line.summary).toBe('Stadko kawek: 1 gotowe, +2 w planie, 25%')
  const almost = viewOf(f, { ...plan, done: 4 }, closed, 10, 'pl')
  expect(almost?.line.percent).toBe(99)
  const finished = viewOf(f, { ...plan, done: 4, isFinished: true }, closed, 10, 'pl')
  expect(finished?.line).toMatchObject({ percent: 100, isFinished: true, planned: 0 })
})

test('viewOf: without a plan the percent is the mean over visible runs (English words)', () => {
  let f = spawn(emptyFlock(), 'a')
  f = spawn(f, 'b')
  f = spawn(f, 'c')
  f = completed(f, 'a', true, 1)
  f = completed(f, 'b', false, 2)
  f = reported(f, 'c', { total: 2, done: 1 }).flock
  const v = viewOf(f, null, closed, 3, 'en')
  // (1 + 0 + 0.5) / 3 = 50%
  expect(v?.line.percent).toBe(50)
  expect(v?.line.summary).toBe("Kawka's flock: 1 working, 1 done, 1 failed, 50%")
  expect(v?.header.title).toBe("Kawka's flock")
  expect(v?.header.tokens).toBe('0 tokens')
  expect(v?.rows.map(r => r.statusWord)).toEqual(['working', 'failed', 'done'])
  expect(v?.rows[0]?.costumeName).toBe(
    { strazak: 'Firefighter', kucharz: 'Cook', pirat: 'Pirate', astro: 'Astronaut', malarz: 'Painter', detektyw: 'Detective', czar: 'Wizard', ogrod: 'Gardener', gornik: 'Miner', rycerz: 'Knight', pszcz: 'Beekeeper', masz: 'Train driver' }[runOf(f, 'c').costume],
  )
  const all = viewOf(completed(f, 'c', true, 4), null, closed, 5, 'en')
  expect(all?.line).toMatchObject({ percent: 67, isFinished: true, isRunning: false })
})

test('viewOf: many running agents never push the failed ones out; counts and context cover every agent', () => {
  let f = emptyFlock()
  for (let i = 0; i < 12; i++) f = spawn(f, `r${i}`, `t${i}`, '', i, i)
  f = stepped(f, 'r9', { input_tokens: 500_000, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }, 'claude-opus-5-5')
  f = completed(f, 'r10', false, 100)
  f = completed(f, 'r11', false, 101)
  f = completed(f, 'r0', true, 102)
  const v = viewOf(f, null, closed, 200, 'pl')
  if (!v) throw new Error('no view')
  expect(v.rows.map(r => r.key)).toEqual(['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'r11', 'r10'])
  expect(v.header.hiddenRows).toBe(12 - MAX_ROWS)
  expect(v.finished).toBe(3)
  expect(v.ctxPct).toBe(50)
})

test('viewOf: many failed agents never push the running ones out', () => {
  let f = emptyFlock()
  for (let i = 0; i < 12; i++) f = spawn(f, `r${i}`, `t${i}`, '', i, i)
  for (let i = 0; i < 8; i++) f = completed(f, `r${i}`, false, 100 + i)
  expect(viewOf(f, null, closed, 200, 'pl')?.rows.map(r => r.key)).toEqual(['r8', 'r9', 'r10', 'r11', 'r7', 'r6', 'r5', 'r4'])
  // With room left, the other failed ones fill it.
  f = completed(f, 'r11', true, 110)
  f = completed(f, 'r10', true, 111)
  expect(viewOf(f, null, closed, 200, 'pl')?.rows.map(r => r.key)).toEqual(['r8', 'r9', 'r7', 'r6', 'r5', 'r4', 'r3', 'r2'])
})

test('viewOf: limits and hidden counts; running birds kept first', () => {
  const titles = Array.from({ length: 20 }, (_, i) => `t${i}`)
  const plan = planView(titles)
  const sig = planSigOf(plan)
  let f = emptyFlock()
  for (let i = 0; i < 12; i++) f = spawn(f, `r${i}`, `t${i}`, sig, i, i)
  for (let i = 2; i < 12; i++) f = completed(f, `r${i}`, true, 100 + i)
  const v = viewOf(f, plan, closed, 200, 'pl')
  if (!v) throw new Error('no view')
  expect(v.rows).toHaveLength(MAX_ROWS)
  // 2 running + 10 done + 8 planned = 20 rows.
  expect(v.header.hiddenRows).toBe(20 - MAX_ROWS)
  expect(v.rows.slice(0, 4).map(r => r.key)).toEqual(['r0', 'r1', 'r11', 'r10'])
  expect(v.line.birds).toHaveLength(MAX_BIRDS)
  expect(v.line.segments).toHaveLength(MAX_BIRDS)
  expect(v.line.hiddenBirds).toBe(12 - MAX_BIRDS)
  expect(v.line.birds.slice(0, 2).map(b => b.state)).toEqual(['running', 'running'])
  expect(v.line.birds[2]?.costume).toBe(runOf(f, 'r6').costume)
  expect(v.line.planned).toBe(8)
})

test('viewOf: an old batch is hidden except runs still running', () => {
  let f = spawn(emptyFlock(), 'a', 'x', 'own:One')
  f = spawn(f, 'b', 'y', 'own:One')
  f = completed(f, 'a', true, 1)
  f = spawn(f, 'c', 'z', 'own:Two')
  const v = viewOf(f, null, closed, 2, 'pl')
  expect(v?.rows.map(r => r.key)).toEqual(['b', 'c'])
  expect(v?.sig).toBe('2||2')
})

test('viewOf: an agent carried over from an older batch stays in view when it ends', () => {
  for (const isAnswer of [false, true]) {
    let f = spawn(emptyFlock(), 'a', 'x', 'own:One')
    f = spawn(f, 'b', 'y', 'own:Two', 10)
    f = completed(f, 'a', isAnswer, 20)
    const v = viewOf(f, null, closed, 30, 'pl')
    expect(v?.rows.map(r => [r.key, r.state])).toEqual([['b', 'running'], ['a', isAnswer ? 'done' : 'failed']])
    expect(v?.finished).toBe(1)
  }
})

const MILLION: Usage = { input_tokens: 1e6, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }

test('epoch: an agent of an older batch, resumed by a spawn or by a message, keeps its costume and totals', () => {
  let f = spawn(emptyFlock(), 'a', 'x', 'own:One')
  f = completed(stepped(f, 'a', MILLION, 'claude-opus-5-5'), 'a', true, 10)
  const { costume } = runOf(f, 'a')
  f = spawn(f, 'b', 'y', 'own:Two', 20)
  const bySpawn = stepped(spawn(f, 'a', 'x', 'own:Two', 30, 42), 'a', MILLION, 'claude-opus-5-5', undefined, 30)
  const byMessage = stepped(f, 'a', MILLION, 'claude-opus-5-5', undefined, 30)
  for (const g of [bySpawn, byMessage]) {
    expect(runOf(g, 'a')).toMatchObject({ status: 'running', costume, tokens: 2e6, requests: 2 })
    expect(viewOf(g, null, closed, 40, 'pl')?.rows.map(r => r.key)).toEqual(['a', 'b'])
    const v = viewOf(completed(g, 'a', true, 50), null, closed, 60, 'pl')
    expect(v?.rows.map(r => [r.key, r.state])).toEqual([['b', 'running'], ['a', 'done']])
  }
})

test('runs: the limit drops older batches first, and the current totals do not count them', () => {
  let f = emptyFlock()
  for (let i = 0; i < 3; i++) f = completed(stepped(spawn(f, `old${i}`, 'o', 'own:One', i), `old${i}`, MILLION, 'claude-opus-5-5'), `old${i}`, true, i)
  for (let i = 0; i < MAX_RUNS; i++) f = completed(spawn(f, `n${i}`, 'n', 'own:Two', 10 + i), `n${i}`, true, 10 + i)
  expect(f.runs).toHaveLength(MAX_RUNS)
  expect(f.runs.every(r => r.id.startsWith('n'))).toBe(true)
  expect(viewOf(f, null, closed, 100, 'en')).toMatchObject({ finished: MAX_RUNS, header: { tokens: '0 tokens' } })
})

test('viewOf: past MAX_RUNS agents the count, cost, tokens and time stay right', () => {
  let f = emptyFlock()
  for (let i = 0; i < 60; i++) {
    f = stepped(spawn(f, `r${i}`, `R${i}`, 'own:P', i * 1000), `r${i}`, MILLION, 'claude-opus-5-5', undefined, i * 1000)
    f = completed(f, `r${i}`, i % 10 !== 0, i * 1000 + 1000)
  }
  expect(f.runs).toHaveLength(MAX_RUNS)
  const v = viewOf(f, null, closed, 60_000, 'en')
  expect(v?.finished).toBe(60)
  expect(v?.header).toMatchObject({ cost: '≈$240.0', tokens: '60.0M tokens', time: '1:00', hiddenRows: 60 - MAX_ROWS })
  expect(v?.timeline?.hidden).toBe(60 - MAX_ROWS)
  expect(v?.line.summary).toBe("Kawka's flock: 54 done, 6 failed, 90%")
  // A new plan starts from zero.
  expect(viewOf(spawn(f, 'z', 'Z', 'own:Q', 70_000), null, closed, 71_000, 'en')).toMatchObject({ finished: 0, header: { tokens: '0 tokens', time: '0:01' } })
})

test('viewOf: the time is working time, the break of a resumed agent left out', () => {
  let f = completed(spawn(emptyFlock(), 'a', 'A', 'own:P', 0), 'a', true, 120_000)
  f = stepped(f, 'a', MILLION, '', undefined, 3_720_000)
  expect(viewOf(f, null, closed, 3_750_000, 'pl')?.rows[0]?.time).toBe('2:30')
  f = completed(f, 'a', true, 3_780_000)
  const v = viewOf(f, null, closed, 3_780_000, 'pl')
  expect(v?.rows[0]?.time).toBe('3:00')
  expect(v?.header.time).toBe('3:00')
  // Agents that work side by side count once in the header.
  f = completed(spawn(f, 'b', 'B', 'own:P', 60_000), 'b', true, 180_000)
  expect(viewOf(f, null, closed, 3_780_000, 'pl')?.header.time).toBe('4:00')
})

test('viewOf: a plan finished before these agents started is not shown as theirs; one finished after is', () => {
  const old: PlanView = { source: 'own', title: 'Old', tasks: [], total: 2, done: 2, isFinished: true }
  const info = { id: 'a', agentId: 'a', type: '', description: 'A', model: 'claude-opus-5-5', at: 0 }
  const after = spawned(emptyFlock(), { ...info, donePlan: 'own:Old' }, '', rand(1))
  expect(viewOf(after, old, closed, 10, 'en')).toMatchObject({ header: { title: "Kawka's flock" }, line: { percent: 0, isFinished: false } })
  const before = completed(spawned(emptyFlock(), info, '', rand(1)), 'a', true, 5)
  expect(viewOf(before, old, closed, 10, 'en')).toMatchObject({ header: { title: 'Old' }, line: { percent: 100, isFinished: true } })
})

test('stepBrief: names the tool and the rules', () => {
  const s = stepBrief('mcp__kawkas-flock__step')
  expect(s).toMatch(/mcp__kawkas-flock__step/)
  expect(s).toMatch(/done: 0/)
  expect(s).toMatch(/never in a message of its own/)
})

// ---- the timeline

const NO_USAGE: Usage = { input_tokens: 1, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
const timelineAt = (f: Flock, at: number) => viewOf(f, null, closed, at, 'pl')?.timeline ?? null

test('timeline: from two started agents on, bars in order of start, the working one up to now', () => {
  let f = spawn(emptyFlock(), 'a', 'A', 'own:P', 100_000)
  expect(timelineAt(f, 160_000)).toBeNull()
  f = spawn(f, 'b', 'B', 'own:P', 130_000)
  f = completed(f, 'a', false, 150_000)
  const t = timelineAt(f, 160_000)
  expect(t?.span).toBe(60_000)
  expect(t?.bars.map(b => [b.title, b.state, b.rounds])).toEqual([
    ['A', 'failed', [{ from: 0, to: 50_000 }]],
    ['B', 'running', [{ from: 30_000, to: 60_000 }]],
  ])
  // A moment after the start the axis is not yet full.
  expect(timelineAt(spawn(spawn(emptyFlock(), 'a', 'A', 'own:P', 5), 'b', 'B', 'own:P', 6), 10)?.span).toBe(15_000)
})

test('timeline: a resumed agent keeps its break, by a spawn and by a message', () => {
  let f = spawn(spawn(emptyFlock(), 'a', 'A', 'own:P', 0), 'b', 'B', 'own:P', 0)
  f = completed(completed(f, 'a', true, 20_000), 'b', true, 30_000)
  f = spawn(f, 'a', 'A', 'own:P', 50_000)
  f = stepped(f, 'b', NO_USAGE, '', undefined, 60_000)
  f = stepped(f, 'b', NO_USAGE, '', undefined, 70_000)
  expect(runOf(f, 'a').pauses).toEqual([{ from: 20_000, to: 50_000 }])
  expect(runOf(f, 'b').pauses).toEqual([{ from: 30_000, to: 60_000 }])
  expect(timelineAt(f, 90_000)?.bars.map(b => b.rounds)).toEqual([
    [{ from: 0, to: 20_000 }, { from: 50_000, to: 90_000 }],
    [{ from: 0, to: 30_000 }, { from: 60_000, to: 90_000 }],
  ])
  // A request already under way when the run was closed, or of unknown time, is no break.
  const g = completed(f, 'b', false, 95_000)
  expect(runOf(stepped(g, 'b', NO_USAGE, '', undefined, 94_000), 'b').pauses).toHaveLength(1)
  expect(runOf(stepped(g, 'b', NO_USAGE, ''), 'b').pauses).toHaveLength(1)
})

test('timeline: the breaks kept are bounded, the shortest goes', () => {
  let f = spawn(emptyFlock(), 'a', 'A', 'own:P', 0)
  for (let i = 1; i <= 30; i++) f = spawn(completed(f, 'a', true, i * 1000), 'a', 'A', 'own:P', i * 1000 + (i === 5 ? 1 : 500))
  expect(runOf(f, 'a').pauses).toHaveLength(20)
  expect(runOf(f, 'a').pauses?.some(p => p.from === 5000)).toBe(false)
})

test('timeline: it starts with the batch; what came before is cut, and said so', () => {
  let f = spawn(spawn(emptyFlock(), 'old', 'Old', 'own:P', 0), 'again', 'Again', 'own:P', 0)
  f = completed(f, 'again', true, 10_000)
  // A new plan's first agent is the old one resumed; another still works from before.
  f = spawn(f, 'again', 'Again', 'own:Q', 1_000_000)
  f = spawn(f, 'new', 'New', 'own:Q', 1_020_000)
  const t = timelineAt(f, 1_040_000)
  expect(t?.span).toBe(40_000)
  expect(t?.bars.map(b => [b.title, b.isCut, b.rounds])).toEqual([
    ['Old', true, [{ from: 0, to: 40_000 }]],
    ['Again', false, [{ from: 0, to: 40_000 }]],
    ['New', false, [{ from: 20_000, to: 40_000 }]],
  ])
})

test('timeline: state written before 0.5.0 (no breaks, no batch start) still draws', () => {
  const f = spawn(spawn(emptyFlock(), 'a', 'A', 'own:P', 1000), 'b', 'B', 'own:P', 3000)
  const { epochAt: _, ...old } = f
  expect(timelineAt(old, 61_000)).toMatchObject({ span: 60_000, bars: [{ rounds: [{ from: 0, to: 60_000 }] }, { rounds: [{ from: 2000, to: 60_000 }] }] })
})

test('timeline: the same agents as the rows, the rest counted', () => {
  let f = emptyFlock()
  for (let i = 0; i < 12; i++) f = spawn(f, `r${i}`, `R${i}`, 'own:P', i * 1000)
  for (const i of [9, 10, 11]) f = completed(f, `r${i}`, false, 20_000 + i)
  const v = viewOf(f, null, closed, 30_000, 'en')
  expect(v?.timeline?.bars).toHaveLength(MAX_ROWS)
  expect(v?.timeline?.hidden).toBe(4)
  expect(new Set(v?.timeline?.bars.map(b => b.key))).toEqual(new Set(v?.rows.map(r => r.key)))
})

test('ticks: round, few, from seconds to days', () => {
  const labels = (s: number, max = 4) => ticksOf(s * 1000, max).map(t => t.label)
  expect(labels(18)).toEqual(['0', '5', '10', '15 s'])
  expect(labels(300, 3)).toEqual(['0', '2', '4 min'])
  expect(labels(3 * 3600)).toEqual(['0', '1', '2', '3 h'])
  for (const s of [0, 1, 15, 61, 599, 4000, 50_000, 1e6, 1e10]) for (const max of [2, 4, 6]) {
    const t = ticksOf(s * 1000, max)
    expect(t.length).toBeLessThanOrEqual(max + 1)
    expect((t[t.length - 1]?.at ?? 0) <= Math.max(1, s) * 1000).toBe(true)
  }
})

test('spanText: work, breaks and failures in letters', () => {
  const bar = { key: 'a', costume: 'pirat' as const, state: 'running' as const, costumeName: '', title: '', isCut: false, rounds: [{ from: 20, to: 40 }, { from: 60, to: 100 }] }
  expect(spanText(bar, 100, 10)).toBe('  ██··████')
  expect(spanText({ ...bar, state: 'failed', rounds: [{ from: 100, to: 100 }] }, 100, 10)).toBe('         ▒')
})
