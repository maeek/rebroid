import { machineTypeTargets, type WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import { parseStepInput } from '../steps/shared/automation-step-utils'
import type { AutomationActionStepForm } from './step-form'
import type { RefusedStep } from '@/shared/model/workflows/refused-step'

/** The step, or a tool it gives the AI agent, that the account may not use on a type of machine. */
export const refusalsOf = (
  type: WorkflowMachineType | null,
  step: AutomationActionStepForm,
  refused: readonly RefusedStep[]
): RefusedStep[] => {
  if (type === null) return []
  const used = new Set([step.uses])
  if (step.uses === 'ai.run') {
    const { capabilities } = parseStepInput(step)
    if (Array.isArray(capabilities)) capabilities.forEach(uses => used.add(String(uses).trim()))
  }
  return refused.filter(({ uses, kind }) => kind === machineTypeTargets[type] && used.has(uses))
}
