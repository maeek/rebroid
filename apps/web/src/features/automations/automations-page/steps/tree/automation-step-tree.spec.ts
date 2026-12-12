import { describe, expect, it } from 'vitest'
import { defaultConditionStep, defaultStep, type AutomationConditionStepForm } from '../../editor/builder-utils'
import { moveStepByOffset, otherStepIds, ROOT_STEP_LIST_ID } from './automation-step-tree'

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

  it('swaps root steps with their neighbour', () => {
    const first = defaultStep('debug.log', 1, 'first')
    const second = defaultStep('android.wait', 2, 'second')
    const third = defaultStep('android.viewerCommand', 3, 'third')
    const initial = [first, second, third]

    expect(moveStepByOffset(initial, ROOT_STEP_LIST_ID, first.clientKey, 1).map(step => step.clientKey)).toEqual([
      'second',
      'first',
      'third'
    ])
    expect(moveStepByOffset(initial, ROOT_STEP_LIST_ID, third.clientKey, -1).map(step => step.clientKey)).toEqual([
      'first',
      'third',
      'second'
    ])
  })

  it('keeps steps at either end of a list, and steps named with the wrong list, where they are', () => {
    const first = defaultStep('debug.log', 1, 'first')
    const second = defaultStep('android.wait', 2, 'second')
    const initial = [first, second]

    expect(moveStepByOffset(initial, ROOT_STEP_LIST_ID, first.clientKey, -1)).toBe(initial)
    expect(moveStepByOffset(initial, ROOT_STEP_LIST_ID, second.clientKey, 1)).toBe(initial)
    expect(moveStepByOffset(initial, 'other:list', first.clientKey, 1)).toBe(initial)
  })
})

describe('otherStepIds', () => {
  it('lists the saved IDs of every other step, nested and generated ones included', () => {
    const first = { ...defaultStep('debug.log', 1), id: 'first' }
    const nested = { ...defaultStep('android.wait', 1), id: 'nested' }
    const unnamed = { ...defaultStep('debug.log', 1), id: '' }
    const condition = { ...defaultConditionStep(2), id: 'branch', thenSteps: [nested] }

    const ids = otherStepIds([first, condition, unnamed], first.clientKey)

    expect(ids.size).toBe(3)
    expect(ids.has('branch') && ids.has('nested')).toBe(true)
    expect([...ids].some(id => id.endsWith('-3'))).toBe(true)
    expect(ids.has('first')).toBe(false)
  })
})
