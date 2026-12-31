import { expect, it } from 'vitest'
import { visitStepScopes } from '../steps/tree/automation-step-tree'
import {
  buildDefinition,
  defaultConditionStep,
  defaultForm,
  defaultRepeatStep,
  defaultStep,
  defaultSwitchStep,
  definitionToForm
} from './builder-utils'
import type { AutomationStepForm } from './step-form'

it('keeps the keys of the steps in every kind of block when the YAML is read again', () => {
  const inside = (id: string) => [{ ...defaultStep('debug.log', 1, `key-${id}`), id }]
  const steps: AutomationStepForm[] = [
    { ...defaultConditionStep(1, 'key-condition'), thenSteps: inside('then'), elseSteps: inside('else') },
    {
      ...defaultSwitchStep(1, 'key-switch'),
      cases: [{ clientKey: 'case', value: 'a', steps: inside('case') }],
      defaultSteps: inside('default')
    },
    { ...defaultRepeatStep(1, 'key-repeat'), steps: inside('repeated') },
    { ...defaultStep('debug.log', 4, 'key-action'), outcomes: { onFailure: { steps: inside('failed') } } }
  ]
  const keys = (list: AutomationStepForm[]) => {
    const found: string[] = []
    visitStepScopes(list, step => void found.push(step.clientKey))
    return found
  }
  const read = definitionToForm(buildDefinition({ ...defaultForm(), steps }), null, steps)
  expect(keys(steps)).toHaveLength(10)
  expect(keys(read.steps)).toEqual(keys(steps))
})
