
/** The 12 costumes, in the order of the approved gallery (mockups.html, COS). */
export type CostumeKey =
  | 'strazak' | 'kucharz' | 'pirat' | 'astro' | 'malarz' | 'detektyw'
  | 'czar' | 'ogrod' | 'gornik' | 'rycerz' | 'pszcz' | 'masz'

export type Lang = 'pl' | 'en'
export type RunStatus = 'running' | 'done' | 'failed'
export type BirdState = RunStatus | 'planned'

/** When a run stood finished before it was resumed, ms. */
export type Pause = { from: number; to: number }

/** One subagent run, tracked from agent.spawn, turn.step and turn.complete. */
export type Run = {
  /** agentId, or the Agent call's tool_use_id when the spawn gave none. */
  id: string
  agentId?: string
  /** subagentType */
  type: string
  description: string
  model: string
  effort?: string
  status: RunStatus
  startedAt: number
  endedAt?: number
  /** Breaks between its rounds, oldest first: from the end of one to the resumption. Absent in state written before 0.5.0. */
  pauses?: Pause[]
  contextTokens: number
  contextMax: number
  tokens: number
  costUsd: number
  /** Model requests seen (turn.step). */
  requests: number
  /** Self-reported through a `step` tool (ours or savvy-progress's). */
  stepDone?: number
  stepTotal?: number
  stepNote?: string
  /** Drawn once at spawn, never changed afterwards. */
  costume: CostumeKey
  /** The batch the run belongs to; the views show the current epoch only. */
  epoch: number
  /** Started by a workflow script: `$.agent.list()` never names it, so its absence there says nothing. */
  isWorkflow?: boolean
}

/** State kept with the conversation (`lasts: "transcript"`): runs, the costume deck and the batch counter. */
export type Flock = {
  runs: Run[]
  /** Costumes left in the current cycle, next one first. Empty = shuffle a new cycle of 12 at the next draw. */
  deck: CostumeKey[]
  epoch: number
  /** When the current epoch's first agent started: 0 of the timeline. Absent in state written before 0.5.0. */
  epochAt?: number
  /** Signature of the plan the current epoch belongs to ('' = none). */
  planSig: string
  /** The finished plan ('source:title') that stood when the latest agent started: these agents are not its work. */
  donePlan?: string
  /** What the current epoch's runs dropped over the limit add to its totals. Absent while none was. */
  past?: Past
}

/** Sums over dropped runs; from..to is the stretch of time they worked in. */
export type Past = { done: number; failed: number; tokens: number; costUsd: number; from: number; to: number }

/** `hint` is the task's level ('Z3'), a savvy tier ('careful') or ''. */
export type PlanTask = { title: string; hint: string }
export type OwnPlan = { title: string; tasks: PlanTask[]; total: number; done: number; isFinished: boolean }
/** A plan from any source, normalised. */
export type PlanView = OwnPlan & { source: 'own' | 'kawkas-rules' | 'savvy-progress' }

/** `dismissed`: the plan signature the pane last opened for, '-' for no plan, '' when it has not opened in this session. */
export type Ui = { isOpen: boolean; dismissed: string }

/** The side pane's own folds, as savvy-progress's agents pane has them. */
export type Panel = {
  /** Collapsed: one line of birds with the total bar instead of the header and the rows. */
  isCompact: boolean
  /** The finished (done and failed) rows folded away under their heading. */
  isDoneCollapsed: boolean
  /** The timeline folded away under its heading. */
  isTimelineCollapsed: boolean
}

// ---- view models: model.ts builds them, draw.ts (desktop SVG) and register.tsx (terminal text) draw them.

export type BirdView = { costume: CostumeKey | null; state: BirdState; endedAt?: number }
/** One stitch of the total bar. `pct` 0..1, or null while unknown (running, no steps reported). */
export type SegmentView = { costume: CostumeKey; state: RunStatus; pct: number | null }

export type LineView = {
  birds: BirdView[]
  /** Birds left out of `birds` because the line is full. */
  hiddenBirds: number
  /** Planned tasks not started yet: drawn as "+N". */
  planned: number
  segments: SegmentView[]
  /** 0..100, whole. */
  percent: number
  isRunning: boolean
  isFinished: boolean
  isOpen: boolean
  /** Short text for `alt` and the terminal, in the UI language. */
  summary: string
}

export type RowView = {
  key: string
  state: BirdState
  costume: CostumeKey | null
  endedAt?: number
  /** The task: the agent's description, or the planned task's title. */
  title: string
  /** 'Detektyw'; for a planned row 'śpi'. Drawn in the costume colour. */
  costumeName: string
  /** 'Opus 5.5 · średni'; for a planned row the hint ('Z3'). */
  meta: string
  pct: number | null
  /** '3/5' or ''. */
  steps: string
  note: string
  /** 0..100 */
  ctxPct: number
  /** '120k' */
  tokens: string
  /** '≈$0.42' */
  cost: string
  /** '2:15' */
  time: string
  /** 'pracuje' | 'gotowe' | 'nie wyszło' | 'czeka' */
  statusWord: string
}

export type HeaderView = {
  title: string
  /** '≈$1.27' */
  cost: string
  /** '412k tokenów' */
  tokens: string
  /** '6:40' */
  time: string
  /** Rows left out of the list because it is full. */
  hiddenRows: number
}

/** One agent on the timeline. Times are ms from the start of the batch. */
export type TimeBar = {
  key: string
  costume: CostumeKey
  state: RunStatus
  costumeName: string
  title: string
  /** When it worked, oldest first, never empty: more than one round when it was resumed. */
  rounds: Pause[]
  /** It was already working when the batch began. */
  isCut: boolean
}

export type TimelineView = {
  /** The same runs as the list shows, in order of start. */
  bars: TimeBar[]
  /** The length of the axis, ms. */
  span: number
  /** Agents left out because the list is full. */
  hidden: number
}

export type FlockView = {
  /** Changes when the batch or the plan changes: what the close button hides. */
  sig: string
  line: LineView
  header: HeaderView
  /** At most MAX_ROWS rows; when cutting, the latest failed ones stay first, up to half the rows. */
  rows: RowView[]
  /** Null until two agents have started. */
  timeline: TimelineView | null
  /** All finished (done and failed) runs of the batch, also those cut from `rows`. */
  finished: number
  /** The fullest context, 0..100, of all running agents (of all agents when none runs); null without agents. */
  ctxPct: number | null
}

declare module 'claude-code' {
  interface PluginState {
    'kawkas-flock': {
      flock: Flock
      plan: OwnPlan | null
      ui: Ui
      panel: Panel
      /** Ticks once a second while the list is open and a bird is running. */
      now: number
      /** This process's session start has run; a reload does not open the pane again. */
      started: boolean
    }
  }
}
