import { machineTypeTargets, type WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import { parseStepInput } from '../steps/shared/automation-step-utils'
import { visitStepScopes } from '../steps/tree/automation-step-tree'
import type { AutomationStepForm } from './step-form'
import type { AutomationCommand } from '@/shared/contracts/automation'
import type { RefusedStep } from '@/shared/model/workflows/refused-step'

const refusedOn = (type: WorkflowMachineType, refused: readonly RefusedStep[]) =>
  refused.filter(({ kind }) => kind === machineTypeTargets[type])

/** The steps to choose from on a type of machine: without those that the account may only use on another type. */
export const permittedCommandsFor = (
  type: WorkflowMachineType,
  commands: AutomationCommand[],
  refused: readonly RefusedStep[]
) => {
  const names = new Set(refusedOn(type, refused).map(({ uses }) => uses))
  return commands.filter(({ uses }) => !names.has(uses))
}

/** The steps of a workflow that the account may not run on its type, each once, with what the AI agent is given. */
export const refusedStepsFor = (
  type: WorkflowMachineType,
  steps: AutomationStepForm[],
  refused: readonly RefusedStep[]
): RefusedStep[] => {
  const used = new Set<string>()
  visitStepScopes(steps, step => {
    if (step.kind !== 'action') return
    used.add(step.uses)
    if (step.uses !== 'ai.run') return
    const { capabilities } = parseStepInput(step)
    if (Array.isArray(capabilities)) capabilities.forEach(uses => used.add(String(uses).trim()))
  })
  return refusedOn(type, refused).filter(({ uses }) => used.has(uses))
}
