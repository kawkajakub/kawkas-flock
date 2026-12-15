import { expect, test, tier } from 'claude-code/testing'
import type { On } from 'claude-code'

// The flock beneath savvy-progress in the chain (the tier holds for the whole file): savvy-progress answers
// /agents-info itself, so the flock's own command hook never runs.
tier('append')

const SAVVY_ABOVE = {
  name: 'savvy-progress',
  register: (on: On) => {
    on('command.run', { command: 'agents-info' }, async $ => {
      await $.ui.open({ id: 'savvy-agents', title: 'Agents' })
      return { text: 'opened' }
    })
    on('ui.render', { component: 'AbovePrompt' }, ($, e) => {
      const { Button } = $.ui.resolve(e)
      return <Button key="agents" label="×2" onPress={() => void $.ui.open({ id: 'savvy-agents', title: 'Agents' })} />
    })
  },
} as const

const BAND = { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 30, bodyColumns: 120, scroll: { offset: 0, bodyRows: 30 }, view: {} }

test('beneath savvy-progress: its agents pane opens for the person only', { plugins: [SAVVY_ABOVE] }, async ($, on) => {
  const opens: string[] = []
  on('ui.open', (_$, e) => {
    opens.push(e.id)
    return { value: { isPlaced: true } }
  })
  // The kit plays no typed command: this run is nobody's act, so the pane stays shut.
  await $.command.run({ command: 'agents-info', args: '' } as never)
  expect(opens).toEqual([])
  // A press is the person's act, and the engine marks a typed command's opening the same way.
  const ui = await $.ui.mount({ plugin: 'savvy-progress', surface: 'terminal', component: 'AbovePrompt', requestId: 'band', props: BAND as never })
  await ui.press({ key: 'agents' })
  expect(opens).toEqual(['savvy-agents'])
  await ui.unmount()
})
