import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import type { Flock } from '../types'
import { countStep } from './register'

const PLUGIN = 'kawkas-flock'
const PANE_ID = 'kawkas-flock'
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
const PANE = { title: 'Stadko kawek', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} }

const USAGE = { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 5000, cache_creation_input_tokens: 0, model: 'claude-opus-5-5' }

type Setup = { tools?: string[]; spawn?: 'deny'; agents?: { id: string; taskStatus: string }[] }

// Module scope: each test starts them again in `start`.
let written = new Map<string, { value: unknown; lasts?: string }>()
// The prompts subagents were started with, as they reached the engine.
let prompts: string[] = []
// The model requests of subagents that reached the engine.
let requests = 0
// Panes: every open asked for (in order), and the ones open now.
let opens: string[] = []
let panes = new Set<string>()

/** A session started on a mocked clock; `registered` lists the tool names the plugin registered. */
async function start($: Engine, on: On, setup: Setup = {}) {
  written = new Map()
  prompts = []
  requests = 0
  opens = []
  panes = new Set()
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
  on('command.register', () => ({ value: { command: 'kawki' } }) as never)
  on('ui.open', (_$, e) => {
    opens.push(e.id)
    panes.add(e.id)
    return { value: { isPlaced: true } }
  })
  on('ui.close', (_$, e) => {
    panes.delete((e as { id: string }).id)
    return { value: undefined } as never
  })
  on('ui.panes', () => ({ value: [...panes].map(id => ({ id, title: id })) }) as never)
  on('agent.list', () => ({ value: setup.agents ?? [] }) as never)
  on('agent.spawn', (_$, e) => (prompts.push(e.prompt), setup.spawn === 'deny' ? { deny: 'no' } : { model: 'claude-opus-5-5', agentId: `agent-${e.tool_use_id}` }))
  on('turn.step', async function* (_$, e) {
    requests++
    return { turnId: e.turnId, index: 0, answer: '', toolUses: [], stopReason: 'tool_use', usage: USAGE } as never
  })
  on('turn.complete', () => ({ text: '' }))
  on('session.start', (_$, e) => ({ cwd: e.cwd }) as never)
  await $.session.start({ source: 'startup', cwd: '/', surface: 'desktop', isInteractive: true } as never)
  // The own tools are decided half a second after the start, once the other plugins registered theirs.
  await clock.advance(600)
  return { clock, registered }
}

const spawn = ($: Engine, id: string, description = `Task ${id}`, prompt = 'Do the thing.', subagentType = 'general-purpose', workflow?: { runId: string; index: number }) =>
  $.agent.spawn({
    ...(workflow ? { workflow } : {}),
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
  const chunks = (stream as AsyncIterable<unknown>)[Symbol.asyncIterator]()
  // Drained by hand: the last value is what the turn step returned.
  for (;;) {
    const got = await chunks.next()
    if (got.done) return got.value as unknown
  }
}

const mountPane = ($: Engine, surface: (typeof SURFACES)[number]) =>
  $.ui.mount({ plugin: PLUGIN, surface, component: 'Pane', requestId: PANE_ID, props: PANE as never })

const kawki = ($: Engine, args = '') => $.command.run({ command: 'kawki', args } as never) as Promise<{ text?: string }>

/** savvy-progress as far as its agents pane goes: it opens it by itself at a session's start, and from /agents-info. */
const SAVVY = {
  name: 'savvy-progress',
  register: (on: On) => {
    on('session.start', async ($, e, next) => {
      const started = await next(e)
      await $.ui.open({ id: 'savvy-agents', title: 'Agents' })
      return started
    })
    on('command.run', { command: 'agents-info' }, async $ => {
      await $.ui.open({ id: 'savvy-agents', title: 'Agents' })
      return { text: 'opened' }
    })
  },
} as const

const flockOf = (): Flock => (written.get('flock')?.value as Flock | undefined) ?? { runs: [], deck: [], epoch: 0, planSig: '' }
const nowOf = () => (written.get('now')?.value as number | undefined) ?? 0

/** The label of the Button with this key, or undefined when there is none. */
const labelOf = async (ui: Awaited<ReturnType<typeof mountPane>>, key: string) => {
  const el = await ui.find({ type: 'Button', key })
  return el ? String(el.props.label) : undefined
}

const svgText = async (ui: Awaited<ReturnType<typeof mountPane>>) =>
  (await ui.findAll({ type: 'Svg' })).map(el => `${String(el.props.alt)}\n${String(el.props.source)}`).join('\n')

for (const surface of SURFACES) {
  test(`${surface}: the pane shows the header, each agent and the planned tasks`, async ($, on) => {
    await start($, on)
    await $.tool.call({
      tool: PROGRESS,
      title: 'Nowy odcinek',
      tasks: [
        { title: 'Szukam źródeł', level: 'Z2' },
        { title: 'Piszę scenariusz', level: 'Z3' },
      ],
    } as never)
    await spawn($, '1', 'Szukam źródeł')
    await step($, '1')
    await $.tool.call({ tool: STEP, agentId: 'agent-1', total: 4, done: 2, note: 'czytam' } as never)

    const ui = await mountPane($, surface)
    if (surface === 'desktop') {
      const every = await ui.findAll({ type: 'Svg' })
      // the dotted grid behind, then header + one agent + one planned task over it
      expect(every.filter(el => el.props.alt === 'dotted grid').length).toBeGreaterThan(0)
      const svgs = every.filter(el => el.props.alt !== 'dotted grid')
      expect(svgs.length).toBe(3)
      const all = await svgText(ui)
      expect(all).toContain('Nowy odcinek')
      expect(all).toContain('Koszt')
      expect(all).toContain('Szukam źródeł')
      expect(all).toContain('2/4 · czytam')
      expect(all).toContain('2. Piszę scenariusz')
      expect(svgs.every(el => [...String(el.props.alt)].length <= 39)).toBe(true)
    } else {
      expect((await ui.findAll({ type: 'Svg' })).length).toBe(0)
      expect(await ui.find({ type: 'Text', text: /Nowy odcinek/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /Szukam źródeł/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /2\/4 · czytam/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /2\. Piszę scenariusz/ })).toBeDefined()
    }
    await ui.unmount()
  })

  test(`${surface}: an idle pane says so`, async ($, on) => {
    await start($, on)
    const ui = await mountPane($, surface)
    expect(await ui.find({ type: 'Text', text: /żadna kawka/ })).toBeDefined()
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
    const ui = await mountPane($, surface)
    const drawn = await svgText(ui)
    expect(drawn).not.toContain('<b>')
    expect(drawn).not.toContain('[object')
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    await ui.unmount()
  })

  test(`${surface}: spawn, steps and completion show up, the failed one marked`, async ($, on) => {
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

    const ui = await mountPane($, surface)
    if (surface === 'desktop') {
      const all = await svgText(ui)
      expect(all).toContain('nie wyszło')
      expect(all).toContain('#D0453F')
    } else {
      expect(await ui.find({ type: 'Text', text: /✗/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /✓/ })).toBeDefined()
    }
    await ui.unmount()
  })

  test(`${surface}: a kawkas-rules plan shows in the pane`, async ($, on) => {
    on('state.get', { plugin: 'kawkas-rules', key: 'plan' } as never, () =>
      ({
        value: {
          value: { title: 'Plan z reguł', tasks: [{ title: 'A', level: 'Z1' }, { title: 'B', level: 'Z2' }, { title: 'C', level: 'Z3' }], total: 3, done: 1, running: 0, isFinished: false },
          version: 1,
        },
      }) as never,
    )
    await start($, on)
    const ui = await mountPane($, surface)
    if (surface === 'desktop') expect(await svgText(ui)).toContain('Plan z reguł')
    else expect(await ui.find({ type: 'Text', text: /Plan z reguł/ })).toBeDefined()
    await ui.unmount()
  })

  test(`${surface}: Zwiń collapses the pane to one line, Rozwiń brings the rows back`, async ($, on) => {
    await start($, on)
    await spawn($, '1', 'Szukam źródeł')
    await spawn($, '2', 'Piszę scenariusz')
    const ui = await mountPane($, surface)
    const isDesktop = surface === 'desktop'
    const rowsShown = async () =>
      isDesktop
        ? (await ui.findAll({ type: 'Svg' })).filter(el => String(el.props.key ?? '').startsWith('flock-row-') || /Szukam|Piszę/.test(String(el.props.alt))).length
        : (await ui.findAll({ type: 'Text', text: /Szukam źródeł|Piszę scenariusz/ })).length
    expect(await rowsShown()).toBeGreaterThanOrEqual(2)
    expect(await labelOf(ui, 'flock-compact')).toBe('Zwiń')

    await ui.press({ key: 'flock-compact' })
    expect(written.get('panel')?.value).toMatchObject({ isCompact: true })
    expect(await labelOf(ui, 'flock-compact')).toBe('Rozwiń')
    expect(await rowsShown()).toBe(0)
    if (isDesktop) {
      const svgs = await ui.findAll({ type: 'Svg' })
      // one line of birds, no grid, no header tiles
      expect(svgs.length).toBe(1)
      expect(String(svgs[0]?.props.source)).not.toContain('class="tile"')
    } else {
      expect(await ui.find({ type: 'Text', text: /●/ })).toBeDefined()
    }

    await ui.press({ key: 'flock-compact' })
    expect(written.get('panel')?.value).toMatchObject({ isCompact: false })
    expect(await labelOf(ui, 'flock-compact')).toBe('Zwiń')
    expect(await rowsShown()).toBeGreaterThanOrEqual(2)
    await ui.unmount()
  })

  test(`${surface}: folded, the pane still shows context, tokens and time`, async ($, on) => {
    await start($, on)
    await spawn($, '1', 'Szukam źródeł')
    await step($, '1')
    const ui = await mountPane($, surface)
    await ui.press({ key: 'flock-compact' })
    const info = await ui.find({ type: 'Text', text: /kontekst \d+% · .*tokenów · \d+:\d\d · ≈\$/ })
    expect(info).toBeDefined()
    await ui.unmount()
  })

  test(`${surface}: the finished rows fold under their heading and unfold again`, async ($, on) => {
    await start($, on)
    await spawn($, '1', 'Szukam źródeł')
    await spawn($, '2', 'Piszę scenariusz')
    await spawn($, '3', 'Montuję film')
    await complete($, '1', 'answer')
    await complete($, '2', 'error')
    const ui = await mountPane($, surface)
    const isDesktop = surface === 'desktop'
    const has = async (re: RegExp) =>
      isDesktop
        ? (await ui.findAll({ type: 'Svg' })).some(el => re.test(String(el.props.alt)))
        : (await ui.find({ type: 'Text', text: re })) !== undefined

    expect(await labelOf(ui, 'flock-done')).toBe('▾ Zakończone · 2')
    expect(await has(/Szukam źródeł/)).toBe(true)
    expect(await has(/Piszę scenariusz/)).toBe(true)

    await ui.press({ key: 'flock-done' })
    expect(written.get('panel')?.value).toMatchObject({ isDoneCollapsed: true })
    expect(await labelOf(ui, 'flock-done')).toBe('▸ Zakończone · 2')
    expect(await has(/Szukam źródeł/)).toBe(false)
    expect(await has(/Piszę scenariusz/)).toBe(false)
    // the running one stays
    expect(await has(/Montuję film/)).toBe(true)

    await ui.press({ key: 'flock-done' })
    expect(await labelOf(ui, 'flock-done')).toBe('▾ Zakończone · 2')
    expect(await has(/Szukam źródeł/)).toBe(true)
    await ui.unmount()
  })

  test(`${surface}: no finished heading while nothing has finished`, async ($, on) => {
    await start($, on)
    await spawn($, '1')
    const ui = await mountPane($, surface)
    const labels = (await ui.findAll({ type: 'Button' })).map(el => String(el.props.label))
    expect(labels).toEqual(['Zwiń'])
    await ui.unmount()
  })

  test(`${surface}: nothing above the prompt any more`, async ($, on) => {
    await start($, on)
    await $.tool.call({ tool: PROGRESS, title: 'Plan', tasks: [{ title: 'A', level: 'Z1' }] } as never)
    await spawn($, '1')
    const ui = await $.ui.mount({ plugin: PLUGIN, surface, component: 'AbovePrompt', props: BAND as never })
    expect(await ui.findAll({ type: 'Svg' })).toEqual([])
    expect(await ui.findAll({ type: 'Button' })).toEqual([])
    expect(await ui.find({ type: 'Text', text: /Plan|Task 1|%/ })).toBeUndefined()
    await ui.unmount()
  })
}

test('terminal: in a narrow pane the stats move to their own line instead of being cut', async ($, on) => {
  await start($, on)
  await spawn($, '1', 'Szukam źródeł')
  await step($, '1')
  const ui = await $.ui.mount({ plugin: PLUGIN, surface: 'terminal', component: 'Pane', requestId: PANE_ID, props: { ...PANE, bodyColumns: 30 } as never })
  const stats = await ui.find({ type: 'Text', text: /^\s+kontekst \d+% · .* · \d+:\d\d$/ })
  expect(stats).toBeDefined()
  expect(String(stats?.props.wrap)).toBe('wrap')
  await ui.unmount()
})

test('desktop: the drawings carry no fixed size, so a narrower pane scales them instead of cutting them', async ($, on) => {
  await start($, on)
  await spawn($, '1')
  const ui = await mountPane($, 'desktop')
  for (const el of await ui.findAll({ type: 'Svg' })) {
    expect(el.props.width).toBeUndefined()
    expect(el.props.height).toBeUndefined()
  }
  await ui.unmount()
})

test('a subagent cannot report the plan', async ($, on) => {
  await start($, on)
  const got = await $.tool.call({ tool: PROGRESS, agentId: 'agent-x', title: 'Hijack', tasks: [{ title: 'x', level: 'Z1' }] } as never)
  expect(got).toMatchObject({ result: 'ignored: only the main session reports the plan' })
  expect(written.has('plan')).toBe(false)
})

test('closed by the person, the pane opens by itself again only for a new plan', { options: { openOnStart: 'no' } }, async ($, on) => {
  await start($, on)
  await spawn($, '1')
  await spawn($, '2')
  expect(opens).toEqual([PANE_ID])
  panes.delete(PANE_ID)
  await spawn($, '3')
  expect(opens).toEqual([PANE_ID])
  // A new batch without a plan leaves it shut.
  for (const id of ['1', '2', '3']) await complete($, id, 'answer')
  await spawn($, '4')
  expect(opens).toEqual([PANE_ID])
  // The first agent of a plan opens it, the plan's later ones do not.
  await $.tool.call({ tool: PROGRESS, title: 'Plan', tasks: [{ title: 'A', level: 'Z1' }] } as never)
  await spawn($, '5')
  expect(opens).toEqual([PANE_ID, PANE_ID])
  panes.delete(PANE_ID)
  for (const id of ['4', '5']) await complete($, id, 'answer')
  await spawn($, '6')
  expect(opens).toEqual([PANE_ID, PANE_ID])
  await $.tool.call({ tool: PROGRESS, title: 'Inny plan', tasks: [{ title: 'B', level: 'Z1' }] } as never)
  await spawn($, '7')
  expect(opens).toEqual([PANE_ID, PANE_ID, PANE_ID])
})

test('closed with /kawki, the pane stays shut when agents start', { options: { openOnStart: 'no' } }, async ($, on) => {
  await start($, on)
  await kawki($)
  await kawki($)
  await spawn($, '1')
  expect(panes.has(PANE_ID)).toBe(false)
})

test('openOnStart: the pane opens at the start of a session, on its empty state', async ($, on) => {
  await start($, on)
  expect(opens).toEqual([PANE_ID])
  for (const surface of SURFACES) {
    const ui = await mountPane($, surface)
    expect(await ui.find({ type: 'Text', text: /żadna kawka/ })).toBeDefined()
    await ui.unmount()
  }
})

test('openOnStart: closed by the person, a reload and agents leave it shut, a new plan opens it', async ($, on) => {
  await start($, on)
  panes.delete(PANE_ID)
  // A reload or re-enable of the plugin runs session.start again in the same process.
  await $.session.start({ source: 'startup', cwd: '/', surface: 'desktop', isInteractive: true } as never)
  expect(opens).toEqual([PANE_ID])
  await spawn($, '1')
  expect(opens).toEqual([PANE_ID])
  await $.tool.call({ tool: PROGRESS, title: 'Plan', tasks: [{ title: 'A', level: 'Z1' }] } as never)
  await spawn($, '2')
  expect(opens).toEqual([PANE_ID, PANE_ID])
})

test('openOnStart no: nothing opens at the start', { options: { openOnStart: 'no' } }, async ($, on) => {
  await start($, on)
  expect(opens).toEqual([])
})

test('the savvy-progress agents pane stays shut, also beside an idle flock, unless /agents-info asks for it', { plugins: [SAVVY] }, async ($, on) => {
  await start($, on)
  expect(opens).toEqual([PANE_ID])
  await $.command.run({ command: 'agents-info', args: '' } as never)
  expect(opens).toEqual([PANE_ID, 'savvy-agents'])
  // Only that once: by itself it stays shut again.
  await $.session.start({ source: 'startup', cwd: '/', surface: 'desktop', isInteractive: true } as never)
  expect(opens).toEqual([PANE_ID, 'savvy-agents'])
})

test('hideOthers no: the savvy-progress agents pane opens', { plugins: [SAVVY], options: { hideOthers: 'no' } }, async ($, on) => {
  await start($, on)
  expect(opens).toContain('savvy-agents')
})

test('/kawki toggles the pane, /kawki open brings it forward', { options: { openOnStart: 'no' } }, async ($, on) => {
  await start($, on)
  expect((await kawki($)).text).toBe('Stadko kawek otwarte.')
  expect(panes.has(PANE_ID)).toBe(true)
  expect((await kawki($)).text).toBe('Stadko kawek zamknięte.')
  expect(panes.has(PANE_ID)).toBe(false)
  expect((await kawki($, 'open')).text).toBe('Stadko kawek otwarte.')
  expect((await kawki($, 'open')).text).toBe('Stadko kawek otwarte.')
  expect(panes.has(PANE_ID)).toBe(true)
})

test('13 spawns: 12 different costumes, then a new cycle', async ($, on) => {
  await start($, on)
  for (let i = 1; i <= 13; i++) await spawn($, String(i))
  const flock = flockOf()
  expect(flock.runs.length).toBe(13)
  const first = flock.runs.slice(0, 12).map(r => r.costume)
  expect(new Set(first).size).toBe(12)
  expect(first).toContain(flock.runs[12]?.costume)
})

test('a denied spawn changes nothing and opens nothing', { options: { openOnStart: 'no' } }, async ($, on) => {
  await start($, on, { spawn: 'deny' })
  await spawn($, '1')
  expect(flockOf().runs).toEqual([])
  expect(opens).toEqual([])
})

test('ownTools auto: no own progress beside kawkas-rules, no own step beside savvy-progress', async ($, on) => {
  const { registered } = await start($, on, { tools: ['mcp__kawkas-rules__progress'] })
  expect(registered).toEqual(['step'])
})

test('ownTools auto: nothing registered, so nothing to take away, when both plugins provide the tools', async ($, on) => {
  const { registered } = await start($, on, { tools: ['mcp__kawkas-rules__progress', 'mcp__savvy-progress__step'] })
  expect(registered).toEqual([])
})

test('ownTools auto: both own tools when neither plugin is there', async ($, on) => {
  const { registered } = await start($, on, { tools: [] })
  expect(registered.sort()).toEqual(['progress', 'step'])
})

test('a new session closes runs whose completion was missed, by the task status', async ($, on) => {
  const agents: { id: string; taskStatus: string }[] = []
  await start($, on, { agents })
  for (const id of ['1', '2', '3', '4']) await spawn($, id)
  await step($, '4')
  agents.push({ id: 'agent-1', taskStatus: 'completed' }, { id: 'agent-2', taskStatus: 'running' }, { id: 'agent-3', taskStatus: 'killed' })
  await $.session.start({ source: 'resume', cwd: '/', surface: 'desktop', isInteractive: true } as never)
  expect(flockOf().runs.map(r => r.status)).toEqual(['done', 'running', 'failed', 'failed'])
})

test('missed completions are closed during the session; a running workflow agent is never called failed', async ($, on) => {
  const agents: { id: string; taskStatus: string }[] = []
  const { clock } = await start($, on, { agents })
  for (const id of ['1', '2', '3', '4']) await spawn($, id)
  await step($, '4')
  await spawn($, 'wf', 'Workflow task', 'Do the thing.', 'general-purpose', { runId: 'wf_1', index: 1 })
  await step($, 'wf')
  // One in the cloud: not listed, and none of its requests is seen here.
  await spawn($, 'cloud')
  agents.push({ id: 'agent-1', taskStatus: 'completed' }, { id: 'agent-2', taskStatus: 'running' }, { id: 'agent-3', taskStatus: 'killed' })
  const statuses = () => flockOf().runs.map(r => r.status)
  await clock.advance(20_000)
  expect(statuses()).toEqual(['running', 'running', 'running', 'running', 'running', 'running'])
  // The engine's list names no workflow agent: agent-4, an ordinary one that worked here and is missing from it, is gone.
  await clock.advance(15_000)
  expect(statuses()).toEqual(['done', 'running', 'failed', 'failed', 'running', 'running'])
  // Nor does a reload of the plugin end it.
  await $.session.start({ source: 'startup', cwd: '/', surface: 'desktop', isInteractive: true } as never)
  expect(statuses()[4]).toBe('running')
  await complete($, 'wf', 'answer')
  expect(statuses()[4]).toBe('done')
})

test('a new process closes the workflow agents of the one before', async ($, on) => {
  const run = {
    id: 'w', agentId: 'w', type: '', description: 'Old', model: 'claude-opus-5-5', status: 'running', startedAt: 1, contextTokens: 0,
    contextMax: 1, tokens: 0, costUsd: 0, requests: 0, costume: 'pirat', epoch: 1, isWorkflow: true,
  }
  let isOld = true
  on('state.get', { plugin: PLUGIN, key: 'flock' } as never, (_$, e, next) =>
    isOld ? ({ value: { value: { runs: [run], deck: [], epoch: 1, planSig: '' }, version: 0 } } as never) : next(e),
  )
  on('state.set', { plugin: PLUGIN, key: 'flock' } as never, (_$, e, next) => {
    isOld = false
    return next(e)
  })
  await start($, on)
  expect(flockOf().runs.map(r => r.status)).toEqual(['failed'])
})

test('an agent carried into a new plan, its end missed, stays in view as failed', async ($, on) => {
  const { clock } = await start($, on)
  await $.tool.call({ tool: PROGRESS, title: 'One', tasks: [{ title: 'a', level: 'Z1' }] } as never)
  await spawn($, '1')
  await step($, '1')
  await $.tool.call({ tool: PROGRESS, title: 'Two', tasks: [{ title: 'b', level: 'Z1' }] } as never)
  await spawn($, '2')
  await clock.advance(35_000)
  expect(flockOf().runs[0]).toMatchObject({ status: 'failed', epoch: flockOf().epoch })
})

test('an agent started after a plan was finished does not show under it', async ($, on) => {
  await start($, on)
  await $.tool.call({ tool: PROGRESS, title: 'Old plan', tasks: [{ title: 'a', level: 'Z1' }], finished: true } as never)
  await spawn($, '1')
  const ui = await mountPane($, 'desktop')
  const text = await svgText(ui)
  expect(text).toMatch(/Stadko kawek: /)
  expect(text).not.toMatch(/Old plan/)
  await ui.unmount()
})

test('a state error while an agent works leaves its request alone', async ($, on) => {
  let isBroken = false
  on('state.get', { plugin: PLUGIN, key: 'flock' } as never, (_$, e, next) => {
    if (isBroken) return { deny: 'broken' } as never
    return next(e)
  })
  await start($, on)
  await spawn($, '1')
  isBroken = true
  const result = await step($, '1')
  expect(result).toMatchObject({ stopReason: 'tool_use' })
  expect(requests).toBe(1)
  isBroken = false
  expect(flockOf().runs[0]?.requests).toBe(0)
})

// The engine keeps the result of a hook that threw after `next`, so the test above passes without the try/catch too:
// this one holds it.
test('counting a step never throws', async () => {
  let reads = 0
  const broken = { state: { get: () => (reads++, Promise.reject(new Error('broken'))) } }
  await expect(countStep(broken as never, 'agent-1', USAGE, USAGE.model)).resolves.toBe(undefined)
  expect(reads).toBe(1)
})

for (const surface of SURFACES) {
  test(`${surface}: the timeline shows from two agents on, folds and unfolds, and is not in the collapsed pane`, async ($, on) => {
    await start($, on)
    await spawn($, '1')
    let ui = await mountPane($, surface)
    expect(await labelOf(ui, 'flock-timeline-fold')).toBeUndefined()
    await ui.unmount()
    await spawn($, '2')
    ui = await mountPane($, surface)
    const isShown = async () =>
      surface === 'desktop'
        ? (await ui.findAll({ type: 'Svg' })).some(el => String(el.props.alt) === 'Oś czasu: 2, 0:15')
        : (await ui.find({ type: 'Text', text: /^● .*█/ })) !== undefined
    expect(await labelOf(ui, 'flock-timeline-fold')).toBe('▾ Oś czasu')
    expect(await isShown()).toBe(true)
    await ui.press({ key: 'flock-timeline-fold' })
    expect(written.get('panel')?.value).toEqual({ isCompact: false, isDoneCollapsed: false, isTimelineCollapsed: true })
    expect(await labelOf(ui, 'flock-timeline-fold')).toBe('▸ Oś czasu')
    expect(await isShown()).toBe(false)
    await ui.press({ key: 'flock-timeline-fold' })
    expect(await isShown()).toBe(true)
    await ui.press({ key: 'flock-compact' })
    expect(await labelOf(ui, 'flock-timeline-fold')).toBeUndefined()
    expect(await isShown()).toBe(false)
    await ui.unmount()
  })
}

test('language en: the timeline is called Timeline', { options: { language: 'en' } }, async ($, on) => {
  await start($, on)
  await spawn($, '1')
  await spawn($, '2')
  const ui = await mountPane($, 'desktop')
  expect(await labelOf(ui, 'flock-timeline-fold')).toBe('▾ Timeline')
  await ui.unmount()
})

test('an agent resumed by a message keeps the break between its rounds', async ($, on) => {
  const { clock } = await start($, on)
  await spawn($, '1')
  await clock.advance(5000)
  await complete($, '1', 'answer')
  const end = flockOf().runs[0]?.endedAt ?? 0
  await clock.advance(60_000)
  await step($, '1')
  expect(flockOf().runs[0]).toMatchObject({ status: 'running', pauses: [{ from: end, to: end + 60_000 }] })
})

test('a flock and folds saved by an older version, or damaged, still load', async ($, on) => {
  const run = (id: string, over: object) => ({
    id, agentId: id, type: '', description: id, model: 'claude-opus-5-5', status: 'done', startedAt: T0 - 60_000, endedAt: T0 - 30_000, contextTokens: 0,
    contextMax: 1, tokens: 0, costUsd: 0, requests: 1, costume: 'pirat', epoch: 1, ...over,
  })
  const runs = [run('a', {}), run('b', { pauses: [null, { from: 'x' }] }), run('c', { pauses: 7 })]
  on('state.get', { plugin: PLUGIN, key: 'flock' } as never, () => ({ value: { value: { runs, deck: [], epoch: 1, planSig: '' }, version: 1 } }) as never)
  on('state.get', { plugin: PLUGIN, key: 'panel' } as never, () => ({ value: { value: { isCompact: false, isDoneCollapsed: true }, version: 1 } }) as never)
  await start($, on)
  const ui = await mountPane($, 'desktop')
  expect(await labelOf(ui, 'flock-timeline-fold')).toBe('▾ Oś czasu')
  expect((await ui.findAll({ type: 'Svg' })).some(el => String(el.props.alt) === 'Oś czasu: 3, 0:30')).toBe(true)
  await ui.unmount()
})

for (const surface of SURFACES) {
  test(`${surface}: with 12 agents the finished heading counts them all and the failed ones are shown`, async ($, on) => {
    await start($, on)
    for (let i = 1; i <= 12; i++) await spawn($, String(i), `Zadanie ${i}`)
    for (const id of ['11', '12']) await complete($, id, 'error')
    await complete($, '10', 'answer')
    const ui = await mountPane($, surface)
    expect(await labelOf(ui, 'flock-done')).toBe('▾ Zakończone · 3')
    for (const name of [/Zadanie 11/, /Zadanie 12/]) {
      const isShown =
        surface === 'desktop'
          ? (await ui.findAll({ type: 'Svg' })).some(el => name.test(String(el.props.alt)))
          : (await ui.find({ type: 'Text', text: name })) !== undefined
      expect(isShown).toBe(true)
    }
    await ui.unmount()
  })
}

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

test('clock: now ticks only while the pane is open and a bird runs', async ($, on) => {
  const { clock } = await start($, on)
  await spawn($, '1')
  panes.delete(PANE_ID)
  const before = nowOf()
  await clock.advance(3000)
  expect(nowOf()).toBe(before)

  await kawki($, 'open')
  await clock.advance(3000)
  expect(nowOf()).toBe(T0 + 6000)
})

test('clock: after a bird finishes, now ticks a moment so the cuckoo ends, then stops', async ($, on) => {
  const { clock } = await start($, on)
  await spawn($, '1')
  panes.delete(PANE_ID)
  await complete($, '1', 'answer')
  await clock.advance(2000)
  expect(nowOf()).toBe(T0 + 2000)
  await clock.advance(10_000)
  const settled = nowOf()
  expect(settled).toBeGreaterThan(T0 + 600 + 2600)
  await clock.advance(10_000)
  expect(nowOf()).toBe(settled)
})
