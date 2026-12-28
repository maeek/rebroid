import {
  defaultConditionStep,
  defaultRefStep,
  defaultRepeatStep,
  defaultStep,
  defaultSwitchStep
} from '../../editor/builder-utils'
import { workflowBlockChoices } from '../catalog/automation-action-picker'
import { visitStepScopes } from '../tree/automation-step-tree'
import type { AutomationStepForm } from '../../editor/step-form'
import type { AutomationCommand } from '@/shared/contracts/automation'

/** Gives a new step an ID no other step in the workflow uses. */
export const withUniqueStepId = <T extends AutomationStepForm>(step: T, rootSteps: AutomationStepForm[]): T => {
  const usedIds = new Set<string>()
  visitStepScopes(rootSteps, (_, id) => {
    usedIds.add(id)
  })
  let id = step.id
  let suffix = 2
  while (usedIds.has(id)) id = `${step.id}-${suffix++}`
  return { ...step, id }
}

/** Builds the step a picker choice names: a control block or an action. Null when the action is unknown. */
export const createStepForChoice = (
  choice: string,
  commands: readonly AutomationCommand[],
  rootSteps: AutomationStepForm[],
  index: number,
  /** For a Go back step: the step it returns to. */
  refTarget = ''
): AutomationStepForm | null => {
  if (choice === 'ref') return withUniqueStepId(defaultRefStep(refTarget, index), rootSteps)
  const kind = workflowBlockChoices.find(block => block === choice) ?? 'action'
  let step: AutomationStepForm
  switch (kind) {
    case 'condition':
      step = { ...defaultConditionStep(index), thenSteps: [] }
      break
    case 'switch':
      step = { ...defaultSwitchStep(index), cases: [] }
      break
    case 'repeat':
      step = { ...defaultRepeatStep(index), steps: [] }
      break
    case 'action': {
      const action = commands.find(command => command.uses === choice)
      if (!action) return null
      step = defaultStep(action, index)
      break
    }
  }
  return withUniqueStepId(step, rootSteps)
}
