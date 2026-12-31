import { describe, expect, it } from 'vitest'
import { defaultStep } from '../../editor/builder-utils'
import { selectionAfterDelete } from './automation-step-selection'

describe('automation step selection helpers', () => {
  it('selects the nearest sibling after deleting a step', () => {
    const first = defaultStep('flow.wait', 1, 'first')
    const second = defaultStep('flow.wait', 2, 'second')
    const third = defaultStep('flow.wait', 3, 'third')

    expect(selectionAfterDelete([first, second, third], 1)).toBe('third')
    expect(selectionAfterDelete([first, second, third], 2)).toBe('second')
    expect(selectionAfterDelete([first], 0)).toBeNull()
  })
})
