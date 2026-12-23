import { machineTypeTargets, worksOnType, type WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import { waitsInVain } from '@rebroid/core/automation/target-capabilities'
import { parseStepInput } from '../steps/shared/automation-step-utils'
import { visitStepScopes } from '../steps/tree/automation-step-tree'
import type { AutomationStepForm } from './builder-utils'
import type { AutomationCommand } from '@/shared/contracts/automation'

export type UnsupportedUse = {
  uses: string
  /** Set when the step works, but waits for this state, which the type does not have. */
  state?: string
}

/**
 * What does not work on a type of machine, each once: steps, and states that a step waits for. A step that this account
 * does not know is left out: the server checks it on save.
 */
export const unsupportedStepsFor = (
  type: WorkflowMachineType,
  steps: AutomationStepForm[],
  commands: readonly AutomationCommand[]
): UnsupportedUse[] => {
  const unsupported = new Set(commands.filter(({ needs }) => !worksOnType(type, needs)).map(({ uses }) => uses))
  const kind = machineTypeTargets[type]
  const found = new Map<string, UnsupportedUse>()
  visitStepScopes(steps, step => {
    if (step.kind !== 'action') return
    const { uses } = step
    if (unsupported.has(uses)) {
      found.set(uses, { uses })
      return
    }
    const input = parseStepInput(step)
    if (!waitsInVain(kind, { uses, with: input })) return
    const state = String(input.state)
    found.set(`${uses} ${state}`, { uses, state })
  })
  return [...found.values()]
}
