import { describe, expect, it } from 'vitest'
import {
  defaultConditionStep,
  defaultRefStep,
  defaultRepeatStep,
  defaultStep,
  defaultSwitchStep
} from '../../editor/builder-utils'
import {
  mapAutomationSteps,
  moveStepByOffset,
  otherStepIds,
  ROOT_STEP_LIST_ID,
  stepListById,
  updateStepList
} from './automation-step-tree'
import { nestedListsForStep } from './step-branches'
import type { AutomationConditionStepForm, AutomationStepForm } from '../../editor/step-form'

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
    const second = defaultStep('flow.wait', 2, 'second')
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
    const second = defaultStep('flow.wait', 2, 'second')
    const initial = [first, second]

    expect(moveStepByOffset(initial, ROOT_STEP_LIST_ID, first.clientKey, -1)).toBe(initial)
    expect(moveStepByOffset(initial, ROOT_STEP_LIST_ID, second.clientKey, 1)).toBe(initial)
    expect(moveStepByOffset(initial, 'other:list', first.clientKey, 1)).toBe(initial)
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

const leaf = (key: string) => defaultStep('debug.log', 1, key)

/** One step of every kind, with a step in each list it can hold. */
const everyKind = (): AutomationStepForm[] => [
  { ...defaultConditionStep(1, 'condition'), thenSteps: [leaf('in-then')], elseSteps: [leaf('in-else')] },
  {
    ...defaultSwitchStep(1, 'switch'),
    cases: [
      { clientKey: 'a', value: 'a', steps: [leaf('in-a')] },
      { clientKey: 'b', value: 'b', steps: [leaf('in-b')] }
    ],
    defaultSteps: [leaf('in-default')]
  },
  { ...defaultRepeatStep(1, 'repeat'), steps: [leaf('in-repeat')] },
  {
    ...leaf('action'),
    outcomes: {
      onSuccess: 'stop',
      onFailure: { steps: [{ ...defaultConditionStep(2, 'inner'), thenSteps: [leaf('in-inner')] }] }
    }
  },
  defaultRefStep('condition', 1, 'ref'),
  leaf('plain')
]

const everyList = [
  ['condition:then', 'in-then'],
  ['condition:else', 'in-else'],
  ['switch:case:a', 'in-a'],
  ['switch:case:b', 'in-b'],
  ['switch:default', 'in-default'],
  ['repeat:steps', 'in-repeat'],
  ['action:onFailure', 'inner'],
  ['inner:then', 'in-inner']
]

describe('the lists of every kind of step', () => {
  it('are named in workflow order', () => {
    expect(
      everyKind().map(step => nestedListsForStep(step).map(({ id, steps }) => [id, steps.map(item => item.clientKey)]))
    ).toEqual([
      [
        ['condition:then', ['in-then']],
        ['condition:else', ['in-else']]
      ],
      [
        ['switch:case:a', ['in-a']],
        ['switch:case:b', ['in-b']],
        ['switch:default', ['in-default']]
      ],
      [['repeat:steps', ['in-repeat']]],
      [['action:onFailure', ['inner']]],
      [],
      []
    ])
  })

  it.each(everyList)('changes only %s', (listId, key) => {
    const steps = everyKind()
    const added = leaf('added')
    const next = updateStepList(steps, listId, list => [...list, added])

    expect(stepListById(next, listId)?.map(step => step.clientKey)).toEqual([key, 'added'])
    expect(updateStepList(next, listId, list => list.filter(step => step !== added))).toEqual(steps)
    for (const [otherId] of everyList) {
      if (otherId === listId) continue
      const before = stepListById(steps, otherId) ?? []
      const after = stepListById(next, otherId) ?? []
      // The list around the changed one holds a step that changed with it.
      if (listId === 'inner:then' && otherId === 'action:onFailure') continue
      expect(after).toHaveLength(before.length)
      for (const [index, step] of before.entries()) if (step.kind === 'action') expect(after[index]).toBe(step)
    }
    expect(next.at(-2)).toBe(steps.at(-2))
    expect(next.at(-1)).toBe(steps.at(-1))
  })

  it('are all reached when every step is changed', () => {
    const seen: string[] = []
    const next = mapAutomationSteps(everyKind(), step => {
      seen.push(step.clientKey)
      return { ...step, id: `new-${step.clientKey}` }
    })
    expect(seen).toEqual([
      ...['condition', 'in-then', 'in-else', 'switch', 'in-a', 'in-b', 'in-default', 'repeat', 'in-repeat'],
      ...['action', 'inner', 'in-inner', 'ref', 'plain']
    ])
    for (const [listId, key] of everyList) expect(stepListById(next, listId)?.[0]).toMatchObject({ id: `new-${key}` })
    expect(next[3]).toMatchObject({ outcomes: { onSuccess: 'stop' } })
  })
})
