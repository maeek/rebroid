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
})
