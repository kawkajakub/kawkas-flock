// Visual check of hooks/draw.ts, by hand only (never imported by the plugin). Node 22.15+ with type stripping:
//   node scripts/preview.mjs   -> writes preview.html in the repo root; open it next to mockups.html.
// The dark column forces the dark colours by turning the SVG's own `prefers-color-scheme: dark` block on.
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
const { lineSvg, rowSvg, headerSvg } = await import(pathToFileURL(join(root, 'hooks', 'draw.ts')).href)
const { COSTUMES } = await import(pathToFileURL(join(root, 'hooks', 'costumes.ts')).href)

const KEYS = Object.keys(COSTUMES)
const AT = Date.now()
const WORD = { running: 'pracuje', done: 'gotowe', failed: 'nie wyszło', planned: 'czeka' }

const img = (svg, dark) => {
  const s = dark ? svg.replace('@media (prefers-color-scheme: dark){', '@media all{') : svg
  return `<img alt="" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(s)}">`
}
const both = svg => `<div class="pair"><div class="L">${img(svg, false)}</div><div class="D">${img(svg, true)}</div></div>`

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

let html = '<h2>Lines (1, 3, 8 birds; closed and open)</h2>'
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
.L{background:#FAF9F5;border:1px solid #E2DFD6}.D{background:#1F1E1D;border:1px solid #111}img{display:block}</style></head>
<body><h1 style="font-size:20px">kawkas-flock — draw.ts preview</h1>
<p>Generated ${new Date(AT).toISOString()}. Done birds play the cuckoo for 2.6 s after load; reload to see it again.</p>
${html}</body></html>`
writeFileSync(join(root, 'preview.html'), page)
console.log('wrote', join(root, 'preview.html'), Math.round(page.length / 1024) + ' kB')
