import type { CostumeKey, Lang, RunStatus } from '../types'

// Every word the band shows, in Polish (the default) and English. Pure data plus two small helpers.

export type Strings = {
  /** Header title when there is no plan. */
  title: string
  costume: Record<CostumeKey, string>
  /** The row's status word. */
  status: Record<RunStatus | 'planned', string>
  /** What a planned (not started) task's bird is doing: shown where a run shows its costume name. */
  asleep: string
  effort: Record<string, string>
  tokensWord: string
  ctx: string
  /** The heading of the timeline. */
  timeline: string
  /** `Stadko kawek: 3 pracują, 1 gotowe, 1 nie wyszło, +1 w planie, 61%` */
  summary: (c: { running: number; done: number; failed: number; planned: number; percent: number }) => string
}

// Polish verb after a numeral: 1 pracuje, 2-4 pracują (not 12-14), 5+ pracuje.
const plWorking = (n: number): string => {
  const ten = n % 10
  const hundred = n % 100
  return n !== 1 && ten >= 2 && ten <= 4 && (hundred < 12 || hundred > 14) ? 'pracują' : 'pracuje'
}

const joinSummary = (head: string, parts: string[], percent: number): string => `${head}: ${[...parts, `${percent}%`].join(', ')}`

export const STRINGS: Record<Lang, Strings> = {
  pl: {
    title: 'Stadko kawek',
    costume: {
      strazak: 'Strażak',
      kucharz: 'Kucharz',
      pirat: 'Pirat',
      astro: 'Astronauta',
      malarz: 'Malarz',
      detektyw: 'Detektyw',
      czar: 'Czarodziej',
      ogrod: 'Ogrodnik',
      gornik: 'Górnik',
      rycerz: 'Rycerz',
      pszcz: 'Pszczelarz',
      masz: 'Maszynista',
    },
    status: { running: 'pracuje', done: 'gotowe', failed: 'nie wyszło', planned: 'czeka' },
    asleep: 'śpi',
    effort: { low: 'niski', medium: 'średni', high: 'wysoki', xhigh: 'b. wysoki', max: 'maks' },
    tokensWord: 'tokenów',
    ctx: 'ctx',
    timeline: 'Oś czasu',
    summary: c =>
      joinSummary(
        'Stadko kawek',
        [
          ...(c.running ? [`${c.running} ${plWorking(c.running)}`] : []),
          ...(c.done ? [`${c.done} gotowe`] : []),
          ...(c.failed ? [`${c.failed} nie wyszło`] : []),
          ...(c.planned ? [`+${c.planned} w planie`] : []),
        ],
        c.percent,
      ),
  },
  en: {
    title: "Kawka's flock",
    costume: {
      strazak: 'Firefighter',
      kucharz: 'Cook',
      pirat: 'Pirate',
      astro: 'Astronaut',
      malarz: 'Painter',
      detektyw: 'Detective',
      czar: 'Wizard',
      ogrod: 'Gardener',
      gornik: 'Miner',
      rycerz: 'Knight',
      pszcz: 'Beekeeper',
      masz: 'Train driver',
    },
    status: { running: 'working', done: 'done', failed: 'failed', planned: 'waiting' },
    asleep: 'asleep',
    effort: { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' },
    tokensWord: 'tokens',
    ctx: 'ctx',
    timeline: 'Timeline',
    summary: c =>
      joinSummary(
        "Kawka's flock",
        [
          ...(c.running ? [`${c.running} working`] : []),
          ...(c.done ? [`${c.done} done`] : []),
          ...(c.failed ? [`${c.failed} failed`] : []),
          ...(c.planned ? [`+${c.planned} planned`] : []),
        ],
        c.percent,
      ),
  },
}

/** The words for `lang`; anything unknown gets Polish. */
export const stringsOf = (lang: unknown): Strings => (lang === 'en' ? STRINGS.en : STRINGS.pl)

/** The effort word as shown; anything unknown shows as it came. */
export const effortWord = (s: Strings, effort: string): string => (Object.hasOwn(s.effort, effort) ? (s.effort[effort] ?? effort) : effort)
