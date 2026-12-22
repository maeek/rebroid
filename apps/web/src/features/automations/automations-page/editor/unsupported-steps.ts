import { visitAutomationSteps, type AutomationDefinition } from '@rebroid/core/automation/definition'
import { worksOnType, type WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import type { AutomationCommand } from '@/shared/contracts/automation'

/**
 * The names of the steps that do not work on a type of machine, each once. A step that this account does not know is
 * left out: the server checks it on save.
 */
export const unsupportedStepsFor = (
  type: WorkflowMachineType,
  definition: AutomationDefinition | null,
  commands: readonly AutomationCommand[]
): string[] => {
  if (!definition) return []
  const unsupported = new Set(commands.filter(({ needs }) => !worksOnType(type, needs)).map(({ uses }) => uses))
  const found = new Set<string>()
  visitAutomationSteps(definition.spec.steps, step => {
    if ('uses' in step && unsupported.has(step.uses)) found.add(step.uses)
  })
  return [...found]
}
