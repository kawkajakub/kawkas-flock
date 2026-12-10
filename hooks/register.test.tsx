import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import type { Flock } from '../types'

const PLUGIN = 'kawkas-flock'
const PROGRESS = 'mcp__kawkas-flock__progress'
const STEP = 'mcp__kawkas-flock__step'
const T0 = Date.parse('2026-12-10T10:00:00Z')
const SURFACES = ['terminal', 'desktop'] as const

const BAND = {
  hasSurvey: false,
  isCollapsed: false,
  isWorking: false,
  maxRows: 30,
  bodyColumns: 120,
  scroll: { offset: 0, bodyRows: 30 },
  view: {},
}

const USAGE = { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 5000, cache_creation_input_tokens: 0, model: 'claude-opus-5-5' }

type Setup = { tools?: string[]; spawn?: 'deny'; agents?: { id: string; taskStatus: string }[] }

// Module scope: each test starts it again in `start`.
let written = new Map<string, { value: unknown; lasts?: string }>()
// The prompts subagents were started with, as they reached the engine.
let prompts: string[] = []

/** A session started on a mocked clock; `registered` lists the tool names the plugin registered. */
async function start($: Engine, on: On, setup: Setup = {}) {
  written = new Map()
  prompts = []
  const clock = mock.clock(on, { now: T0 })
  const registered: string[] = []
  // The test's $ reads no state: what the plugin writes is recorded on the way down instead.
  on('state.set', (_$, e, next) => {
    const w = e as unknown as { plugin: string; key: string; value: unknown; lasts?: string }
    if (w.plugin === PLUGIN) written.set(w.key, { value: w.value, lasts: w.lasts })
    return next(e)
  })
  on('tool.list', () => ({ value: (setup.tools ?? []).map(name => ({ name, description: '', mcp: true })) }) as never)
  on('tool.register', (_$, e) => {
    registered.push(String((e as { name?: string }).name))
    return { value: { tool: `mcp__${PLUGIN}__${(e as { name?: string }).name}` } } as never
  })
  on('agent.list', () => ({ value: setup.agents ?? [] }) as never)
  on('agent.spawn', (_$, e) => (prompts.push(e.prompt), setup.spawn === 'deny' ? { deny: 'no' } : { model: 'claude-opus-5-5', agentId: `agent-${e.tool_use_id}` }))
  on('turn.step', async function* (_$, e) {
    return { turnId: e.turnId, index: 0, answer: '', toolUses: [], stopReason: 'tool_use', usage: USAGE } as never
  })
  on('turn.complete', () => ({ text: '' }))
  on('session.start', (_$, e) => ({ cwd: e.cwd }) as never)
  await $.session.start({ source: 'startup', cwd: '/', surface: 'desktop', isInteractive: true } as never)
  return { clock, registered }
}

const spawn = ($: Engine, id: string, description = `Task ${id}`, prompt = 'Do the thing.', subagentType = 'general-purpose') =>
  $.agent.spawn({
    tool_use_id: id,
    prompt,
    description,
    subagentType,
    provider: { kind: 'engine' },
    parentModel: 'claude-opus-5-5',
  } as never)

const complete = ($: Engine, id: string, reason: 'answer' | 'error') =>
  $.turn.complete({ answer: '', durationMs: 1, isAborted: false, turnId: `t-${id}`, agentId: `agent-${id}`, reason } as never)

async function step($: Engine, id: string) {
  const stream = $.turn.step({ turnId: `t-${id}`, index: 0, model: 'claude-opus-5-5', effort: 'medium', messageCount: 1, agentId: `agent-${id}` } as never)
  for await (const _ of stream as AsyncIterable<unknown>) {
    // drain
  }
}

const mountBand = ($: Engine, surface: (typeof SURFACES)[number], props: Partial<typeof BAND> = {}) =>
  $.ui.mount({ plugin: PLUGIN, surface, component: 'AbovePrompt', props: { ...BAND, ...props } as never })

const flockOf = (): Flock => (written.get('flock')?.value as Flock | undefined) ?? { runs: [], deck: [], epoch: 0, planSig: '' }

for (const surface of SURFACES) {
  test(`${surface}: a reported plan draws the band`, async ($, on) => {
    await start($, on)
    const reported = await $.tool.call({
      tool: PROGRESS,
      title: 'Nowy odcinek',
      tasks: [
        { title: 'Szukam źródeł', level: 'Z2' },
        { title: 'Piszę scenariusz', level: 'Z3' },
      ],
    } as never)
    expect(reported).toMatchObject({ result: 'ok: 0/2 · Z2' })

    const ui = await mountBand($, surface)
    const svgs = await ui.findAll({ type: 'Svg' })
    if (surface === 'desktop') {
      expect(svgs.length).toBe(1)
      expect(String(svgs[0]?.props.alt)).toContain('+2 w planie')
    } else {
      expect(svgs.length).toBe(0)
      expect(await ui.find({ type: 'Text', text: /\+2/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /0%/ })).toBeDefined()
    }
    expect(await ui.find({ key: 'flock-toggle' })).toBeDefined()
    expect(await ui.find({ key: 'flock-dismiss' })).toBeDefined()
    await ui.unmount()
  })

  test(`${surface}: a subagent cannot report the plan`, async ($, on) => {
    await start($, on)
    const got = await $.tool.call({ tool: PROGRESS, agentId: 'agent-x', title: 'Hijack', tasks: [{ title: 'x', level: 'Z1' }] } as never)
    expect(got).toMatchObject({ result: 'ignored: only the main session reports the plan' })
    const ui = await mountBand($, surface)
    // Nothing to draw: no plan and no run, so the engine's own answer stands.
    expect(await ui.find({ key: 'flock-toggle' })).toBeUndefined()
    await ui.unmount()
  })

  test(`${surface}: odd input still draws`, async ($, on) => {
    await start($, on)
    const tasks = [
      { title: '__proto__', level: '__proto__' },
      { title: 'constructor', level: 'constructor' },
      { title: '<b>&"x"</b>', level: 'Z9' },
      ...Array.from({ length: 500 }, (_, i) => ({ title: `Task ${i}`, level: 'Z1' })),
    ]
    const got = await $.tool.call({ tool: PROGRESS, title: 'T'.repeat(1000), tasks, done: 1e9 } as never)
    expect(String((got as { result?: unknown }).result)).toMatch(/^ok: /)
    await $.tool.call({ tool: PROGRESS, ...JSON.parse('{"__proto__": {"polluted": true}, "done": "x"}') } as never)
    const ui = await mountBand($, surface)
    await ui.press({ key: 'flock-toggle' })
    expect(await ui.find({ key: 'flock-toggle' })).toBeDefined()
    const drawn = (await ui.findAll({ type: 'Svg' })).map(el => String(el.props.source)).join('')
    expect(drawn).not.toContain('<b>')
    expect(drawn).not.toContain('[object')
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    await ui.unmount()
  })

  test(`${surface}: spawn, steps and completion show up`, async ($, on) => {
    await start($, on)
    await spawn($, '1', 'Szukam źródeł')
    await spawn($, '2', 'Piszę scenariusz')
    await step($, '1')
    await $.tool.call({ tool: STEP, agentId: 'agent-1', total: 4, done: 2, note: 'czytam' } as never)

    let flock = flockOf()
    expect(flock.runs.map(r => r.status)).toEqual(['running', 'running'])
    expect(flock.runs[0]?.tokens).toBe(6200)
    expect(flock.runs[0]?.effort).toBe('medium')
    expect(flock.runs[0]?.stepTotal).toBe(4)

    await complete($, '1', 'answer')
    await complete($, '2', 'error')
    flock = flockOf()
    expect(flock.runs.map(r => r.status)).toEqual(['done', 'failed'])
    // Runs come back after a reload, a resume or a fork.
    expect(written.get('flock')?.lasts).toBe('transcript')

    const ui = await mountBand($, surface)
    await ui.press({ key: 'flock-toggle' })
    if (surface === 'desktop') {
      const alts = (await ui.findAll({ type: 'Svg' })).map(el => String(el.props.alt))
      expect(alts.length).toBe(4)
      // header and rows first, the line last
      expect(alts.slice(0, -1).every(a => [...a].length <= 39)).toBe(true)
      expect(alts.some(a => a.includes('Szukam źródeł'))).toBe(true)
      expect(alts.some(a => a.includes('1 gotowe') && a.includes('1 nie wyszło'))).toBe(true)
      const sources = (await ui.findAll({ type: 'Svg' })).map(el => String(el.props.source)).join('')
      expect(sources).toContain('#D0453F')
    } else {
      expect(await ui.find({ type: 'Text', text: /Szukam źródeł/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /✗/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /nie wyszło|✗/ })).toBeDefined()
    }
    await ui.unmount()
  })

  test(`${surface}: the toggle opens and closes the list, dismiss hides until the next spawn`, async ($, on) => {
    await start($, on)
    await spawn($, '1')
    await spawn($, '2')
    const ui = await mountBand($, surface)
    const count = async () =>
      surface === 'desktop' ? (await ui.findAll({ type: 'Svg' })).length : (await ui.findAll({ type: 'Text', text: /Task [12]/ })).length
    const closed = await count()
    await ui.press({ key: 'flock-toggle' })
    const open = await count()
    expect(open).toBeGreaterThan(closed)
    await ui.press({ key: 'flock-toggle' })
    expect(await count()).toBe(closed)

    await ui.press({ key: 'flock-dismiss' })
    expect(await ui.find({ key: 'flock-toggle' })).toBeUndefined()
    await spawn($, '3')
    expect(await ui.find({ key: 'flock-toggle' })).toBeDefined()
    await ui.unmount()
  })
}

test('13 spawns: 12 different costumes, then a new cycle', async ($, on) => {
  await start($, on)
  for (let i = 1; i <= 13; i++) await spawn($, String(i))
  const flock = flockOf()
  expect(flock.runs.length).toBe(13)
  const first = flock.runs.slice(0, 12).map(r => r.costume)
  expect(new Set(first).size).toBe(12)
  expect(first).toContain(flock.runs[12]?.costume)
})

test('a denied spawn changes nothing', async ($, on) => {
  await start($, on, { spawn: 'deny' })
  await spawn($, '1')
  const flock = flockOf()
  expect(flock?.runs ?? []).toEqual([])
})

test('ownTools auto: no own progress beside kawkas-rules, no own step beside savvy-progress', async ($, on) => {
  const { registered } = await start($, on, { tools: ['mcp__kawkas-rules__progress'] })
  expect(registered).toEqual(['step'])
})

test('ownTools auto: both own tools when neither plugin is there', async ($, on) => {
  const { registered } = await start($, on, { tools: [] })
  expect(registered.sort()).toEqual(['progress', 'step'])
})

for (const surface of SURFACES) {
  test(`${surface}: a kawkas-rules plan shows in the band`, async ($, on) => {
    on('state.get', { plugin: 'kawkas-rules', key: 'plan' } as never, () =>
      ({
        value: {
          value: { title: 'Plan z reguł', tasks: [{ title: 'A', level: 'Z1' }, { title: 'B', level: 'Z2' }, { title: 'C', level: 'Z3' }], total: 3, done: 1, running: 0, isFinished: false },
          version: 1,
        },
      }) as never,
    )
    await start($, on)
    const ui = await mountBand($, surface)
    await ui.press({ key: 'flock-toggle' })
    if (surface === 'desktop') {
      const sources = (await ui.findAll({ type: 'Svg' })).map(el => String(el.props.source)).join('')
      expect(sources).toContain('Plan z reguł')
    } else {
      expect(await ui.find({ type: 'Text', text: /\+2/ })).toBeDefined()
    }
    await ui.unmount()
  })
}

const tree = (text: string) => ({ type: 'Text', props: {}, children: [text] })

test('AbovePromptList: the other bands go only while ours is there', async ($, on) => {
  const seen: string[][] = []
  on('ui.render', { component: 'AbovePromptList' } as never, (($: unknown, e: { props: { rows: { plugin: string }[] } }, next: (e: unknown) => unknown) => {
    seen.push(e.props.rows.map(r => r.plugin))
    return next(e)
  }) as never)
  await start($, on)
  await spawn($, '1')
  const props = (plugins: string[]) => ({ ...BAND, rows: plugins.map(plugin => ({ plugin, tree: tree(plugin) })) })

  const withOurs = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', component: 'AbovePromptList', props: props(['kawkas-rules', PLUGIN, 'savvy-progress', 'other']) as never })
  await withOurs.unmount()
  const without = await $.ui.mount({ plugin: PLUGIN, surface: 'desktop', component: 'AbovePromptList', props: props(['kawkas-rules', 'savvy-progress', 'other']) as never })
  await without.unmount()

  expect(seen.at(-2)).toEqual(['other', PLUGIN])
  expect(seen.at(-1)).toEqual(['kawkas-rules', 'savvy-progress', 'other'])
})

test('clock: now ticks only while the list is open and a bird runs', async ($, on) => {
  const { clock } = await start($, on)
  await spawn($, '1')
  const nowOf = async () => (written.get('now')?.value as number | undefined) ?? 0
  await clock.advance(3000)
  expect(await nowOf()).toBe(0)

  const ui = await mountBand($, 'desktop')
  await ui.press({ key: 'flock-toggle' })
  await clock.advance(3000)
  expect(await nowOf()).toBe(T0 + 6000)
  await ui.unmount()
})

test('a dismissed band stops hiding the other bands', async ($, on) => {
  const seen: string[][] = []
  on('ui.render', { component: 'AbovePromptList' } as never, (($: unknown, e: { props: { rows: { plugin: string }[] } }, next: (e: unknown) => unknown) => {
    seen.push(e.props.rows.map(r => r.plugin))
    return next(e)
  }) as never)
  await start($, on)
  await spawn($, '1')
  const rows = ['kawkas-rules', PLUGIN, 'savvy-progress'].map(plugin => ({ plugin, tree: tree(plugin) }))
  const list = () => $.ui.mount({ plugin: PLUGIN, surface: 'desktop', component: 'AbovePromptList', props: { ...BAND, rows } as never })

  await (await list()).unmount()
  expect(seen.at(-1)).toEqual([PLUGIN])
  const ui = await mountBand($, 'desktop')
  await ui.press({ key: 'flock-dismiss' })
  expect(await ui.find({ key: 'flock-toggle' })).toBeUndefined()
  await ui.unmount()
  await (await list()).unmount()
  expect(seen.at(-1)).toEqual(['kawkas-rules', PLUGIN, 'savvy-progress'])
})

test('a new session closes runs whose completion was missed, by the task status', async ($, on) => {
  const agents: { id: string; taskStatus: string }[] = []
  await start($, on, { agents })
  for (const id of ['1', '2', '3', '4']) await spawn($, id)
  agents.push({ id: 'agent-1', taskStatus: 'completed' }, { id: 'agent-2', taskStatus: 'running' }, { id: 'agent-3', taskStatus: 'killed' })
  await $.session.start({ source: 'resume', cwd: '/', surface: 'desktop', isInteractive: true } as never)
  expect(flockOf().runs.map(r => r.status)).toEqual(['done', 'running', 'failed', 'failed'])
})

test('stepReports off: briefs stay as written', async ($, on) => {
  await start($, on)
  await spawn($, '1')
  expect(prompts).toEqual(['Do the thing.'])
})

test('stepReports all: savvy-progress step tool when listed', { options: { stepReports: 'all' } }, async ($, on) => {
  await start($, on, { tools: ['mcp__savvy-progress__step'] })
  await spawn($, '1')
  expect(prompts[0]).toContain('`mcp__savvy-progress__step`')
})

test('stepReports all: own step tool otherwise; skipped for savvy workers and briefs that name a step tool', { options: { stepReports: 'all' } }, async ($, on) => {
  await start($, on)
  await spawn($, '1')
  await spawn($, '2', 'Task 2', 'Call mcp__savvy-progress__step as you go.')
  await spawn($, '3', 'Task 3', 'Call mcp__kawkas-flock__step as you go.')
  await spawn($, '4', 'Task 4', 'Do the thing.', 'savvy-flow:savvy-light')
  expect(prompts[0]).toContain('`mcp__kawkas-flock__step`')
  expect(prompts.slice(1)).toEqual(['Call mcp__savvy-progress__step as you go.', 'Call mcp__kawkas-flock__step as you go.', 'Do the thing.'])
})

test('clock: after a bird finishes, now ticks a moment so the cuckoo ends, then stops', async ($, on) => {
  const { clock } = await start($, on)
  await spawn($, '1')
  await complete($, '1', 'answer')
  const nowOf = () => (written.get('now')?.value as number | undefined) ?? 0
  await clock.advance(2000)
  expect(nowOf()).toBe(T0 + 2000)
  await clock.advance(10_000)
  const settled = nowOf()
  expect(settled).toBeGreaterThan(T0 + 2600)
  await clock.advance(10_000)
  expect(nowOf()).toBe(settled)
})
