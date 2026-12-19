// Visual check of hooks/draw.ts, by hand only (never imported by the plugin). Node 22.15+ with type stripping:
//   node scripts/preview.mjs   -> writes preview.html in the repo root; open it next to mockups.html.
// Each column forces its colours by turning the SVG's own `prefers-color-scheme: dark` block on or off.
import { registerHooks } from 'node:module'
import { writeFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'

// hooks/ uses extensionless relative imports, as the plugin loader allows: retry them with .ts.
registerHooks({
  resolve(spec, context, next) {
    try {
      return next(spec, context)
    } catch (e) {
      if (/^\.\.?\//.test(spec) && !/\.[cm]?[jt]sx?$/.test(spec)) return next(spec + '.ts', context)
      throw e
    }
  },
})

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const { lineSvg, rowSvg, headerSvg, paneHeaderSvg, paneRowSvg, timelineSvg } = await import(pathToFileURL(join(root, 'hooks', 'draw.ts')).href)
const { COSTUMES } = await import(pathToFileURL(join(root, 'hooks', 'costumes.ts')).href)

const { viewOf } = await import(pathToFileURL(join(root, 'hooks', 'model.ts')).href)

const KEYS = Object.keys(COSTUMES)
const AT = Date.now()
const WORD = { running: 'pracuje', done: 'gotowe', failed: 'nie wyszło', planned: 'czeka' }

const img = (svg, dark) => {
  const s = svg.replace('@media (prefers-color-scheme: dark){', dark ? '@media all{' : '@media not all{')
  return `<img alt="" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(s)}">`
}
// `svg`: one drawing or several stacked; `isBlack`: the dark column on pure black, as the OLED themes have it.
const both = (svg, isBlack = false) =>
  `<div class="pair"><div class="L">${[svg].flat().map(s => img(s, false)).join('')}</div><div class="D${isBlack ? ' K' : ''}">${[svg].flat().map(s => img(s, true)).join('')}</div></div>`

const row = (k, state, over = {}) => ({
  key: k, state, costume: state === 'planned' ? null : k, endedAt: state === 'done' ? AT : undefined,
  title: state === 'planned' ? '6. Sprawdzam fakty i źródła' : 'Szukam źródeł do odcinka 3',
  costumeName: state === 'planned' ? 'śpi' : COSTUMES[k].name, meta: state === 'planned' ? 'Z3' : 'Opus 5.5 · średni',
  pct: .6, steps: '3/5', note: '', ctxPct: 34, tokens: '120k', cost: '≈$0.42', time: '2:15', statusWord: WORD[state], ...over,
})

const STATES = ['running', 'done', 'failed', 'planned']
const mix = n => KEYS.slice(0, n).map((k, i) => ({ costume: k, state: ['running', 'running', 'done', 'failed'][i % 4], endedAt: AT, pct: [.6, .25, 1, .4][i % 4] }))
const lineOf = (birds, isOpen) => ({
  birds, hiddenBirds: 0, planned: 1, isOpen, isRunning: true, isFinished: false, summary: '',
  segments: birds.map(b => ({ costume: b.costume, state: b.state, pct: b.pct })), percent: 61,
})

// The timeline, from runs through the model: [minutes of the start, of the end (null = works), status, breaks].
const MIN = 60_000
const TASKS = ['Szukam źródeł do odcinka 3', 'Piszę scenariusz', 'Sprawdzam fakty i daty', 'Buduję wnętrze pałacu w 3D', 'Nagrywam lektora', 'Montuję scenę otwarcia', 'Maluję manekiny', 'Dobieram muzykę', 'Sprawdzam napisy', 'Przygotowuję miniaturę']
const viewAt = (nowMin, specs) => {
  const runs = specs.map(([from, to, status = to === null ? 'running' : 'done', pauses], i) => ({
    id: `r${i}`, type: '', description: TASKS[i], model: 'claude-opus-5-5', effort: 'medium', status, startedAt: AT + from * MIN,
    ...(to === null ? {} : { endedAt: AT + to * MIN }), ...(pauses ? { pauses: pauses.map(([a, b]) => ({ from: AT + a * MIN, to: AT + b * MIN })) } : {}),
    contextTokens: 340_000, contextMax: 1_000_000, tokens: 120_000, costUsd: .42, requests: 3, stepTotal: 5, stepDone: 3, costume: KEYS[i], epoch: 1,
  }))
  return viewOf({ runs, deck: [], epoch: 1, epochAt: AT, planSig: '' }, null, { isOpen: true, dismissed: '' }, AT + nowMin * MIN, 'pl')
}
const TIMELINES = {
  '2 agents, 18 s': [.3, [[0, null], [.1, null]]],
  '5 agents, one failed, one of a few seconds, one resumed': [7, [[0, 2.5], [0, null, 'running', [[1.5, 4]]], [.4, 3.1, 'failed'], [2.6, 2.65], [3.2, null]]],
  '10 agents (8 rows), one carried over from before': [26, [[0, 6], [0, 9.5], [1, 3, 'failed'], [6, 14], [6.2, 11], [9.6, 9.7], [12, 20, 'failed'], [14, null], [15, null], [-4, null]]],
  'a long plan, 5 h 40 min': [340, [[0, 42], [5, 190], [44, 46], [60, 61, 'failed'], [185, 330, 'done', [[200, 300]]], [300, null]]],
}
let html = '<h2>Timeline at 320, 600, 900</h2>'
for (const [name, [now, specs]] of Object.entries(TIMELINES)) {
  html += `<h3>${name}</h3>`
  for (const w of [320, 600, 900]) html += both(timelineSvg(viewAt(now, specs).timeline, w), true)
}
const W1 = { cost: 'Koszt', tokens: 'Tokeny', time: 'Czas', ctx: 'kontekst' }
const five = viewAt(...TIMELINES['5 agents, one failed, one of a few seconds, one resumed'])
html += '<h3>With the header and the rows, 320</h3>' + both([paneHeaderSvg(five.header, 320, W1), timelineSvg(five.timeline, 320), ...five.rows.slice(0, 3).map(x => paneRowSvg(x, 320, AT, W1))], true)
html += '<h2>Lines (1, 3, 8 birds; closed and open)</h2>'
for (const n of [1, 3, 8]) for (const open of [false, true]) html += both(lineSvg(lineOf(mix(n), open), 600, AT, { chevron: true }))
html += both(lineSvg(lineOf(mix(8), false), 320, AT, { chevron: true }))
html += '<h2>Header + rows at 360, 600, 900</h2>'
for (const w of [360, 600, 900]) {
  html += both(headerSvg({ title: 'Odcinek 3 — montaż', cost: '≈$1.27', tokens: '412k tokenów', time: '6:40', hiddenRows: 1 }, w))
  for (const [k, st, o] of [['detektyw', 'running'], ['malarz', 'running', { pct: null, steps: '' }], ['masz', 'running', { pct: .8 }], ['ogrod', 'done'], ['gornik', 'failed', { pct: .4 }], ['x', 'planned']])
    html += both(rowSvg(row(k, st, o), w, AT))
}
html += '<h2>Every costume in the 4 states (600 px rows)</h2>'
for (const k of KEYS) {
  html += `<h3>${COSTUMES[k].name}</h3>`
  for (const st of STATES) html += both(rowSvg(row(k, st), 600, AT))
}

const page = `<!DOCTYPE html><html lang="pl"><head><meta charset="utf-8"><title>kawkas-flock preview</title>
<style>body{margin:0;padding:20px 28px;background:#EFEDE6;font:14px -apple-system,"Segoe UI",Roboto,sans-serif}
h2{font-size:16px;margin:26px 0 8px}h3{font-size:13px;margin:14px 0 4px}
.pair{display:flex;gap:14px;margin:4px 0}.pair>div{padding:6px 10px;border-radius:10px}
.L{background:#FAF9F5;border:1px solid #E2DFD6}.D{background:#1F1E1D;border:1px solid #111}.K{background:#000}img{display:block}</style></head>
<body><h1 style="font-size:20px">kawkas-flock — draw.ts preview</h1>
<p>Generated ${new Date(AT).toISOString()}. Done birds play the cuckoo for 2.6 s after load; reload to see it again.</p>
${html}</body></html>`
writeFileSync(join(root, 'preview.html'), page)
console.log('wrote', join(root, 'preview.html'), Math.round(page.length / 1024) + ' kB')
