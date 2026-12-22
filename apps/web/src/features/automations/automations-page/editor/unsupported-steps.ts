import { worksOnType, type WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import { visitStepScopes } from '../steps/tree/automation-step-tree'
import type { AutomationStepForm } from './builder-utils'
import type { AutomationCommand } from '@/shared/contracts/automation'

/**
 * The names of the steps that do not work on a type of machine, each once. A step that this account does not know is
 * left out: the server checks it on save.
 */
export const unsupportedStepsFor = (
  type: WorkflowMachineType,
  steps: AutomationStepForm[],
  commands: readonly AutomationCommand[]
): string[] => {
  const unsupported = new Set(commands.filter(({ needs }) => !worksOnType(type, needs)).map(({ uses }) => uses))
  const found = new Set<string>()
  visitStepScopes(steps, step => {
    if (step.kind === 'action' && unsupported.has(step.uses)) found.add(step.uses)
  })
  return [...found]
}
