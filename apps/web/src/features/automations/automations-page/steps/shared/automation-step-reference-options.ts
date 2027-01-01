import { stepTitle } from './automation-step-utils'
import { visitStepValues } from './step-values'
import type { AutomationStepForm } from '../../editor/step-form'
import type { AutomationStepReferenceOption } from '../value-ref/automation-value-ref-constants'
import type { AutomationCommand } from '@/shared/contracts/automation'

export const collectStepReferenceOptions = (
  steps: AutomationStepForm[],
  excludeClientKey: string,
  commandByUses: ReadonlyMap<string, AutomationCommand>,
  title: (step: AutomationStepForm, command?: AutomationCommand) => string = stepTitle
) => {
  let options: AutomationStepReferenceOption[] = []
  visitStepValues(steps, commandByUses, (step, _id, { values }) => {
    if (step.clientKey !== excludeClientKey) return false
    options = Array.from(values, ([id, { step: item, outputs }]) => ({
      id,
      label: title(item, item.kind === 'action' ? commandByUses.get(item.uses) : undefined),
      uses: item.kind === 'action' ? item.uses : `flow.${item.kind}`,
      outputs: [...(outputs ?? [])]
    }))
    return true
  })
  return options
}
