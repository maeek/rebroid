import { machineTypeTargets, type WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import { waitsInVain } from '@rebroid/core/automation/target-capabilities'
import { parseStepInput } from '../steps/shared/automation-step-utils'
import { worksThere } from '../steps/shared/workflow-machine-type'
import { visitSteps } from '../steps/tree/automation-step-tree'
import type { AutomationActionStepForm, AutomationStepForm } from './step-form'
import type { AutomationCommand } from '@/shared/contracts/automation'

export type UnsupportedUse = {
  uses: string
  /** Set when the step works, but waits for this state, which the type does not have. */
  state?: string
}

/** What keeps a step from working on a type of machine, or without one. Undefined when nothing does. */
export const unsupportedUseOf = (
  type: WorkflowMachineType | null,
  step: AutomationActionStepForm,
  command: AutomationCommand | undefined
): UnsupportedUse | undefined => {
  const { uses } = step
  // The server checks a step that this account does not know.
  if (!command) return undefined
  if (!worksThere(type, command.needs)) return { uses }
  if (type === null) return undefined
  const input = parseStepInput(step)
  return waitsInVain(machineTypeTargets[type], { uses, with: input }) ? { uses, state: String(input.state) } : undefined
}

/** What does not work once the workflow is for a type of machine, each once. A block on machines has a type of its own. */
export const unsupportedStepsFor = (
  type: WorkflowMachineType | null,
  steps: AutomationStepForm[],
  commands: readonly AutomationCommand[]
): UnsupportedUse[] => {
  const commandByUses = new Map(commands.map(command => [command.uses, command]))
  const found = new Map<string, UnsupportedUse>()
  visitSteps(steps, (step, _id, block) => {
    if (step.kind !== 'action' || block) return
    const use = unsupportedUseOf(type, step, commandByUses.get(step.uses))
    if (use) found.set(`${use.uses} ${use.state ?? ''}`, use)
  })
  return [...found.values()]
}
