import { expect, test } from 'claude-code/testing'
import type { BirdState, BirdView, CostumeKey, HeaderView, LineView, RowView, RunStatus, SegmentView, TimeBar, TimelineView } from '../types'
import { COSTUME_KEYS } from './keys'
import { COSTUME_COLOR } from './costumes'
import { GRID_STEP, GRID_TILE, PANE_PLAN_H, PANE_ROW_H, gridSvg, gridTiles, headerSvg, lineSvg, paneHeaderSvg, paneRowSvg, paneStats, rowSvg, timelineHeight, timelineSvg } from './draw'

const AT = 1_000_000
const STATES: readonly BirdState[] = ['running', 'done', 'failed', 'planned']

const row = (costume: CostumeKey | null, state: BirdState, over: Partial<RowView> = {}): RowView => ({
  key: 'k', state, costume, endedAt: state === 'done' ? AT - 500 : undefined,
  title: 'Szukam źródeł do odcinka', costumeName: 'Detektyw', meta: 'Opus 5.5 · średni', pct: .4, steps: '3/5',
  note: '', ctxPct: 34, tokens: '120k', cost: '≈$0.42', time: '2:15', statusWord: 'pracuje', ...over,
})

const line = (birds: BirdView[], segments: SegmentView[], over: Partial<LineView> = {}): LineView => ({
  birds, hiddenBirds: 0, planned: 1, segments, percent: 61, isRunning: true, isFinished: false, isOpen: false,
  summary: '', ...over,
})

const segOf = (b: BirdView): SegmentView | null =>
  b.costume && b.state !== 'planned' ? { costume: b.costume, state: b.state as RunStatus, pct: .5 } : null

const clean = (s: string) => {
  expect(s).toStartWith('<svg')
  expect(s).toEndWith('</svg>')
  expect(s.includes('NaN')).toBe(false)
  expect(s.includes('undefined')).toBe(false)
  expect(s.includes('[object')).toBe(false)
  expect(s.includes('<script')).toBe(false)
}

/** The same drawing, with its phase delays blanked out. */
const shape = (s: string) => s.replace(/animation-delay:-\d+ms/g, 'D').replace(/--d:-\d+ms/g, 'D')

test('every costume in every state draws a clean row under budget', () => {
  for (const k of COSTUME_KEYS) for (const st of STATES) for (const pct of [.4, null, 1, 0]) for (const w of [360, 600, 900]) {
    const s = rowSvg(row(k, st, { pct }), w, AT)
    clean(s)
    expect(s.length).toBeLessThanOrEqual(14_000)
  }
})

test('a line of 8 birds stays under budget, open and closed', () => {
  const birds: BirdView[] = COSTUME_KEYS.slice(0, 8).map((costume, i) => ({ costume, state: (['running', 'done', 'failed'] as const)[i % 3] ?? 'running', endedAt: AT - 300 }))
  const segs = birds.map(segOf).filter((s): s is SegmentView => !!s)
  for (const isOpen of [false, true]) for (const w of [360, 600, 1200]) {
    const s = lineSvg(line(birds, segs, { isOpen }), w, AT, { chevron: true })
    clean(s)
    expect(s.length).toBeLessThanOrEqual(60_000)
  }
  // every costume walking at once, pattern unknown
  const all: BirdView[] = COSTUME_KEYS.slice(0, 8).map(costume => ({ costume, state: 'running' }))
  const s = lineSvg(line(all, all.map(b => ({ costume: b.costume as CostumeKey, state: 'running', pct: null }))), 1200, AT)
  clean(s)
  expect(s.length).toBeLessThanOrEqual(60_000)
})

test('each costume draws in the line in each state', () => {
  for (const k of COSTUME_KEYS) for (const st of STATES) {
    const b: BirdView = { costume: st === 'planned' ? null : k, state: st, endedAt: AT - 100 }
    const seg = segOf(b)
    clean(lineSvg(line([b], seg ? [seg] : []), 480, AT, { chevron: true }))
  }
})

test('the header stays under budget and puts +N first', () => {
  const h: HeaderView = { title: 'Odcinek 3 — montaż', cost: '≈$1.27', tokens: '412k tokenów', time: '6:40', hiddenRows: 2 }
  const s = headerSvg(h, 600)
  clean(s)
  expect(s.length).toBeLessThanOrEqual(3_000)
  expect(s).toContain('+2 · ≈$1.27 · 412k tokenów · 6:40')
  expect(headerSvg({ ...h, hiddenRows: 0 }, 600).includes('+0')).toBe(false)
})

test('text is escaped for XML', () => {
  const evil = '<script>&"x\''
  const r = rowSvg(row('pirat', 'running', { title: evil, meta: evil, costumeName: evil, steps: evil }), 900, AT)
  clean(r)
  expect(r).toContain('&lt;script&gt;&amp;&quot;')
  const h = headerSvg({ title: evil, cost: evil, tokens: '', time: '', hiddenRows: 0 }, 600)
  clean(h)
  expect(h).toContain('&lt;script&gt;&amp;&quot;')
})

test('a planned row draws no costume colour and a dashed bar', () => {
  const colors = Object.values(COSTUME_COLOR)
  for (const k of [...COSTUME_KEYS, null]) {
    const s = rowSvg(row(k, 'planned', { costumeName: 'śpi', meta: 'Z3', statusWord: 'czeka' }), 600, AT)
    for (const c of colors) expect(s.includes(c)).toBe(false)
    expect(s).toContain('stroke-dasharray="3 3"')
    expect(s).toContain('czeka')
  }
})

test('a failed row carries the grey filter', () => {
  for (const k of COSTUME_KEYS) {
    const s = rowSvg(row(k, 'failed', { statusWord: 'nie wyszło' }), 600, AT)
    expect(s).toContain('class="gray"')
    expect(s).toContain('.gray{filter:grayscale(1);opacity:.55}')
    expect(s).toContain('nie wyszło')
  }
})

test('the cuckoo plays once, only while fresh', () => {
  const fresh = rowSvg(row('czar', 'done', { endedAt: AT - 500 }), 600, AT)
  expect(fresh).toContain('kw end')
  expect(fresh).toContain('--d:-500ms')
  expect(fresh).toContain('@keyframes kw-pop')
  const old = rowSvg(row('czar', 'done', { endedAt: AT - 5000 }), 600, AT)
  expect(old.includes('kw end')).toBe(false)
  expect(old.includes('@keyframes')).toBe(false)
})

test('nothing animates when no bird runs and no done is fresh', () => {
  const birds: BirdView[] = [
    { costume: 'rycerz', state: 'done', endedAt: AT - 10_000 },
    { costume: 'pszcz', state: 'failed', endedAt: AT - 10_000 },
    { costume: null, state: 'planned' },
  ]
  const segs: SegmentView[] = [{ costume: 'rycerz', state: 'done', pct: 1 }, { costume: 'pszcz', state: 'failed', pct: .3 }]
  const strs = [
    lineSvg(line(birds, segs, { isRunning: false }), 600, AT, { chevron: true }),
    rowSvg(row('rycerz', 'done', { endedAt: AT - 10_000 }), 600, AT),
    rowSvg(row('pszcz', 'failed'), 600, AT),
    rowSvg(row(null, 'planned'), 600, AT),
  ]
  for (const s of strs) {
    expect(s.includes('@keyframes')).toBe(false)
    expect(s.includes('animation')).toBe(false)
  }
})

test('the same arguments give the same string; another time changes only delays', () => {
  const birds: BirdView[] = COSTUME_KEYS.map(costume => ({ costume, state: 'running' }))
  const segs: SegmentView[] = birds.map(b => ({ costume: b.costume as CostumeKey, state: 'running', pct: .3 }))
  const a = lineSvg(line(birds, segs), 900, AT, { chevron: true })
  expect(lineSvg(line(birds, segs), 900, AT, { chevron: true })).toBe(a)
  const b = lineSvg(line(birds, segs), 900, AT + 1234, { chevron: true })
  expect(b === a).toBe(false)
  expect(shape(b)).toBe(shape(a))
  for (const k of COSTUME_KEYS) {
    const r1 = rowSvg(row(k, 'running'), 600, AT), r2 = rowSvg(row(k, 'running'), 600, AT + 777)
    expect(shape(r2)).toBe(shape(r1))
    const d1 = rowSvg(row(k, 'done', { endedAt: AT - 200 }), 600, AT), d2 = rowSvg(row(k, 'done', { endedAt: AT - 200 }), 600, AT + 900)
    expect(shape(d2)).toBe(shape(d1))
  }
})

test('a narrow line moves the birds that do not fit into +N', () => {
  const birds: BirdView[] = COSTUME_KEYS.slice(0, 8).map(costume => ({ costume, state: 'running' }))
  const s = lineSvg(line(birds, [], { planned: 1, hiddenBirds: 2 }), 300, AT)
  // 0.45 x 300 = 135 px -> 4 birds; 4 more + 2 hidden + 1 planned
  expect(s).toContain('>+7<')
  expect(lineSvg(line(birds.slice(0, 1), [], { planned: 0 }), 600, AT).includes('>+')).toBe(false)
})

test('bad input still draws', () => {
  const junk = { birds: [{ costume: 'nope', state: 7 }, null, 'x'], segments: [{ costume: {}, pct: NaN }], percent: 'x' } as unknown as LineView
  clean(lineSvg(junk, NaN, NaN, { chevron: true }))
  clean(rowSvg({ title: { a: 1 }, costume: 'zzz', state: 'running', pct: Infinity } as unknown as RowView, -5, NaN))
  clean(rowSvg({} as RowView, 600, AT))
  clean(headerSvg({} as HeaderView, 0))
  const long = 'ą'.repeat(500)
  expect(rowSvg(row('masz', 'running', { title: long }), 900, AT).includes('ą'.repeat(121))).toBe(false)
})

test('sprite paths hold whole pixels only', () => {
  const birds: BirdView[] = COSTUME_KEYS.slice(0, 8).map(costume => ({ costume, state: 'running' }))
  for (const s of [lineSvg(line(birds, []), 777, AT), ...COSTUME_KEYS.map(k => rowSvg(row(k, 'running', { pct: .37 }), 613, AT))]) {
    for (const m of s.matchAll(/<path fill="[^"]+"(?: opacity="[^"]+")? d="([^"]+)"/g)) expect(m[1]).toMatch(/^(M-?\d+ -?\d+h-?\d+v-?\d+h-?\d+z)+$/)
  }
})

// ---- the side pane (layout A)

const WORDS = { cost: 'Koszt', tokens: 'Tokeny', time: 'Czas', ctx: 'kontekst' }

test('pane: every costume in every state draws a clean row of the right height', () => {
  for (const k of COSTUME_KEYS) for (const st of STATES) for (const w of [240, 440, 900]) {
    const s = paneRowSvg(row(k, st, { note: 'przeglądam klatki' }), w, AT, WORDS)
    clean(s)
    expect(s).toContain(`height="${st === 'planned' ? PANE_PLAN_H : PANE_ROW_H}"`)
    expect(s.length).toBeLessThanOrEqual(16_000)
  }
})

test('pane: a row shows steps with the note, context word and costume colour', () => {
  const s = paneRowSvg(row('astro', 'running', { note: 'przeglądam klatki' }), 440, AT, WORDS)
  expect(s).toContain('3/5 · przeglądam klatki')
  expect(s).toContain('kontekst 34%')
  expect(s).toContain(COSTUME_COLOR.astro)
  const failed = paneRowSvg(row('pirat', 'failed', { statusWord: 'nie wyszło' }), 440, AT, WORDS)
  expect(failed).toContain('nie wyszło')
  expect(failed).toContain('class="gray"')
})

test('pane: the header has the title and three tiles', () => {
  const s = paneHeaderSvg({ title: 'Odcinek 3 — montaż', cost: '≈$1.27', tokens: '412k tokenów', time: '6:40', hiddenRows: 2 }, 440, WORDS)
  clean(s)
  for (const t of ['Odcinek 3 — montaż', 'Koszt', '≈$1.27', 'Tokeny', '>412k<', 'Czas', '6:40', '+2']) expect(s).toContain(t)
  expect((s.match(/class="tile"/g) ?? []).length).toBe(3)
})

test('pane: the bars are thin (5 px, 1 px pattern cells), the tips whole pixels', () => {
  for (const k of COSTUME_KEYS) for (const st of ['running', 'done', 'failed'] as const) {
    const s = paneRowSvg(row(k, st, { pct: .37 }), 613, AT, WORDS)
    expect(s).toContain('<rect class="trk" width="569" height="5"/>')
    expect(s).toContain(`id="p1-${k}"`)
    expect(s.includes('height="10"')).toBe(false)
    for (const m of s.matchAll(/<path fill="[^"]+"(?: opacity="[^"]+")? d="([^"]+)"/g)) expect(m[1]).toMatch(/^(M-?\d+ -?\d+h-?\d+v-?\d+h-?\d+z)+$/)
  }
  // the band's bars keep their 10 px
  expect(rowSvg(row('pirat', 'running'), 600, AT)).toContain('height="10"')
})

test('pane: a flowing thin bar steps by its own 1 px cells', () => {
  const s = paneRowSvg(row('strazak', 'running'), 440, AT, WORDS)
  // strażak's pattern is 4 cells wide, flowing right
  expect(s).toContain('@keyframes f1-strazak{to{transform:translateX(4px)}}')
})

test('the collapsed pane line draws its total bar thin', () => {
  const birds: BirdView[] = COSTUME_KEYS.slice(0, 4).map(costume => ({ costume, state: 'running' }))
  const segs = birds.map(segOf).filter((s): s is SegmentView => !!s)
  const thin = lineSvg(line(birds, segs), 440, AT, { thin: true })
  clean(thin)
  expect(thin).toContain('height="5"')
  expect(thin.includes('class="trk" width="') && !/class="trk" width="\d+" height="10"/.test(thin)).toBe(true)
  expect(lineSvg(line(birds, segs), 440, AT)).toMatch(/class="trk" width="\d+" height="10"/)
})

test('the sleeping jackdaw is recoloured for each theme, no longer a half-transparent black bird', () => {
  for (const s of [paneRowSvg(row(null, 'planned'), 440, AT, WORDS), rowSvg(row(null, 'planned'), 600, AT)]) {
    clean(s)
    expect(s.includes('opacity=".5"')).toBe(false)
    expect(s).toContain('class="zbk"')
    expect(s).toContain('class="zbt"')
    // a light-theme and a dark-theme colour for the body
    expect(s).toMatch(/\.zbk\{fill:#[0-9A-F]{6}\}.*@media \(prefers-color-scheme: dark\)\{.*\.zbk\{fill:#[0-9A-F]{6}\}/)
  }
  // the classes are only there when a sleeper is
  expect(paneRowSvg(row('pirat', 'running'), 440, AT, WORDS).includes('.zbk')).toBe(false)
})

const WIDTHS = [160, 220, 280, 360, 500, 800, 1200]
const LONG = { ctxPct: 100, tokens: '1.25M', cost: '≈$123.45', time: '1:02:15', steps: '12/14', note: 'przeglądam bardzo długą listę klatek filmu' }

test('pane: context, tokens and time are whole in every row at every width', () => {
  for (const w of WIDTHS) for (const k of COSTUME_KEYS) for (const st of ['running', 'done', 'failed'] as const) {
    const s = paneRowSvg(row(k, st, LONG), w, AT, WORDS)
    clean(s)
    expect(s).toContain('100%')
    expect(s).toContain('1.25M')
    expect(s).toContain('1:02:15')
    // the stats are right-aligned at the edge, never cut with an ellipsis
    const stats = /<text class="s" x="(\d+)" y="50" font-size="([\d.]+)" text-anchor="end">([^<]*)<\/text>/.exec(s)
    expect(stats?.[1]).toBe(String(w))
    expect(Number(stats?.[2])).toBeGreaterThanOrEqual(9)
    expect(stats?.[3]?.includes('…')).toBe(false)
  }
})

test('pane: the stats give way in order — note, cost, word — and keep the step count', () => {
  const wide = paneStats(row('pirat', 'running', LONG), WORDS, 800, '12/14', 44)
  expect(wide.text).toContain('kontekst 100%')
  expect(wide.text).toContain('≈$123.45')
  const narrow = paneStats(row('pirat', 'running', LONG), WORDS, 220, '12/14', 44)
  expect(narrow.text.includes('≈$')).toBe(false)
  expect(narrow.text).toContain('1.25M')
  expect(narrow.text).toContain('1:02:15')
  for (const w of WIDTHS) {
    const st = paneStats(row('pirat', 'running', LONG), WORDS, w, '12/14', 44)
    expect(st.w).toBeLessThanOrEqual(w)
  }
})

test('pane: header tiles shrink their values instead of cutting them', () => {
  for (const w of WIDTHS) {
    const s = paneHeaderSvg({ title: 'Odcinek 3', cost: '≈$123.45', tokens: '1.25M tokenów', time: '1:02:15', hiddenRows: 0 }, w, WORDS)
    clean(s)
    for (const v of ['≈$123.45', '>1.25M<', '1:02:15']) expect(s).toContain(v)
  }
})

// Widths per font px of the semibold system font with tabular digits, as Chrome on macOS draws it at 9 px (its widest).
const REAL: Record<string, number> = { ':': 0.349, '.': 0.349, M: 0.914, k: 0.601 }
const realWidth = (s: string, size: number) => [...s].reduce((w, ch) => w + size * (REAL[ch] ?? 0.676), 0)

test('pane: no header value leaves its tile, hours included', () => {
  for (const w of [160, 176, 200, 232, 264, 320, 440, 900])
    for (const time of ['0:00', '2:15', '00:00:00', '1:11:11', '12:34:56', '111:11:11'])
      for (const [cost, tokens] of [['≈$0.42', '120k'], ['≈$123.45', '41.2M']] as const) {
        const s = paneHeaderSvg({ title: 'Odcinek 3', cost, tokens: `${tokens} tokenów`, time, hiddenRows: 0 }, w, WORDS)
        const tiles = [...s.matchAll(/<rect class="tile" x="(\d+)" y="26" width="(\d+)"/g)].map(m => [Number(m[1]), Number(m[2])] as const)
        const values = [...s.matchAll(/x="(\d+)" y="(?!15")[\d.]+" font-size="([\d.]+)" font-weight="600">([^<]*)</g)]
        expect(values.map(m => m[3])).toEqual([cost, tokens, time])
        expect(tiles.length).toBe(3)
        tiles.forEach(([x, tw], i) => {
          const m = values[i] as RegExpMatchArray
          expect(Number(m[1]) + realWidth(m[3] as string, Number(m[2])) <= x + tw - 3).toBe(true)
          expect(x + tw <= (tiles[i + 1]?.[0] ?? w + 1)).toBe(true)
        })
      }
})

test('pane: a narrow row keeps its step count while there is room, and never under the stats', () => {
  const at = (w: number, over: Partial<RowView>) => paneRowSvg(row('pirat', 'running', { steps: '3/5', note: '', ...over }), w, AT, WORDS)
  expect(at(200, { ctxPct: 34, tokens: '120k', time: '2:15' })).toContain('>3/5<')
  expect(at(236, { ctxPct: 100, tokens: '41.2M', time: '12:34:56' })).toContain('>3/5<')
  // No width in between loses it either.
  for (let w = 200; w <= 460; w++) expect(at(w, { ctxPct: 7, tokens: '412k', time: '0:48' })).toContain('>3/5')
  // The '1's are as wide as other digits: here the count used to run into the stats.
  expect(at(182, { ctxPct: 11, tokens: '111k', time: '11:11' }).includes('>3/5<')).toBe(false)
})

test('grid: tiles cover the height in pieces the engine accepts', () => {
  for (const h of [0, 1, 300, 4096, 4097, 10_000]) {
    const t = gridTiles(h)
    expect(t.reduce((a, b) => a + b, 0)).toBe(h)
    expect(t.every(x => x > 0 && x <= GRID_TILE && (x === h - (t.length - 1) * GRID_TILE || x % GRID_STEP === 0))).toBe(true)
  }
  expect(gridTiles(NaN)).toEqual([])
})

test('grid: a clean, transparent tile with a dark-theme dot colour', () => {
  const s = gridSvg(440, 300)
  clean(s)
  expect(s).toContain('height="300"')
  expect(s).toContain('@media (prefers-color-scheme: dark){.d{')
  expect(s).toContain('fill="url(#g)"')
  clean(gridSvg(NaN, NaN))
})

test('pane: bad input still draws, escaped', () => {
  const bad = { title: '<x>&', cost: 5, tokens: null, time: {}, hiddenRows: NaN } as unknown as HeaderView
  clean(paneHeaderSvg(bad, NaN, null as unknown as typeof WORDS))
  const r = paneRowSvg({ ...row('kucharz', 'running'), title: '<b>"x"</b>', costume: 'nope' } as unknown as RowView, -5, NaN, WORDS)
  clean(r)
  expect(r).not.toContain('<b>')
})

// ---- the timeline

const bar = (costume: CostumeKey, state: RunStatus, rounds: [number, number][], over: Partial<TimeBar> = {}): TimeBar => ({
  key: costume, costume, state, costumeName: 'Maszynista', title: 'Szukam źródeł do odcinka', isCut: false,
  rounds: rounds.map(([from, to]) => ({ from, to })), ...over,
})
const axis = (bars: TimeBar[], span = 100_000, hidden = 0): TimelineView => ({ bars, span, hidden })
/** The bars' rects: left and right edge (their rims, 1 px out on each side). */
const rims = (s: string) => [...s.matchAll(/class="rim" x="(\d+)" y="\d+" width="(\d+)"/g)].map(m => [Number(m[1]), Number(m[1]) + Number(m[2])] as const)

test('timeline: every costume in every state draws clean, of the told height, and nothing moves', () => {
  for (const w of [160, 320, 600, 900, 1200]) for (const st of ['running', 'done', 'failed'] as const) {
    const s = timelineSvg(axis(COSTUME_KEYS.slice(0, 8).map((k, i) => bar(k, st, [[i * 9000, 100_000]])), 100_000, 2), w)
    clean(s)
    expect(s).toContain(`height="${timelineHeight(8)}"`)
    expect(s).toContain('>+2<')
    expect(s.includes('animation')).toBe(false)
    expect(s.length).toBeLessThanOrEqual(40_000)
  }
})

test('timeline: bars stay inside, a very short one is still seen, a break is dashed', () => {
  for (const w of [160, 320, 900]) {
    const s = timelineSvg(axis([bar('pirat', 'done', [[0, 1]]), bar('masz', 'done', [[100_000, 100_000]]), bar('astro', 'running', [[0, 30_000], [70_000, 100_000]])]), w)
    const all = rims(s)
    expect(all).toHaveLength(4)
    for (const [a, b] of all) {
      expect(b - a).toBeGreaterThanOrEqual(6)
      expect(b).toBeLessThanOrEqual(w - 14)
    }
    expect((s.match(/stroke-dasharray="2 2"/g) ?? []).length).toBe(1)
  }
})

test('timeline: a failed bar is grey, cracked and crossed, an earlier start has its arrow', () => {
  const ok = timelineSvg(axis([bar('pirat', 'done', [[0, 100_000]])]), 320)
  const bad = timelineSvg(axis([bar('pirat', 'failed', [[0, 100_000]], { isCut: true })]), 320)
  expect(ok.includes('class="gray"') || ok.includes('class="cut"') || ok.includes('#D0453F')).toBe(false)
  for (const t of ['class="gray"', 'class="cut"', '#D0453F', 'v7l-4 -3.5z']) expect(bad).toContain(t)
})

test('timeline: the task is named only where there is room; odd input still draws, escaped', () => {
  const one = axis([bar('pirat', 'running', [[0, 50_000]], { title: '<b>&' })])
  expect(timelineSvg(one, 320)).not.toContain('&lt;b&gt;')
  const wide = timelineSvg(one, 900)
  clean(wide)
  expect(wide).toContain('&lt;b&gt;&amp;')
  for (const junk of [{}, null, { bars: [null, { rounds: [null, 'x'] }, { rounds: 5, costume: 'nope' }], span: NaN, hidden: 'x' }])
    for (const w of [NaN, 160, 900]) clean(timelineSvg(junk as unknown as TimelineView, w))
})
