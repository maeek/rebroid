import { describe, expect, it } from 'vitest'
import { defaultConditionStep, defaultStep } from '../../editor/builder-utils'
import { moveStepByOffset, otherStepIds } from './automation-step-tree'
import type { AutomationConditionStepForm } from '../../editor/step-form'

const conditionListId = (step: AutomationConditionStepForm, slot: 'then' | 'else') => `${step.clientKey}:${slot}`

describe('moveStepByOffset', () => {
  it('moves steps up and down within a nested block list', () => {
    const condition = defaultConditionStep(1)
    const first = condition.thenSteps[0]
    const second = defaultStep('debug.log', 2)
    const initial = [{ ...condition, thenSteps: [first, second] }]

    const movedDown = moveStepByOffset(initial, conditionListId(condition, 'then'), first.clientKey, 1)
    const conditionAfterMove = movedDown[0] as AutomationConditionStepForm

    expect(conditionAfterMove.thenSteps.map(step => step.clientKey)).toEqual([second.clientKey, first.clientKey])
  })
})

describe('otherStepIds', () => {
  it('lists the saved IDs of every other step, nested and generated ones included', () => {
    const first = { ...defaultStep('debug.log', 1), id: 'first' }
    const nested = { ...defaultStep('flow.wait', 1), id: 'nested' }
    const unnamed = { ...defaultStep('debug.log', 1), id: '' }
    const condition = { ...defaultConditionStep(2), id: 'branch', thenSteps: [nested] }

    const ids = otherStepIds([first, condition, unnamed], first.clientKey)

    expect(ids.size).toBe(3)
    expect(ids.has('branch') && ids.has('nested')).toBe(true)
    expect([...ids].some(id => id.endsWith('-3'))).toBe(true)
    expect(ids.has('first')).toBe(false)
  })
})
