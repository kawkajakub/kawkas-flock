// The jackdaw sprite and its 12 costumes, ported verbatim from the approved mockups
// (kawkas-flock-design/mockups.html: BASE, BP, COS). Pure data plus tiny pixel helpers: no state, no clock.
import type { CostumeKey, RunStatus } from '../types'

export const INK = '#1E1E22'
export const YEL = '#F4C44E'
export const FAILTILE = '#C9C4B8'

export type Pal = Readonly<Record<string, string>>

/** Body palette: k body, g grey nape, w eye, y beak. */
export const BP: Pal = { k: INK, g: '#80848E', w: '#ECF0F5', y: '#F08A2B' }

/** 16x16 jackdaw, one letter per pixel ('.' = empty). Rows 7 and 8 hold the beak; rows 13+ the legs. */
export const BASE: readonly string[] = [
  '................', '................', '................', '................',
  '.....kkk........',
  '....kkkkk.......',
  '...gggkkkk......',
  '...ggkkwkyyy....',
  '...gkkkkkyy.....',
  '..kkkkkkk.......',
  '..kkkkkkkk......',
  '...kkkkkkk......',
  '....kkkkk.......',
  '.....k.k........',
  '.....k.k........',
  '....kk.kk.......',
]

// ---- pixels as paths: horizontal runs, one <path> per colour ----

/** colour -> path data. Insertion order = paint order. */
export type Ink = Map<string, string>

export const box = (ink: Ink, fill: string, x: number, y: number, w: number, h: number): Ink => {
  ink.set(fill, (ink.get(fill) ?? '') + `M${x} ${y}h${w}v${h}h${-w}z`)
  return ink
}

/** Adds the rows of letters (palette `pal`) at cell (x0, y0), `cell` px per pixel, merged into runs. */
export const addRuns = (ink: Ink, rows: readonly string[], pal: Pal, x0: number, y0: number, cell: number): Ink => {
  rows.forEach((row, r) => {
    let i = 0
    while (i < row.length) {
      const ch = row[i] as string
      const fill = pal[ch]
      if (!fill) { i++; continue }
      let j = i
      while (j < row.length && row[j] === ch) j++
      box(ink, fill, (x0 + i) * cell, (y0 + r) * cell, (j - i) * cell, cell)
      i = j
    }
  })
  return ink
}

export const inkSvg = (ink: Ink, attrs = ''): string =>
  [...ink].map(([fill, d]) => `<path fill="${fill}"${attrs} d="${d}"/>`).join('')

/** One-shot helper: the rows drawn as paths. */
export const runs = (rows: readonly string[], pal: Pal, x0: number, y0: number, cell: number): string =>
  inkSvg(addRuns(new Map(), rows, pal, x0, y0, cell))

// ---- costumes ----

/** A block of pixels. `c`: 'hat'/'wear' go on the body; anything else is a prop group with that animation class. */
export type Stamp = { x?: number; y?: number; c?: string; p: Pal; r: readonly string[] }
/** How big a bar is drawn: u px per pattern cell, cu px per tip cell, h px tall. */
export type BarGeo = { u: 1 | 2; cu: 1 | 2; h: number }
export type BarPattern ={ dir: -1 | 0 | 1; spd?: number; rows: readonly string[]; pal: Pal }

export type Costume = {
  name: string
  color: string
  st: readonly Stamp[]
  bar: BarPattern
  /** The tip of the progress bar, in bar cells (2 px). */
  cap: readonly Stamp[]
  ay: number
  /** The tip stands on the bar's bottom edge (the train on its rails) instead of being centred on the bar. */
  stands?: boolean
  capCls?: string
  float?: boolean
  /**
   * Extra marks along the bar (fw = filled width, w = bar width; `g`: u px per bar cell, cu px per tip cell, h the
   * bar's height), and the animation classes they use.
   */
  extra?: (fw: number, w: number, state: RunStatus, g: BarGeo) => string
  extraCls?: readonly string[]
  capW: number
  capH: number
}

// beekeeper's veil: every other pixel (the eye stays visible)
const VEIL = [5, 6, 7, 8, 9].map(y => { let s = ''; for (let x = 2; x <= 12; x++) s += ((x + y) % 2 === 1) ? 'v' : '.'; return s })
const PAINT = ['#E5484D', '#F2C230', '#3E8FE0', '#3EB86F'] as const
const paintRows = [0, 1, 2, 3, 4].map(r => { let s = ''; for (let c = 0; c < 24; c++) s += 'abcd'[Math.floor(((c + r) % 24) / 6)]; return s })

type CostumeData = Omit<Costume, 'capW' | 'capH'>

const COS: Record<CostumeKey, CostumeData> = {
  strazak: {
    name: 'Strażak', color: '#D8402F',
    st: [{ x: 3, y: 2, c: 'hat', p: { r: '#D8402F', R: '#F07A62', Y: '#F2C230' }, r: ['...rrr....', '..rRrrr...', '.rrrYrrr..', 'rrrrrrrrrr'] },
      { x: 3, y: 10, c: 'wear', p: { Y: '#F2D23A' }, r: ['YYYYYYY'] },
      { x: 10, y: 10, c: 'prop', p: { b: '#C99A2E', B: '#F2CF6B' }, r: ['bBb'] },
      { x: 13, y: 9, c: 'b1', p: { w: '#6EC3F2' }, r: ['w..', '..w', 'w..'] },
      { x: 13, y: 9, c: 'b2', p: { w: '#6EC3F2' }, r: ['.w.', 'w..', '..w'] }],
    bar: { dir: 1, spd: .1, rows: ['rrrd', 'RRRd', 'rrrd', 'rrrd', 'dddd'], pal: { r: '#D8402F', R: '#F07A62', d: '#A52A1F' } },
    cap: [{ p: { b: '#C99A2E', B: '#F2CF6B' }, r: ['BB...', 'bBBb.', 'bbbbb', 'bBBb.', 'BB...'] }], ay: 0,
    extraCls: ['b1', 'b2'],
    // the spray ahead of the nozzle, at the tip's scale, around the bar's middle
    extra: (fw, w, st, { cu, h }) => {
      if (st !== 'running' || fw > w - 7 * cu) return ''
      const top = Math.round(h / 2 - 2.5 * cu)
      const d = (a: readonly (readonly [number, number])[], c: string) => {
        const ink: Ink = new Map()
        for (const [x, y] of a) box(ink, '#6EC3F2', fw + x * cu, top + y * cu, cu, cu)
        return `<g class="${c}">${inkSvg(ink)}</g>`
      }
      return d([[1, 1], [3, 0], [5, 2], [2, 3]], 'b1') + d([[2, 1], [4, 3], [6, 1], [3, 2]], 'b2')
    },
  },
  kucharz: {
    name: 'Kucharz', color: '#D9677A',
    st: [{ x: 4, y: 0, c: 'hat', p: { w: '#F7F6F2', g: '#D2D1C8', d: '#BEBCB2' }, r: ['.wwwww.', 'wwwwwww', 'wgwwwgw', '.wwwww.', '.ddddd.'] },
      { x: 4, y: 9, c: 'wear', p: { R: '#D8402F' }, r: ['RRRR', '.R..'] },
      { x: 10, y: 11, c: 'prop', p: { h: '#7A4A26', P: '#4A4A48' }, r: ['hPPPP', '..PPP'] },
      { x: 12, y: 10, c: 'egg', p: { e: '#FFFFFF', E: '#F5B731' }, r: ['eE'] }],
    bar: { dir: 1, spd: .25, rows: ['RRrr', 'RRrr', 'rrww', 'rrww'], pal: { R: '#C8302C', r: '#E88A80', w: '#FBF7F0' } },
    cap: [{ c: 'b1', p: { s: '#C9CCD2' }, r: ['.s..s.'] }, { c: 'b2', p: { s: '#C9CCD2' }, r: ['..s..s'] },
      { y: 1, p: { k: '#4A4A48', g: '#6E747C', G: '#9AA0A8' }, r: ['gggggg', 'kGGGGk', '.GGGG.', '.GGGG.', '..GG..'] }], ay: -1,
  },
  pirat: {
    name: 'Pirat', color: '#B07A2A',
    st: [{ x: 1, y: 3, c: 'hat', p: { R: '#D8402F', w: '#F7F6F2' }, r: ['....RRRR..', '...RRwRRwR', 'RRRRRRRRR.', 'R.........'] },
      { x: 3, y: 10, c: 'wear', p: { w: '#F2F0EA' }, r: ['wwwwwww'] }, { x: 4, y: 12, c: 'wear', p: { w: '#F2F0EA' }, r: ['wwwww'] },
      { x: 10, y: 9, c: 'swing', p: { s: '#D6DBE0', G: '#F2C230' }, r: ['...s', '..s.', '.s..', 'G...'] }],
    bar: { dir: 1, spd: .15, rows: ['Ttdd', 'tTtd', 'dtTt', 'ddtT', 'Tddt'], pal: { T: '#E3BE84', t: '#B58A4F', d: '#7A5A30' } },
    cap: [{ p: { m: '#5A3A1E' }, r: ['m', 'm', 'm', 'm', 'm', 'm', 'm', 'm'] }, { x: 1, c: 'wave', p: { F: '#2A2724', w: '#F2F0EA' }, r: ['FFFF', 'FwwF', 'FFF.'] }], ay: -3,
  },
  astro: {
    name: 'Astronauta', color: '#6F86D6',
    float: true,
    st: [{ x: 2, y: 3, c: 'hat', p: { o: '#C9CCD2' }, r: ['...ooooo...', '.oo.....oo.', 'o.........o', 'o.........o', 'o.........o', 'o.........o', 'o.........o', '.ooooooooo.'] },
      { x: 3, y: 4, c: 'wear', p: { f: 'rgba(160,210,245,.35)', W: '#FFFFFF' }, r: ['..fffff..', 'fWfffffff', 'fWfffffff', 'fffffffff', 'fffffffff', 'fffffffff'] },
      { x: 7, y: 1, c: 'hat', p: { a: '#9AA0A8' }, r: ['a', 'a'] }, { x: 7, y: 0, c: 'b1', p: { A: '#E5484D' }, r: ['A'] },
      { x: 3, y: 11, c: 'wear', p: { W: '#F2F3F5', b: '#3E8FE0' }, r: ['WWWWWWW', '.WWbWW.'] }],
    bar: { dir: -1, spd: .12, rows: ['nnnWnnnnnnnn', 'nnnnnnnnbnnn', 'nYnnnnnnnnnn', 'nnnnnnWnnnnn', 'nnnnnnnnnnYn'], pal: { n: '#1B2246', W: '#FFFFFF', Y: '#F2CF6B', b: '#6F86D6' } },
    cap: [{ x: 2, p: { r: '#E5484D', R: '#E5484D', w: '#F2F3F5', b: '#6EC3F2' }, r: ['rr.....', 'wwwww..', 'wwbwwwR', 'wbbbwwR', 'wwbwwwR', 'wwwww..', 'rr.....'] },
      { y: 2, c: 'b1', p: { o: '#F5B731', O: '#E5484D' }, r: ['O.', 'oO', 'O.'] }, { y: 2, c: 'b2', p: { o: '#F5B731', O: '#E5484D' }, r: ['.O', 'Oo', '.O'] }], ay: -1,
  },
  malarz: {
    name: 'Malarz', color: '#C2459A',
    st: [{ x: 4, y: 2, c: 'hat', p: { r: '#C2459A' }, r: ['...r...', '.rrrrr.', 'rrrrrrrr'] },
      { x: 5, y: 9, c: 'wear', p: { b: '#3E8FE0' }, r: ['bb'] },
      { x: 10, y: 10, c: 'prop', p: { P: '#E3C9A0', r: '#E5484D', y: '#F2C230', b: '#3E8FE0' }, r: ['.PPPP', 'PrPyP', '.PbP.'] },
      { x: 12, y: 7, c: 'swing', p: { h: '#8A5A2B', r: '#E5484D' }, r: ['..r', '.h.', 'h..'] }],
    bar: { dir: 0, rows: paintRows, pal: { a: PAINT[0], b: PAINT[1], c: PAINT[2], d: PAINT[3] } },
    cap: [{ p: { h: '#8A5A2B', s: '#B8BEC6', c: '#E5484D' }, r: ['......cc', 'hhhhsscc', 'hhhhsscc', '......cc'] }], ay: -1,
    extraCls: ['drip'],
    // drops hanging under the bar, at the bar's scale
    extra: (fw, _w, _st, { u, h }) => {
      const ink: Ink = new Map()
      for (let x = 3 * u; x < fw - 3 * u; x += 5 * u) {
        const len = [1, 3, 2][Math.floor(x / (5 * u)) % 3] as number
        const col = Math.floor(x / u) % 24
        box(ink, PAINT[Math.floor(((col + 4) % 24) / 6)] as string, x, h, u, len * u)
      }
      return ink.size ? `<g class="drip">${inkSvg(ink)}</g>` : ''
    },
  },
  detektyw: {
    name: 'Detektyw', color: '#6F7B5E',
    st: [{ x: 3, y: 2, c: 'hat', p: { b: '#8A6A3A', c: '#B8945A' }, r: ['...bcb....', '..bcbcbc..', '.bbbbbbbbb', 'bb........'] },
      { x: 2, y: 9, c: 'wear', p: { c: '#6F7B5E', C: '#8E9A7A' }, r: ['cCcCc', '.cCc.'] },
      { x: 11, y: 8, c: 'bob', p: { K: '#3A3A3C', l: 'rgba(170,215,245,.8)', W: '#FFFFFF', h: '#7A4A26' }, r: ['.KKK.', 'KWllK', 'KlllK', '.KKK.', 'h....'] }],
    bar: { dir: 1, spd: .3, rows: ['ppppfppppp', 'ppfffppppp', 'ppppfppppf', 'ppppppfffp', 'pppppppppf'], pal: { p: '#E9DEC4', f: '#7A5A30' } },
    cap: [{ p: { K: '#3A3A3C', l: 'rgba(170,215,245,.85)', h: '#7A4A26' }, r: ['.KKK..', 'KlllK.', 'KlllK.', 'KlllK.', '.KKKh.', '....hh'] }, { x: 1, y: 1, c: 'b1', p: { W: '#FFFFFF' }, r: ['W'] }], ay: -1,
  },
  czar: {
    name: 'Czarodziej', color: '#7A4FD0',
    st: [{ x: 3, y: 0, c: 'hat', p: { p: '#7A4FD0', P: '#5A35A8', Y: '#F2C230' }, r: ['..p......', '..pp.....', '...ppp...', '...pYpp..', '..ppppp..', 'PPPPPPPPP'] },
      { x: 4, y: 11, c: 'wear', p: { y: '#F2C230' }, r: ['.y...y'] },
      { x: 10, y: 8, c: 'prop', p: { h: '#8A5A2B' }, r: ['..h', '.h.', 'h..'] },
      { x: 12, y: 6, c: 'b1', p: { Y: '#F2C230' }, r: ['.Y.', 'YYY', '.Y.'] }, { x: 15, y: 5, c: 'b2', p: { s: '#E58FD8' }, r: ['s'] }],
    bar: { dir: -1, spd: .14, rows: ['pppppYpppp', 'ppppYyYppp', 'pppppYppsp', 'sppppppppp', 'pppppplppp'], pal: { p: '#4B2A7B', Y: '#F2CF6B', y: '#FFF6C8', s: '#E58FD8', l: '#9C7AE0' } },
    cap: [{ x: 1, p: { Y: '#F2C230', y: '#FFF6C8' }, r: ['..Y..', '.YYY.', 'YYyYY', '.YYY.', '.Y.Y.'] }, { y: 0, c: 'b1', p: { s: '#E58FD8' }, r: ['s......', '.......', '.......', '.......', '......s'] }, { c: 'b2', p: { s: '#FFF6C8' }, r: ['......s', '.......', '.......', '.......', 's......'] }], ay: 0,
  },
  ogrod: {
    name: 'Ogrodnik', color: '#3E9B4F',
    st: [{ x: 2, y: 3, c: 'hat', p: { s: '#E3C26A', S: '#C9A44A', r: '#D8402F' }, r: ['...sSsSs...', '...rrrrr...', 'sSsSsSsSsSs'] },
      { x: 3, y: 11, c: 'wear', p: { G: '#3E9B4F' }, r: ['GGGGGGG', '.GGGGG.'] },
      { x: 10, y: 9, c: 'prop', p: { C: '#4F8FBF', D: '#3A6E96' }, r: ['....D', 'CCCD.', 'CCC..', 'CCC..'] },
      { x: 15, y: 10, c: 'b1', p: { w: '#6EC3F2' }, r: ['w', '.', 'w'] }, { x: 14, y: 11, c: 'b2', p: { w: '#6EC3F2' }, r: ['w', '.', 'w'] }],
    bar: { dir: 0, rows: ['lGlGGl', 'GGgGGG', 'bbBbbb', 'bBbbbB', 'BbbBbb'], pal: { l: '#8FD46A', G: '#3E9B4F', g: '#2E7A3C', b: '#8A5A2B', B: '#6B4220' } },
    cap: [{ c: 'sway', p: { r: '#E5484D', y: '#F2C230', g: '#2E7A3C', l: '#8FD46A' }, r: ['.r.', 'ryr', '.r.', 'lg.', '.g.', '.g.'] }], ay: -4,
  },
  gornik: {
    name: 'Górnik', color: '#E07A1F',
    st: [{ x: 3, y: 2, c: 'hat', p: { o: '#F0A030', O: '#B85F12', L: '#FFF3A0' }, r: ['...ooo....', '..ooooo...', '.ooooooLL.', 'OOOOOOOO..'] },
      { x: 12, y: 3, c: 'b1', p: { b: 'rgba(255,240,160,.6)' }, r: ['.bbb', 'bbbb', '.bbb'] },
      { x: 10, y: 9, c: 'swing', p: { s: '#9AA0A8', h: '#8A5A2B' }, r: ['.sss.', 's.h.s', '..h..', '..h..'] }],
    bar: { dir: 0, rows: ['rrRrrrrrr', 'rorrrRrrr', 'rrrrrrrOR', 'Rrrorrrrr', 'rrrrrRrro'], pal: { r: '#4A4440', R: '#5E5650', o: '#F2C230', O: '#FFF0A0' } },
    cap: [{ p: { o: '#F2C230', O: '#FFF0A0', c: '#7A808A', C: '#AEB4BC', k: '#2A2A2C' }, r: ['.oOo..', 'cccccc', 'cCccCc', 'cccccc', '.k..k.'] }], ay: -1, capCls: 'jig',
  },
  rycerz: {
    name: 'Rycerz', color: '#3E5BD8',
    st: [{ x: 2, y: 0, c: 'hat', p: { R: '#D8402F', s: '#B8BEC6', S: '#E6EAEE' }, r: ['.RR.......', 'RRR.......', '.RRsss....', '..sssss...', '..sSssss..', '..ssssss..'] },
      { x: 6, y: 9, c: 'wear', p: { b: '#3E5BD8', w: '#F2C230' }, r: ['bbbb', 'bwwb', 'bbbb', '.bb.'] },
      { x: 13, y: 0, c: 'prop', p: { s: '#D6DBE0', h: '#8A5A2B' }, r: ['s', 'h', 'h', 'h', 'h', 'h', 'h', 'h', 'h', 'h', 'h', 'h', 'h'] },
      { x: 14, y: 1, c: 'wave', p: { P: '#3E5BD8' }, r: ['PP', 'P.'] }],
    bar: { dir: 1, spd: .15, rows: ['BBBwww', 'BBwwwB', 'BwwwBB', 'wwwBBB', 'wwBBBw'], pal: { B: '#3E5BD8', w: '#F4F1EA' } },
    cap: [{ p: { m: '#8E949C', s: '#8E949C', S: '#D6DBE0' }, r: ['m.....', 'm.....', 'sss...', 'SSSSs.', 'SSSSSS', 'SSSSs.', 'sss...'] }, { x: 1, c: 'wave', p: { P: '#F2C230' }, r: ['PPP', 'PP.'] }], ay: -2,
  },
  pszcz: {
    name: 'Pszczelarz', color: '#D9A21B',
    st: [{ x: 2, y: 2, c: 'hat', p: { w: '#F7F6F2', g: '#D2D1C8' }, r: ['...wwwww...', '...ggggg...', 'wwwwwwwwwww'] },
      { x: 2, y: 5, c: 'wear', p: { v: 'rgba(255,255,255,.5)' }, r: VEIL },
      { x: 13, y: 8, c: 'buzz', p: { y: '#F2C230', k: '#2A2A2C', W: '#E8F2FA' }, r: ['.W', 'yk'] }],
    bar: { dir: 0, rows: ['dHhh', 'dhhh', 'hhdH', 'hhdh'], pal: { d: '#B87A14', h: '#E8A92B', H: '#F6CF6A' } },
    cap: [{ c: 'b1', p: { W: '#E8F2FA' }, r: ['..WW..', '..WW..'] }, { y: 2, p: { y: '#F2C230', k: '#2A2A2C', s: '#2A2A2C' }, r: ['.ykykk', 'sykykk'] }], ay: -1, capCls: 'cbob',
  },
  masz: {
    name: 'Maszynista', color: '#2E9B7B',
    st: [{ x: 4, y: 3, c: 'hat', p: { n: '#3858A8', r: '#D8402F', Y: '#F2C230', k: '#15151A' }, r: ['.nnnnn..', 'rrrYrrr.', '.nnnnkkk'] },
      { x: 4, y: 9, c: 'wear', p: { R: '#D8402F' }, r: ['RRR'] },
      { x: 11, y: 9, c: 'swingt', p: { h: '#3A3A3C', L: '#3A3A3C', g: '#5FD08F' }, r: ['.h.', 'LgL', 'LgL', '.L.'] }],
    bar: { dir: 1, spd: .12, rows: ['gggggggggg..', 'gwwgwwgwwg..', 'ggggggggggkk', 'GkGGGGGGkG..', 'ssssssssssss'], pal: { g: '#2E9B7B', G: '#1F6E57', w: '#FFF3B0', k: '#2A2A2C', s: '#9AA0A8' } },
    cap: [{ c: 'b1', p: { s: '#C9CCD2' }, r: ['.....ss.'] }, { c: 'b2', p: { s: '#C9CCD2' }, r: ['......ss', '.....s..'] },
      { y: 2, p: { r: '#C8302C', R: '#E0503F', w: '#FFF3B0', k: '#2A2A2C', s: '#9AA0A8' }, r: ['rr...k..', 'rwr.RkR.', 'rrrRRRRR', 'rkrRkRkR', 'ssssssss'] }], ay: -2, stands: true,
    // the track ahead of the train, along the bar's bottom, at the bar's scale
    extra: (fw, w, _st, { u, h }) => {
      if (fw >= w) return ''
      const rail = box(new Map(), '#9AA0A8', fw, h - u, w - fw, u)
      const ties: Ink = new Map()
      for (let x = fw + u; x < w - 1; x += 3 * u) box(ties, '#8A6A4A', x, h - 2 * u, u, 2 * u)
      return inkSvg(rail, ' opacity=".6"') + inkSvg(ties, ' opacity=".45"')
    },
  },
}

// tip sizes, in cells
const withSize = (c: CostumeData): Costume => {
  let w = 0, h = 0
  for (const s of c.cap) s.r.forEach((row, i) => { w = Math.max(w, (s.x ?? 0) + row.length); h = Math.max(h, (s.y ?? 0) + i + 1) })
  return { ...c, capW: w, capH: h }
}

export const COSTUMES: Readonly<Record<CostumeKey, Costume>> = Object.fromEntries(
  Object.entries(COS).map(([k, c]) => [k, withSize(c)]),
) as Record<CostumeKey, Costume>

export const COSTUME_COLOR: Record<CostumeKey, string> = Object.fromEntries(
  Object.entries(COS).map(([k, c]) => [k, c.color]),
) as Record<CostumeKey, string>

/** The costume for an untrusted key, or null. */
export const costumeOf = (key: unknown): Costume | null =>
  typeof key === 'string' && Object.prototype.hasOwnProperty.call(COSTUMES, key) ? COSTUMES[key as CostumeKey] : null
