// SVG drawing for the desktop band: the collapsed line, one list row, the list header. Pure: every function
// returns a complete, standalone SVG string (own <style> and <defs>, no script, no external reference). Time comes
// in as `at`; it only sets animation delays (phase lock), so a re-created SVG continues where the old one was.
import type { BirdState, BirdView, CostumeKey, HeaderView, LineView, RowView, RunStatus, SegmentView, TimeBar, TimelineView } from '../types'
import { BASE, BP, FAILTILE, YEL, addRuns, costumeOf, inkSvg, runs } from './costumes'
import type { BarGeo, Costume, Ink } from './costumes'
import { ticksOf } from './model'

export const LINE_H = 40
export const ROW_H = 38
export const HEAD_H = 28

/** How long the cuckoo of a finished bird plays, once. */
export const DONE_MS = 2600

const RED = '#D0453F'
const GREEN = '#3B9C5F'
const SLEEP = '#9a9a96'
const MAX_TEXT = 120
const MAX_ITEMS = 64

// ---- untrusted input ----

const str = (v: unknown): string => {
  const s = typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : ''
  // eslint-disable-next-line no-control-regex
  return [...s.replace(/[\u0000-\u001f\u007f]/g, ' ')].slice(0, MAX_TEXT).join('')
}
const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
const fin = (v: unknown, d: number): number => typeof v === 'number' && Number.isFinite(v) ? v : d
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))
const dim = (v: unknown, min: number): number => clamp(Math.round(fin(v, 400)), min, 4000)
const list = <T>(v: unknown): T[] => Array.isArray(v) ? (v.slice(0, MAX_ITEMS) as T[]) : []
const obj = (v: unknown): Record<string, unknown> => v && typeof v === 'object' ? v as Record<string, unknown> : {}
const pctOf = (v: unknown): number | null => typeof v === 'number' && Number.isFinite(v) ? clamp(v, 0, 1) : null
const runStatus = (v: unknown): RunStatus => v === 'done' || v === 'failed' ? v : 'running'
const birdState = (v: unknown): BirdState => v === 'planned' ? v : runStatus(v)

// Rough width of system UI text (from kawkas-rules band.tsx), good enough to size a slot.
const textWidth = (s: string, size: number): number =>
  [...s].reduce((w, ch) => w + size * (/[\s.,:;'|!il1()[\]]/.test(ch) ? 0.3 : /[A-ZĄĆĘŁŃÓŚŹŻmw@%]/.test(ch) ? 0.72 : 0.56), 0)

// The same for text made mostly of numbers. FONT sets tabular digits, so a '1' is as wide as an '8'; these widths are
// measured ones (San Francisco, the system font on a Mac).
const numWidth = (s: string, size: number): number =>
  [...s].reduce((w, ch) => w + (/[\d$≈]/.test(ch) ? size * 0.64 : /[M%]/.test(ch) ? size * 0.9 : /[·/]/.test(ch) ? size * 0.32 : textWidth(ch, size)), 0)

const fitText = (s: string, size: number, maxW: number): string => {
  if (textWidth(s, size) <= maxW) return s
  let out = ''
  for (const ch of s) {
    if (textWidth(out + ch + '…', size) > maxW) break
    out += ch
  }
  return out ? out + '…' : ''
}

// ---- one drawing's context: what it uses, so its <style> and <defs> hold only that ----

/**
 * How big a costume bar is drawn: `u` px per cell of the bar pattern, `cu` px per cell of the tip, `h` the bar's
 * height. The band's bars are 10 px tall at 2 px cells; the pane's are half as tall, the pattern at 1 px cells and
 * the tip kept at 2 px so it stays readable, centred on the thinner bar.
 */
export type Geo = BarGeo
export const THICK: Geo = { u: 2, cu: 2, h: 10 }
export const THIN: Geo = { u: 1, cu: 2, h: 5 }

type Ctx = {
  at: number
  /** Animation classes in use (keys of LOOPS, plus 'end', 'kw', 'gray'). */
  used: Set<string>
  /** Bar patterns in use, as `${u}:${costume}`. */
  pats: Set<string>
  flows: Set<string>
  trk: boolean
  /** Something runs or a cuckoo plays: only then do the idle ornaments (stars, zz, twitch) move. */
  live: boolean
}
const ctx = (at: unknown, live: boolean): Ctx =>
  ({ at: fin(at, 0), used: new Set(), pats: new Set(), flows: new Set(), trk: false, live })

type Loop = { sel: string; kf: string; ms: number; steps?: number; off?: number }
const LOOPS: Readonly<Record<string, readonly Loop[]>> = {
  walk: [{ sel: '.walk .bd', kf: 'kw-walk', ms: 2400 }, { sel: '.walk .la', kf: 'kw-step', ms: 400 }, { sel: '.walk .lb', kf: 'kw-step', ms: 400, off: 200 }],
  float: [{ sel: '.float .bd', kf: 'kw-float', ms: 1600 }],
  tw: [{ sel: '.tw .la', kf: 'kw-tw', ms: 1400 }, { sel: '.tw .lb', kf: 'kw-tw', ms: 1400, off: 700 }],
  b1: [{ sel: '.run .b1', kf: 'bk', ms: 800 }],
  b2: [{ sel: '.run .b2', kf: 'bk', ms: 800, off: 400 }],
  bob: [{ sel: '.run .bob', kf: 'bob', ms: 800 }],
  swing: [{ sel: '.run .swing', kf: 'sw', ms: 700 }],
  swingt: [{ sel: '.run .swingt', kf: 'swt', ms: 1200 }],
  egg: [{ sel: '.run .egg', kf: 'egg', ms: 900 }],
  buzz: [{ sel: '.run .buzz', kf: 'buzz', ms: 1200 }],
  wave: [{ sel: '.run .wave', kf: 'wv', ms: 500 }],
  drip: [{ sel: '.run .drip', kf: 'dr', ms: 2400, steps: 3 }],
  cbob: [{ sel: '.run .cbob', kf: 'cb', ms: 1000 }],
  jig: [{ sel: '.run .jig', kf: 'jig', ms: 300 }],
  sway: [{ sel: '.run .sway', kf: 'swt', ms: 1400 }],
  zz: [{ sel: '.zz', kf: 'zz', ms: 2400 }],
  live: [{ sel: '.live', kf: 'lv', ms: 1400, steps: 2 }],
}
const BOXES: Readonly<Record<string, string>> = {
  swing: '.swing{transform-box:fill-box;transform-origin:0% 100%}',
  swingt: '.swingt{transform-box:fill-box;transform-origin:50% 0%}',
  wave: '.wave{transform-box:fill-box;transform-origin:0 50%}',
  drip: '.drip{transform-box:fill-box;transform-origin:50% 0}',
  sway: '.sway{transform-box:fill-box;transform-origin:50% 100%}',
}
// In the bird, 1px = one sprite pixel (the sprite is scaled x2). Bar tips are drawn at 2 px per cell.
const KF: Readonly<Record<string, string>> = {
  'kw-walk': '0%{transform:translate(0,0)}8%{transform:translate(0,-1px)}16%{transform:translate(0,0)}25%{transform:translate(1px,0)}33%{transform:translate(1px,-1px)}41%{transform:translate(1px,0)}50%{transform:translate(1px,0) scaleX(-1)}58%{transform:translate(0,0) scaleX(-1)}66%{transform:translate(-1px,0) scaleX(-1)}75%{transform:translate(-1px,-1px) scaleX(-1)}83%{transform:translate(-1px,0) scaleX(-1)}91%{transform:translate(0,0)}',
  'kw-step': '50%{transform:translateY(-1px)}',
  'kw-float': '50%{transform:translateY(-1px)}',
  'kw-tw': '50%{transform:translateY(1px)}',
  // the cuckoo, once (timings of kawkas-rules band.tsx)
  'kw-pop': '0%{transform:translate(0,0)}8%{transform:translate(1px,-1px)}14%{transform:translate(1px,0)}88%{transform:translate(0,0)}',
  'kw-bu': '0%,18%{transform:translateY(0)}20%{transform:translateY(-1px)}34%{transform:translateY(0)}42%{transform:translateY(-1px)}56%{transform:translateY(0)}64%{transform:translateY(-1px)}78%{transform:translateY(0)}',
  'kw-bl': '0%,18%{transform:translateY(0)}20%{transform:translateY(1px)}34%{transform:translateY(0)}42%{transform:translateY(1px)}56%{transform:translateY(0)}64%{transform:translateY(1px)}78%{transform:translateY(0)}',
  cf: '0%{opacity:0}20%{opacity:1;transform:translateY(0)}34%{transform:translateY(-1px)}48%{transform:translateY(-2px)}64%{opacity:0}',
  bk: '50%{opacity:0}',
  bob: '50%{transform:translateY(-1px)}',
  sw: '50%{transform:rotate(-18deg)}',
  swt: '25%{transform:rotate(14deg)}75%{transform:rotate(-14deg)}',
  egg: '30%{transform:translateY(-2px)}60%{transform:translateY(-3px)}80%{transform:translateY(-1px)}',
  buzz: '25%{transform:translate(-1px,-1px)}50%{transform:translate(1px,-2px)}75%{transform:translate(1px,0)}',
  wv: '50%{transform:scaleX(.7)}',
  dr: '0%{transform:scaleY(.34)}100%{transform:scaleY(1)}',
  cb: '50%{transform:translateY(-2px)}',
  jig: '50%{transform:translateY(-2px)}',
  zz: '0%{opacity:0}25%{opacity:.8;transform:translate(0,0)}50%{transform:translate(1px,-1px)}75%{opacity:0}',
  lv: '50%{opacity:.25}',
}

const mod = (a: number, m: number): number => ((a % m) + m) % m
/** Phase lock: the loop is `at` ms old, rounded to 100 ms. */
const phase = (at: number, ms: number, off = 0): number => mod(Math.round(mod(at + off, ms) / 100) * 100, ms)

const FONT = 'text{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;font-variant-numeric:tabular-nums}'
const LIGHT: Readonly<Record<string, string>> = {
  t: 'fill:#1f1f1f', s: 'fill:#6b6a66', m: 'fill:#9a9a96', ln: 'stroke:#E6E3DA', card: 'fill:#FFFFFF;stroke:#E6E3DA', tile: 'fill:#F0EEE6',
  dash: 'stroke:#9a9a96;fill:none', trk: 'fill:url(#trkL)', rim: 'fill:#AFACA2', cut: 'stroke:#FAF9F5;stroke-width:4;fill:none',
  // the sleeping (planned) jackdaw: a soft grey bird on a pale tile, closed eye, muted beak
  zbk: 'fill:#9E9C95', zbg: 'fill:#CBC9C1', zby: 'fill:#E2B07F', zbz: 'fill:#A3A19A', zbt: 'fill:#F1EFE8;stroke:#C3C1B9',
}
const DARK: Readonly<Record<string, string>> = {
  t: 'fill:#ECECEC', s: 'fill:#A3A29D', m: 'fill:#77756F', ln: 'stroke:#34332F', card: 'fill:#262624;stroke:#34332F', tile: 'fill:#2A2926',
  dash: 'stroke:#77756F;fill:none', trk: 'fill:url(#trkD)', rim: 'fill:#5A5852', cut: 'stroke:#141413;stroke-width:4;fill:none',
  zbk: 'fill:#C4C1B8', zbg: 'fill:#8F8D86', zby: 'fill:#C99566', zbz: 'fill:#A9A7A0', zbt: 'fill:#302F2C;stroke:#6A6862',
}
/** The sleeping jackdaw's colours, added to a drawing's style when one is in it. */
const SLEEPER = ['zbk', 'zbg', 'zby', 'zbz', 'zbt'] as const
const theme = (classes: readonly string[]): string =>
  classes.map(c => `.${c}{${LIGHT[c]}}`).join('') +
  `@media (prefers-color-scheme: dark){${classes.map(c => `.${c}{${DARK[c]}}`).join('')}}`

const style = (cx: Ctx, classes: readonly string[]): string => {
  let out = FONT + theme(cx.used.has('sleeper') ? [...classes, ...SLEEPER] : classes)
  const kfs = new Set<string>()
  if (cx.used.has('gray')) out += '.gray{filter:grayscale(1);opacity:.55}'
  if (cx.used.has('walk') || cx.used.has('float') || cx.used.has('tw') || cx.used.has('end'))
    out += '.kw .bd,.kw .la,.kw .lb{transform-box:fill-box;transform-origin:50% 100%}'
  for (const k of cx.used) {
    out += BOXES[k] ?? ''
    for (const l of LOOPS[k] ?? []) {
      out += `${l.sel}{animation:${l.kf} ${l.ms}ms steps(${l.steps ?? 1}) infinite;animation-delay:-${phase(cx.at, l.ms, l.off)}ms}`
      kfs.add(l.kf)
    }
  }
  if (cx.used.has('end')) {
    const one = (sel: string, kf: string) => `${sel}{animation:${kf} ${DONE_MS}ms steps(1) 1;animation-delay:var(--d)}`
    out += one('.end .bd', 'kw-pop') + one('.end .bu', 'kw-bu') + one('.end .bl', 'kw-bl') + '.cf{opacity:0}' + one('.cf', 'cf')
    for (const k of ['kw-pop', 'kw-bu', 'kw-bl', 'cf']) kfs.add(k)
  }
  let flows = ''
  for (const uk of cx.flows) {
    const [u, k] = splitPat(uk)
    const c = costumeOf(k)
    if (!c || !c.bar.dir) continue
    const n = c.bar.rows[0]?.length ?? 1
    const ms = Math.round(n * (c.bar.spd ?? .1) * 1000)
    const id = patId('f', u, k)
    flows += `.${id}{animation:${id} ${ms}ms steps(${n}) infinite;animation-delay:-${phase(cx.at, ms)}ms}` +
      `@keyframes ${id}{to{transform:translateX(${c.bar.dir * n * u}px)}}`
  }
  for (const k of kfs) out += `@keyframes ${k}{${KF[k]}}`
  out += flows
  if (kfs.size || flows) out += '@media (prefers-reduced-motion: reduce){*{animation:none!important}}'
  return out
}

const TRACK = (id: string, a: string, b: string): string =>
  `<pattern id="${id}" patternUnits="userSpaceOnUse" width="4" height="4"><path fill="${a}" d="M0 0h4v4h-4z"/><path fill="${b}" d="M0 0h2v2h-2zM2 2h2v2h-2z"/></pattern>`

/** `${u}:${costume}` back into its parts. */
const splitPat = (uk: string): [1 | 2, string] => {
  const i = uk.indexOf(':')
  return [uk.slice(0, i) === '1' ? 1 : 2, uk.slice(i + 1)]
}
/** The id of a costume's pattern (`p`) or flow (`f`) at `u` px per cell: the 2 px ones keep their old names. */
const patId = (kind: 'p' | 'f', u: 1 | 2, k: string): string => (u === 2 ? `${kind}-${k}` : `${kind}${u}-${k}`)

const defs = (cx: Ctx): string => {
  let d = cx.trk ? TRACK('trkL', '#E6E3DA', '#EDEAE2') + TRACK('trkD', '#33322E', '#3A3935') : ''
  for (const uk of cx.pats) {
    const [u, k] = splitPat(uk)
    const c = costumeOf(k)
    if (!c) continue
    const w = (c.bar.rows[0]?.length ?? 1) * u, h = c.bar.rows.length * u
    d += `<pattern id="${patId('p', u, k)}" patternUnits="userSpaceOnUse" width="${w}" height="${h}">${runs(c.bar.rows, c.bar.pal, 0, 0, u)}</pattern>`
  }
  return d ? `<defs>${d}</defs>` : ''
}

const svg = (W: number, H: number, cx: Ctx, classes: readonly string[], body: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><style>${style(cx, classes)}</style>${defs(cx)}${body}</svg>`

// ---- the jackdaw ----

type Pose = 'run' | 'end' | 'still' | 'fail' | 'plan'

const poseOf = (state: BirdState, endedAt: unknown, at: number): Pose => {
  if (state === 'running') return 'run'
  if (state === 'failed') return 'fail'
  if (state === 'planned') return 'plan'
  const e = at - fin(endedAt, -Infinity)
  return e >= 0 && e < DONE_MS ? 'end' : 'still'
}
const isLive = (p: Pose): boolean => p === 'run' || p === 'end'

type Group = 'bd' | 'bu' | 'bl' | 'la' | 'lb'
const GROUPS: readonly Group[] = ['bd', 'bu', 'bl', 'la', 'lb']

const bird = (cx: Ctx, c: Costume | null, pose: Pose): string => {
  const closed = pose === 'plan' || pose === 'fail'
  const rows: Record<Group, string[]> = { bd: [], bu: [], bl: [], la: [], lb: [] }
  BASE.forEach((row, r) => {
    for (const g of GROUPS) rows[g][r] = ''
    ;[...row].forEach((ch, i) => {
      const grp: Group | null = ch === '.' ? null : ch === 'y' ? (r === 7 ? 'bu' : r === 8 ? 'bl' : 'bd') : r < 13 ? 'bd' : i < 6 ? 'la' : 'lb'
      const cc = ch === 'w' && closed ? 'k' : ch
      for (const g of GROUPS) rows[g][r] += g === grp ? cc : '.'
    })
  })
  const ink = (g: Group): Ink => addRuns(new Map(), rows[g], BP, 0, 0, 1)
  const bd = ink('bd')
  let props = ''
  if (c) for (const s of c.st) {
    if (s.c === 'hat' || s.c === 'wear') addRuns(bd, s.r, s.p, s.x ?? 0, s.y ?? 0, 1)
    else if (pose !== 'fail') {
      props += `<g class="${s.c ?? ''}">${runs(s.r, s.p, s.x ?? 0, s.y ?? 0, 1)}</g>`
      if (pose === 'run' && s.c && LOOPS[s.c]) cx.used.add(s.c)
    }
  }
  let cls = 'kw'
  if (pose === 'run') { const m = c?.float ? 'float' : 'walk'; cls += ` run ${m}`; cx.used.add(m) }
  else if (pose === 'end') { cls += ' end'; cx.used.add('end') }
  else if (pose === 'fail' && cx.live) { cls += ' tw'; cx.used.add('tw') }
  const out = `<g class="${cls}"><g class="bd">${inkSvg(bd)}${props}<g class="bu">${inkSvg(ink('bu'))}</g><g class="bl">${inkSvg(ink('bl'))}</g></g><g class="la">${inkSvg(ink('la'))}</g><g class="lb">${inkSvg(ink('lb'))}</g></g>`
  return pose === 'plan' ? sleeper(cx, out) : out
}

/** The planned (asleep) bird recoloured by the theme: soft grey body and nape, muted beak, so it reads on both. */
const SLEEP_FILL: Readonly<Record<string, string>> = { [BP.k as string]: 'zbk', [BP.g as string]: 'zbg', [BP.y as string]: 'zby', '#8A8A86': 'zbz' }
const sleeper = (cx: Ctx, s: string): string => {
  cx.used.add('sleeper')
  return s.replace(/<path fill="(#[0-9A-Fa-f]{6})"/g, (m, f: string) => (SLEEP_FILL[f] ? `<path class="${SLEEP_FILL[f]}" fill="${f}"` : m))
}

/** A 32 px jackdaw at (x, y), on its tile unless `tile` is false. */
const jackdaw = (cx: Ctx, x: number, y: number, c: Costume | null, pose: Pose, tile: boolean, endedAt?: unknown): string => {
  let t = ''
  if (tile) t = pose === 'plan'
    ? '<rect x=".5" y=".5" width="31" height="31" class="zbt" stroke-dasharray="2 2"/>'
    : `<rect width="32" height="32" fill="${pose === 'fail' ? FAILTILE : YEL}"/>`
  let inner = bird(cx, pose === 'plan' ? null : c, pose)
  let fx = ''
  if (pose === 'fail') {
    inner = `<g transform="translate(0,16) scale(1,-1)">${inner}</g>`
    const stars = `<g class="b1">${runs(['..Y', '...', 'Y..'], { Y: '#F2C230' }, 11, 0, 1)}</g><g class="b2">${runs(['Y..', '...', '..Y'], { Y: '#FFF6C8' }, 12, 1, 1)}</g>`
    if (cx.live) { cx.used.add('b1'); cx.used.add('b2') }
    fx = cx.live ? `<g class="run">${stars}</g>` : stars
  }
  if (pose === 'end') fx = `<g class="cf">${runs(['...y', 'r...', '..b.', '.g..'], { y: '#F2C230', r: '#E5484D', b: '#3E8FE0', g: '#3EB86F' }, 11, 0, 1)}</g>`
  if (pose === 'plan') {
    if (cx.live) cx.used.add('zz')
    fx = `<g${cx.live ? ' class="zz"' : ''}>${sleeper(cx, runs(['zzz', '.z.', 'zzz'], { z: '#8A8A86' }, 12, 1, 1))}</g>`
  }
  const d = pose === 'end' ? ` style="--d:-${Math.round((cx.at - fin(endedAt, cx.at)) / 100) * 100}ms"` : ''
  return `<g transform="translate(${x},${y})"${d}>${t}<g transform="scale(2)" shape-rendering="crispEdges">${inner}${fx}</g></g>`
}

// ---- bars ----

/** The pattern of costume `k` filling [0, fw], flowing (CSS steps translate inside a clip) while it runs. */
const fill = (cx: Ctx, k: CostumeKey, c: Costume, fw: number, flowing: boolean, g: Geo = THICK): string => {
  if (fw <= 0) return ''
  const { u, h } = g
  cx.pats.add(`${u}:${k}`)
  const p = patId('p', u, k)
  if (!flowing || !c.bar.dir) return `<rect width="${fw}" height="${h}" fill="url(#${p})"/>`
  cx.flows.add(`${u}:${k}`)
  const pw = (c.bar.rows[0]?.length ?? 1) * u
  return `<svg width="${fw}" height="${h}"><rect class="${patId('f', u, k)}" x="${c.bar.dir > 0 ? -pw : 0}" width="${fw + pw}" height="${h}" fill="url(#${p})"/></svg>`
}

const filled = (w: number, pct: number | null, state: RunStatus, u = 2): number =>
  state === 'done' ? w : clamp(Math.round(w * (pct ?? 0) / u) * u, 0, w)

/** A costume bar, w x g.h px, at the origin (port of the mockup's `bar`). */
const bar = (cx: Ctx, k: CostumeKey | null, w: number, pct: number | null, state: BirdState, g: Geo = THICK): string => {
  const { u, cu, h } = g
  const c = costumeOf(k)
  if (state === 'planned' || !c || !k) return `<rect x=".5" y=".5" width="${w - 1}" height="${h - 1}" class="dash" stroke-dasharray="3 3"/>`
  cx.trk = true
  const track = `<rect class="trk" width="${w}" height="${h}"/>`
  if (state === 'running' && pct === null)
    return `${track}<g opacity=".35" shape-rendering="crispEdges">${fill(cx, k, c, w, true, g)}</g>`
  const fw = filled(w, pct, state, u)
  const body = fw > 0 ? fill(cx, k, c, fw, state === 'running', g) + `<rect y="${h - u}" width="${fw}" height="${u}" fill="#000" opacity=".14"/>` : ''
  const extra = c.extra ? c.extra(fw, w, state, g) : ''
  const running = state === 'running'
  if (running && extra) for (const e of c.extraCls ?? []) cx.used.add(e)
  const capIn = c.cap.map(s => {
    if (running && s.c && LOOPS[s.c]) cx.used.add(s.c)
    const px = runs(s.r, s.p, s.x ?? 0, s.y ?? 0, cu)
    return s.c ? `<g class="${s.c}">${px}</g>` : px
  }).join('')
  // The tip keeps its place against the bar's middle: the mockup's tips were drawn for a bar of 5 cells.
  const capX = Math.max(0, fw - c.capW * cu)
  const capY = c.stands ? h - c.capH * cu : Math.round(h / 2 + (c.ay - 2.5) * cu)
  let cap: string
  if (state === 'failed') cap = `<g transform="translate(${capX},${capY}) rotate(30 0 ${c.capH * cu})">${capIn}</g>`
  else {
    if (running && c.capCls) cx.used.add(c.capCls)
    cap = `<g transform="translate(${capX},${capY})">${c.capCls ? `<g class="${c.capCls}">${capIn}</g>` : capIn}</g>`
  }
  if (state === 'failed') cx.used.add('gray')
  const cls = running ? ' class="run"' : state === 'failed' ? ' class="gray"' : ''
  const crack = state !== 'failed' ? '' : h >= 10
    ? `<path d="M${fw + 1} -2l-3 4 3 3-3 3 2 3" stroke="${RED}" stroke-width="1.6" fill="none" stroke-linejoin="round"/>`
    : `<path d="M${fw + 1} -3l-2 3 2 2.5-2 2.5 1.5 3" stroke="${RED}" stroke-width="1.4" fill="none" stroke-linejoin="round"/>`
  return `${track}<g${cls} shape-rendering="crispEdges">${body}${extra}${cap}</g>${crack}`
}

/** One stitch of the total bar (mockup `band`): no tip, no extras. */
const stitch = (cx: Ctx, s: SegmentView, w: number, g: Geo = THICK): string => {
  const c = costumeOf(s.costume)
  cx.trk = true
  const track = `<rect class="trk" width="${w}" height="${g.h}"/>`
  if (!c) return track
  const k = s.costume
  const state = runStatus(s.state)
  const pct = pctOf(s.pct)
  if (state === 'running' && pct === null) return `${track}<g opacity=".35">${fill(cx, k, c, w, true, g)}</g>`
  const fw = filled(w, pct, state, g.u)
  if (state === 'failed') {
    cx.used.add('gray')
    const crack = g.h >= 10 ? `M${fw + 1} -1l-2 3 2 3-2 3 1 3` : `M${fw + 1} -2l-1.5 2.5 1.5 2-1.5 2 1 2`
    return `${track}<g class="gray">${fill(cx, k, c, fw, false, g)}</g><path d="${crack}" stroke="${RED}" stroke-width="1.4" fill="none"/>`
  }
  return track + fill(cx, k, c, fw, state === 'running', g)
}

const statusMark = (cx: Ctx, x: number, y: number, st: BirdState, color: string): string => {
  if (st === 'running') { cx.used.add('live'); return `<circle class="live" cx="${x}" cy="${y}" r="3.5" fill="${color}"/>` }
  if (st === 'done') return `<path d="M${x - 5} ${y}l3.5 3.5 6.5-7" fill="none" stroke="${GREEN}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`
  if (st === 'failed') return `<path d="M${x - 4} ${y - 4}l8 8M${x + 4} ${y - 4}l-8 8" stroke="${RED}" stroke-width="1.8" stroke-linecap="round"/>`
  return `<circle cx="${x}" cy="${y}" r="5" fill="none" stroke="${SLEEP}" stroke-width="1.4"/><path d="M${x} ${y - 2.5}v2.8l1.8 1.2" fill="none" stroke="${SLEEP}" stroke-width="1.4" stroke-linecap="round"/>`
}

// ---- the collapsed line ----

const PITCH = 24

/** `thin`: the total bar at the pane's thin size (5 px) instead of the band's 10 px. */
export function lineSvg(line: LineView, width: number, at: number, opts?: { chevron?: boolean; thin?: boolean }): string {
  const L = obj(line)
  const W = dim(width, 160)
  const t = fin(at, 0)
  const all = list<BirdView>(L.birds).map(b => {
    const o = obj(b)
    const state = birdState(o.state)
    return { c: costumeOf(o.costume), pose: poseOf(state, o.endedAt, t), endedAt: o.endedAt }
  })
  const fit = Math.max(1, Math.floor((W * 0.45 - 18) / PITCH))
  const shown = all.slice(0, fit)
  const hidden = Math.max(0, Math.round(fin(L.hiddenBirds, 0))) + all.length - shown.length
  const more = Math.max(0, Math.round(fin(L.planned, 0))) + hidden
  const segs = list<SegmentView>(L.segments).map(obj) as unknown as SegmentView[]
  const live = shown.some(b => isLive(b.pose)) || segs.some(s => runStatus(s.state) === 'running')
  const cx = ctx(t, live)

  let b = `<rect x=".5" y=".5" width="${W - 1}" height="${LINE_H - 1}" rx="10" class="card"/>`
  let x = 14
  if (shown.length) {
    b += `<rect x="8" y="4" width="${shown.length * PITCH + 10}" height="32" fill="${YEL}"/>`
    shown.forEach((bd, i) => { b += jackdaw(cx, 10 + i * PITCH, 4, bd.c, bd.pose, false, bd.endedAt) })
    x = shown.length * PITCH + 26
  }
  if (more > 0) {
    const s = `+${more}`
    b += `<text class="m" x="${x}" y="25" font-size="11.5">${s}</text>`
    x += Math.round(textWidth(s, 11.5)) + 10
  }
  const chevron = opts?.chevron === true
  const rx = chevron ? W - 30 : W - 12
  const pct = `${Math.round(clamp(fin(L.percent, 0), 0, 100))}%`
  b += `<text class="t" x="${rx}" y="25" font-size="12.5" font-weight="600" text-anchor="end">${pct}</text>`
  if (chevron) b += L.isOpen === true
    ? `<path d="M${W - 20} 21l4-4 4 4" class="dash" stroke-width="1.6" stroke-linecap="round"/>`
    : `<path d="M${W - 20} 17l4 4 4-4" class="dash" stroke-width="1.6" stroke-linecap="round"/>`
  const bx = x
  const bw = Math.round(rx - textWidth(pct, 12.5) - 10 - bx)
  if (bw >= 20) {
    const g = opts?.thin === true ? THIN : THICK
    const by = Math.round((LINE_H - g.h) / 2)
    const n = Math.min(segs.length, Math.max(1, Math.floor((bw + 3) / 7)))
    if (!n) { cx.trk = true; b += `<rect class="trk" x="${bx}" y="${by}" width="${bw}" height="${g.h}"/>` }
    for (let i = 0; i < n; i++) {
      const e0 = Math.round(i * (bw + 3) / n), e1 = Math.round((i + 1) * (bw + 3) / n)
      b += `<g transform="translate(${bx + e0},${by})" shape-rendering="crispEdges">${stitch(cx, segs[i] as SegmentView, e1 - e0 - 3, g)}</g>`
    }
  }
  return svg(W, LINE_H, cx, ['t', 'm', 'card', 'dash', 'trk'], b)
}

// ---- one list row ----

export function rowSvg(row: RowView, width: number, at: number): string {
  const R = obj(row)
  const W = dim(width, 200)
  const t = fin(at, 0)
  const state = birdState(R.state)
  const planned = state === 'planned'
  const c = planned ? null : costumeOf(R.costume)
  const key = c ? R.costume as CostumeKey : null
  const pose = poseOf(state, R.endedAt, t)
  const cx = ctx(t, isLive(pose))
  const pct = pctOf(R.pct)

  let b = `<line class="ln" x1="10" y1=".5" x2="${W - 10}" y2=".5"/>`
  b += jackdaw(cx, 10, 3, c, pose, true, R.endedAt)

  // right column, then the bar, then whatever is left for the title
  const rx = W - 30
  const r1 = planned ? str(R.statusWord) : [str(R.steps), str(R.time)].filter(Boolean).join(' · ')
  const ctxPct = Math.round(clamp(fin(R.ctxPct, 0), 0, 100))
  let parts = planned ? [] : [`ctx ${ctxPct}%`, str(R.tokens), str(R.cost)].filter(Boolean)
  let barW = clamp(Math.round(W * 0.125) * 2, 60, 200)
  const layout = () => {
    const rw = Math.max(textWidth(r1, 11), textWidth(parts.join(' · '), 10.5))
    const barX = Math.round(rx - rw - 14 - barW)
    return { barX, slot: barX - 10 - 50 }
  }
  let lay = layout()
  if (lay.slot < 100 && parts.length > 1 && parts[0]?.startsWith('ctx ')) { parts = parts.slice(1); lay = layout() }
  if (lay.slot < 100 && parts.length > 1 && str(R.tokens)) { parts = parts.filter(p => p !== str(R.tokens)); lay = layout() }
  if (lay.slot < 100) { barW = Math.max(40, barW - (100 - lay.slot)); lay = layout() }
  const slot = Math.max(30, lay.slot)

  const title = esc(fitText(str(R.title), 12, slot))
  b += `<text class="${planned ? 's' : 't'}" x="50" y="17" font-size="12" font-weight="600">${title}</text>`
  const name = fitText(str(R.costumeName), 10.5, slot * 0.6)
  let left = slot - textWidth(name, 10.5) * 1.05
  const meta = str(R.meta)
  const metaS = meta ? fitText(' · ' + meta, 10.5, left) : ''
  left -= textWidth(metaS, 10.5)
  const failS = state === 'failed' && str(R.statusWord) ? fitText(' · ' + str(R.statusWord), 10.5, left) : ''
  b += `<text x="50" y="31" font-size="10.5"><tspan fill="${c ? c.color : SLEEP}" font-weight="600">${esc(name)}</tspan>` +
    (metaS ? `<tspan class="s">${esc(metaS)}</tspan>` : '') + (failS ? `<tspan fill="${RED}">${esc(failS)}</tspan>` : '') + '</text>'

  b += `<g transform="translate(${lay.barX},15)">${bar(cx, key, barW, pct, state)}</g>`
  if (r1) b += `<text class="${planned ? 'm' : 't'}" x="${rx}" y="17" font-size="11" text-anchor="end">${esc(r1)}</text>`
  if (parts.length) b += `<text class="s" x="${rx}" y="31" font-size="10.5" text-anchor="end">${esc(parts.join(' · '))}</text>`
  b += statusMark(cx, W - 16, 18, state, c ? c.color : SLEEP)
  return svg(W, ROW_H, cx, ['t', 's', 'm', 'ln', 'dash', 'trk'], b)
}

// ---- the list header ----

export function headerSvg(header: HeaderView, width: number): string {
  const H = obj(header)
  const W = dim(width, 160)
  const hidden = Math.max(0, Math.round(fin(H.hiddenRows, 0)))
  const right = fitText([hidden > 0 ? `+${hidden}` : '', str(H.cost), str(H.tokens), str(H.time)].filter(Boolean).join(' · '), 11, W * 0.6)
  const title = fitText(str(H.title), 12.5, W - 24 - textWidth(right, 11) - 12)
  const b = `<text class="t" x="12" y="18" font-size="12.5" font-weight="600">${esc(title)}</text>` +
    (right ? `<text class="s" x="${W - 12}" y="18" font-size="11" text-anchor="end">${esc(right)}</text>` : '')
  return svg(W, HEAD_H, ctx(0, false), ['t', 's'], b)
}

// ---- the pane's backdrop: a dotted grid, as savvy-progress's agents pane has ----

/** The grid's pitch; tiles are a multiple of it, so stacked tiles keep the dots aligned. */
export const GRID_STEP = 16
/** The engine refuses an Svg taller than 4096 px: a long grid is stacked from tiles of at most this height. */
export const GRID_TILE = 4096

/** The heights of the grid tiles that together cover `height` px. */
export const gridTiles = (height: number): number[] => {
  const H = clamp(Math.round(fin(height, 0)), 0, 64 * GRID_TILE)
  return Array.from({ length: Math.ceil(H / GRID_TILE) }, (_, i) => Math.min(GRID_TILE, H - i * GRID_TILE))
}

/** One tile of the dotted grid, `width` x `height`: transparent but for the dots, in the theme's own tone. */
export function gridSvg(width: number, height: number): string {
  const W = dim(width, 160)
  const H = clamp(Math.round(fin(height, GRID_STEP)), 1, GRID_TILE)
  const c = GRID_STEP / 2
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">` +
    '<style>.d{fill:#D6D3CA}@media (prefers-color-scheme: dark){.d{fill:#3A3935}}</style>' +
    `<defs><pattern id="g" width="${GRID_STEP}" height="${GRID_STEP}" patternUnits="userSpaceOnUse"><circle class="d" cx="${c}" cy="${c}" r="1"/></pattern></defs>` +
    `<rect width="${W}" height="${H}" fill="url(#g)"/></svg>`
}

// ---- the side pane (layout A of the mockups: one roomy row per agent) ----

export const PANE_HEAD_H = 74
export const PANE_ROW_H = 84
export const PANE_PLAN_H = 52

/** The pane's labels, in the UI language: the three header tiles and the context word of a row. */
export type PaneWords = { cost: string; tokens: string; time: string; ctx: string }

const words = (v: unknown): PaneWords => {
  const o = obj(v)
  return { cost: str(o.cost), tokens: str(o.tokens), time: str(o.time), ctx: str(o.ctx) }
}

/** The widths are estimates: what must not be cut is measured this much wider. */
const SAFE = 1.1
/** A row's stats are regular text of known characters, whose widths are measured: they need less on top. */
const ROW_SAFE = 1.02

/** The largest font size from `max` down to `min` at which `s` fits `room`; `min` when none does. */
const fitSize = (s: string, room: number, max: number, min: number): number => {
  const w = numWidth(s, max) * SAFE
  return w <= room ? max : Math.max(min, Math.floor((max * room / w) * 2) / 2)
}

export type PaneStats = { text: string; size: number; w: number }

/**
 * A row's "context N% · tokens  cost  time", fitted to `room` px while leaving the step count (`steps`) its place:
 * the first variant that fits wins; context, tokens and time are in every variant, the cost only in the roomy ones.
 */
export function paneStats(row: RowView | Record<string, unknown>, labels: PaneWords, room: number, steps = '', left = 0): PaneStats {
  const R = obj(row)
  const L = words(labels)
  const pct = `${Math.round(clamp(fin(R.ctxPct, 0), 0, 100))}%`
  const tok = str(R.tokens), cost = str(R.cost), time = str(R.time)
  const word = L.ctx || 'ctx'
  const join = (parts: string[], sep: string) => parts.filter(Boolean).join(sep)
  const variants = [
    join([join([`${word} ${pct}`, tok], ' · '), cost, time], '    '),
    join([`${word} ${pct}`, tok, cost, time], ' · '),
    join([`${word} ${pct}`, tok, time], ' · '),
    join([`ctx ${pct}`, tok, time], ' · '),
  ]
  const R0 = Math.max(20, fin(room, 200))
  const keep = steps ? numWidth(steps, 11) + 10 : 0
  const lead = clamp(fin(left, 0), 0, R0 / 2)
  // Right of the text column with the step count beside them; then without the steps; then (a very narrow pane)
  // reaching left under the jackdaw too: the stats come before the steps.
  for (const k of [lead + keep, lead, 0]) for (const v of variants) {
    const w = numWidth(v, 11) * ROW_SAFE
    if (w <= R0 - k) return { text: v, size: 11, w }
  }
  const last = variants[variants.length - 1] as string
  const size = fitSize(last, R0, 11, 7)
  return { text: last, size, w: numWidth(last, size) * SAFE }
}

/** The plan title and three tiles: cost, tokens, time (mockup `layoutA`'s head). */
export function paneHeaderSvg(header: HeaderView, width: number, labels: PaneWords): string {
  const H = obj(header)
  const L = words(labels)
  const W = dim(width, 160)
  const hidden = Math.max(0, Math.round(fin(H.hiddenRows, 0)))
  const more = hidden > 0 ? `+${hidden}` : ''
  const title = fitText(str(H.title), 14, W - (more ? textWidth(more, 11) + 12 : 0))
  let b = `<text class="t" x="0" y="15" font-size="14" font-weight="600">${esc(title)}</text>`
  if (more) b += `<text class="s" x="${W}" y="15" font-size="11" text-anchor="end">${esc(more)}</text>`
  // Three equal tiles. In a narrow pane the text shrinks as one, label and value in the same proportion (the label to
  // 7 px at the least) and all three tiles alike, and stays centred in the tile's height, so the value moves up towards its label.
  const gap = W < 200 ? 4 : 6
  const tw = (W - 2 * gap) / 3
  const pad = tw < 60 ? 4 : tw < 80 ? 6 : 9
  const inner = tw - 2 * pad
  const tiles: [string, string][] = [[L.cost, str(H.cost)], [L.tokens, str(H.tokens).split(' ')[0] ?? ''], [L.time, str(H.time)]]
  const vs = Math.min(...tiles.map(([, v]) => fitSize(v, inner, 15, 7)))
  const ks = Math.min(Math.max(7, Math.round(vs * 11 / 15 * 2) / 2), ...tiles.map(([k]) => fitSize(k, inner, 11, 7)))
  // Capitals and digits are about 0.71 of the font size tall; 6.4 px between the lines at full size, 5 at the least.
  const space = Math.max(5, 6.4 * vs / 15)
  const top = 26 + (40 - (ks + vs) * 0.71 - space) / 2
  const ky = Math.round((top + ks * 0.71) * 2) / 2
  const vy = Math.round((top + (ks + vs) * 0.71 + space) * 2) / 2
  tiles.forEach(([k, v], i) => {
    const x = Math.round(i * (tw + gap))
    b += `<rect class="tile" x="${x}" y="26" width="${Math.round(tw)}" height="40" rx="8"/>` +
      `<text class="s" x="${x + pad}" y="${ky}" font-size="${ks}">${esc(fitText(k, ks, inner))}</text>` +
      `<text class="t" x="${x + pad}" y="${vy}" font-size="${vs}" font-weight="600">${esc(fitText(v, vs, inner))}</text>`
  })
  return svg(W, PANE_HEAD_H, ctx(0, false), ['t', 's', 'tile'], b)
}

/** One agent of the pane, or a planned task (mockup `layoutA`'s rows); PANE_ROW_H or PANE_PLAN_H tall. */
export function paneRowSvg(row: RowView, width: number, at: number, labels: PaneWords): string {
  const R = obj(row)
  const L = words(labels)
  const W = dim(width, 160)
  const t = fin(at, 0)
  const state = birdState(R.state)
  const tx = 44
  const textW = W - tx - 18

  if (state === 'planned') {
    const cx = ctx(t, false)
    const meta = [str(R.costumeName), str(R.meta)].filter(Boolean).join('  ·  ')
    let b = jackdaw(cx, 0, 8, null, 'plan', true)
    b += `<text class="s" x="${tx}" y="21" font-size="13" font-weight="600">${esc(fitText(str(R.title), 13, textW))}</text>`
    if (meta) b += `<text class="m" x="${tx}" y="37" font-size="11">${esc(fitText(meta, 11, textW))}</text>`
    b += statusMark(cx, W - 8, 16, 'planned', SLEEP)
    return svg(W, PANE_PLAN_H, cx, ['t', 's', 'm', 'dash'], b)
  }

  const c = costumeOf(R.costume)
  const key = c ? (R.costume as CostumeKey) : null
  const pose = poseOf(state, R.endedAt, t)
  const cx = ctx(t, isLive(pose))
  const color = c ? c.color : SLEEP

  let b = jackdaw(cx, 0, 10, c, pose, true, R.endedAt)
  b += `<text class="t" x="${tx}" y="18" font-size="13" font-weight="600">${esc(fitText(str(R.title), 13, textW))}</text>`

  const name = fitText(str(R.costumeName), 11, textW * 0.5)
  let left = textW - textWidth(name, 11) * 1.05
  const metaS = str(R.meta) ? fitText('  ·  ' + str(R.meta), 11, left) : ''
  left -= textWidth(metaS, 11)
  const failS = state === 'failed' && str(R.statusWord) ? fitText('  ·  ' + str(R.statusWord), 11, left) : ''
  b += `<text x="${tx}" y="34" font-size="11"><tspan fill="${color}" font-weight="600">${esc(name)}</tspan>` +
    (metaS ? `<tspan class="s">${esc(metaS)}</tspan>` : '') + (failS ? `<tspan fill="${RED}">${esc(failS)}</tspan>` : '') + '</text>'

  // Context, tokens and time are never cut: the step note gives way first, then the cost, the spacing and the word
  // "context"; as a last resort the stats shrink.
  // The line is below the jackdaw, so in a very narrow pane the stats may reach left of the text column.
  const st = paneStats(R, L, W, str(R.steps), tx)
  const step = [str(R.steps), str(R.note)].filter(Boolean).join(' · ')
  const stepRoom = W - tx - st.w - 10
  let stepS = fitText(step, 11, stepRoom)
  // A cut that eats into the count itself ('3/…') shows the bare count instead, when it fits.
  if (stepS.endsWith(' · …')) stepS = str(R.steps)
  if (stepS !== step && !stepS.startsWith(str(R.steps))) stepS = numWidth(str(R.steps), 11) <= stepRoom ? str(R.steps) : ''
  if (stepS) b += `<text class="t" x="${tx}" y="50" font-size="11">${esc(stepS)}</text>`
  b += `<text class="s" x="${W}" y="50" font-size="${st.size}" text-anchor="end">${esc(st.text)}</text>`

  // The thin bar sits where the middle of the old 10 px one was.
  b += `<g transform="translate(${tx},${67 - Math.ceil(THIN.h / 2)})">${bar(cx, key, W - tx, pctOf(R.pct), state, THIN)}</g>`
  b += statusMark(cx, W - 8, 14, state, color)
  b += `<line class="ln" x1="0" y1="${PANE_ROW_H - 0.5}" x2="${W}" y2="${PANE_ROW_H - 0.5}"/>`
  return svg(W, PANE_ROW_H, cx, ['t', 's', 'm', 'ln', 'dash', 'trk'], b)
}

// ---- the timeline: one axis for the batch, one bar per agent ----

/** Its bars: the pane's 1 px pattern cells, a little taller than a progress bar, with no track and no tip. */
const TIME_GEO: Geo = { u: 1, cu: 1, h: 8 }

export const TIME_ROW_H = 24
const TIME_AXIS_H = 20
const TIME_FOOT = 8
/** The shortest bar drawn: an agent of a moment still shows. */
const MIN_BAR = 4
/** Room right of the axis for the mark at a bar's end. */
const MARK_W = 16

export const timelineHeight = (bars: number): number => TIME_AXIS_H + Math.max(0, Math.round(fin(bars, 0))) * TIME_ROW_H + TIME_FOOT

/** The jackdaw's head and hat on a 24 x 20 px tile, never moving; a failed one hangs upside down on grey, as in its row. */
const head = (cx: Ctx, x: number, y: number, c: Costume | null, state: RunStatus): string => {
  const isFailed = state === 'failed'
  const b = bird(cx, c, isFailed ? 'fail' : 'still')
  return `<g transform="translate(${x},${y})"><rect width="24" height="20" fill="${isFailed ? FAILTILE : YEL}"/>` +
    `<svg width="24" height="20" viewBox="1 0 12 10" shape-rendering="crispEdges">${isFailed ? `<g transform="translate(0,10) scale(1,-1)">${b}</g>` : b}</svg></g>`
}

/** How an agent ended, or that it works, without the pulse a row's mark has. */
const endMark = (x: number, y: number, st: RunStatus, color: string): string =>
  st === 'running'
    ? `<circle cx="${x}" cy="${y}" r="3" fill="${color}"/>`
    : st === 'done'
      ? `<path d="M${x - 4} ${y}l3 3 5-6" fill="none" stroke="${GREEN}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>`
      : `<path d="M${x - 3} ${y - 3}l6 6M${x + 3} ${y - 3}l-6 6" stroke="${RED}" stroke-width="1.8" stroke-linecap="round"/>`

/**
 * Who worked when: each agent's rounds in its costume pattern, a dashed line over a break. The bar's end says how it
 * went, not by colour alone: a check, a cross (the bar grey and cracked), or a dot where it works now. Nothing moves.
 */
export function timelineSvg(view: TimelineView, width: number): string {
  const V = obj(view)
  const W = dim(width, 160)
  const bars = list<TimeBar>(V.bars).map(obj)
  const span = Math.max(1, fin(V.span, 1))
  const hidden = Math.max(0, Math.round(fin(V.hidden, 0)))
  const H = timelineHeight(bars.length)
  const cx = ctx(0, false)

  // The label column: the head; then the costume's name; in a wide pane the task too.
  const names = bars.map(b => str(b.costumeName))
  const nameW = W < 260 ? 0 : Math.max(0, ...names.map(n => textWidth(n, 11) * SAFE))
  const titleW = W < 520 ? 0 : clamp(Math.round(W * 0.24), 100, 240)
  const x0 = Math.round(24 + (nameW ? 8 + nameW : 0) + (titleW ? 8 + titleW : 0) + 10)
  const plotW = W - MARK_W - x0
  const xOf = (ms: unknown) => Math.round(clamp(fin(ms, 0) / span, 0, 1) * plotW)

  let b = hidden > 0 ? `<text class="s" x="0" y="13" font-size="11">+${hidden}</text>` : ''
  for (const t of ticksOf(span, clamp(Math.floor(plotW / 64), 2, 6))) {
    const x = x0 + xOf(t.at)
    // Centred on its number; the unit follows it, unless the edge is near.
    const numW = numWidth(t.label.split(' ')[0] ?? '', 10.5)
    const tx = Math.round(Math.min(x - numW / 2, W - numWidth(t.label, 10.5) * SAFE) * 2) / 2
    b += `<path class="ln" d="M${x + 0.5} ${TIME_AXIS_H - 2}V${H - TIME_FOOT + 2}"/><text class="s" x="${tx}" y="13" font-size="10.5">${t.label}</text>`
  }

  bars.forEach((o, i) => {
    const y = TIME_AXIS_H + i * TIME_ROW_H
    const state = runStatus(o.state)
    const c = costumeOf(o.costume)
    const color = c ? c.color : SLEEP
    b += head(cx, 0, y + 2, c, state)
    if (nameW) b += `<text x="32" y="${y + 16}" font-size="11" font-weight="600" fill="${color}">${esc(names[i] ?? '')}</text>`
    if (titleW) b += `<text class="s" x="${Math.round(40 + nameW)}" y="${y + 16}" font-size="11">${esc(fitText(str(o.title), 11, titleW / SAFE))}</text>`

    const by = y + Math.round((TIME_ROW_H - TIME_GEO.h) / 2)
    const mid = by + TIME_GEO.h / 2
    let end = -1
    let body = ''
    for (const r of list<unknown>(o.rounds).map(obj)) {
      const a = Math.min(xOf(r.from), plotW - MIN_BAR)
      const w = Math.max(MIN_BAR, xOf(r.to) - a)
      if (end >= 0 && a > end) body += `<path class="dash" d="M${x0 + end} ${mid}H${x0 + a}" stroke-dasharray="2 2"/>`
      body += `<rect class="rim" x="${x0 + a - 1}" y="${by - 1}" width="${w + 2}" height="${TIME_GEO.h + 2}"/>`
      if (c) body += `<g transform="translate(${x0 + a},${by})"${state === 'failed' ? ' class="gray"' : ''} shape-rendering="crispEdges">${fill(cx, o.costume as CostumeKey, c, w, false, TIME_GEO)}</g>`
      if (state === 'failed' && w >= 20) {
        const k = x0 + a + Math.round(w * 0.6)
        body += `<path class="cut" d="M${k + 2} ${by - 2}l-4 5 4 3-4 5"/><path d="M${k + 2} ${by - 2}l-4 5 4 3-4 5" stroke="${RED}" stroke-width="1.4" fill="none" stroke-linejoin="round"/>`
      }
      end = a + w
    }
    b += body
    if (state === 'failed') cx.used.add('gray')
    // It came from before the batch: an arrow at the axis's start.
    if (o.isCut === true) b += `<path class="s" d="M${x0 - 3} ${mid - 3.5}v7l-4 -3.5z"/>`
    b += endMark(x0 + Math.max(0, end) + 9, mid, state, color)
  })
  return svg(W, H, cx, ['t', 's', 'ln', 'dash', 'rim', 'cut'], b)
}
