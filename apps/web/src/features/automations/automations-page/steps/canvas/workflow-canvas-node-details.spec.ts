import { describe, expect, it } from 'vitest'
import { defaultStep } from '../../editor/builder-utils'
import { stepDetailRows } from './workflow-canvas-node-details'

const action = (input: Record<string, unknown>) => ({ ...defaultStep('debug.log'), withJson: JSON.stringify(input) })

describe('stepDetailRows', () => {
  it('shows simple settings, with milliseconds as seconds', () => {
    expect(stepDetailRows(action({ match: 'exact', timeoutMs: 10000 }))).toEqual([
      { label: 'Match', value: 'exact' },
      { label: 'Timeout', value: '10 s' }
    ])
  })

  it('leaves out objects, lists and what the summary already says', () => {
    const step = action({ start: { x: 0.5, y: 0.8 }, points: [1, 2], durationMs: 300, retries: 2 })
    expect(stepDetailRows(step, 'Swipe up · 0.3 s')).toEqual([{ label: 'Retries', value: '2' }])
  })

  it('names the settings it has a name for, and reads the others from their key', () => {
    const rows = stepDetailRows(action({ timeoutMs: 10000, newSetting: 'a' }), '', 2, {
      on: 'wł.',
      off: 'wył.',
      input: name => name,
      setting: key => (key === 'timeoutMs' ? 'Limit czasu' : undefined),
      seconds: value => `${value} s`
    })
    expect(rows.map(row => row.label)).toEqual(['Limit czasu', 'New setting'])
  })

  it('leaves out every setting when the summary says them all in words', () => {
    const step = {
      ...defaultStep('machine.waitForState'),
      withJson: JSON.stringify({ state: 'shut-off', timeoutMs: 60000 })
    }
    expect(stepDetailRows(step, 'Is shut off, up to 60 s')).toEqual([])
    // With a value from an input the summary only names the input, so the card keeps the rest.
    const bound = { ...step, withJson: JSON.stringify({ state: { $input: 'goal' }, timeoutMs: 60000 }) }
    expect(stepDetailRows(bound, 'Uses workflow input → goal')).toEqual([
      { label: 'State', value: 'input goal' },
      { label: 'Timeout', value: '60 s' }
    ])
  })
})
