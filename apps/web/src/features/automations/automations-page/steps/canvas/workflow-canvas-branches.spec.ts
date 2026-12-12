import { describe, expect, it } from 'vitest'
import { defaultConditionStep, defaultStep, defaultSwitchStep } from '../../editor/builder-utils'
import { withElseIf, withNewSwitchCase } from './workflow-canvas-branches'

describe('canvas branches', () => {
  it('adds an empty case to a switch', () => {
    const step = defaultSwitchStep(1)
    const next = withNewSwitchCase(step)
    expect(next.cases).toHaveLength(2)
    expect(next.cases[1]).toMatchObject({ value: '', steps: [] })
  })

  it('adds an else if that keeps what Otherwise did as its own fallback', () => {
    const fallback = defaultStep('debug.log', 2, 'fallback')
    const step = { ...defaultConditionStep(1), elseSteps: [fallback] }
    const { step: next, added } = withElseIf(step, [step])

    expect(next.elseSteps).toEqual([added])
    expect(added).toMatchObject({ kind: 'condition', thenSteps: [], elseSteps: [fallback] })
    expect(added.id).not.toBe(step.id)
  })
})
