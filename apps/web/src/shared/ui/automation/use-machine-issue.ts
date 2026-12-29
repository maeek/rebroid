import { machineTypeTargets, type WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import { useTranslations } from 'next-intl'
import { machineTypeWord } from '@/shared/model/workflows/workflow-machine'
import type { MissingMachines, WorkflowRunMachine } from '@/shared/contracts/automation'
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets'

/** Says why the saved machine of a schedule, a webhook listener or a shortcut cannot run its workflow. Undefined when it can. */
export const useMachineIssue = () => {
  const t = useTranslations('automationWorkflows.targetField')
  return ({
    type,
    target,
    machine,
    missing
  }: {
    type: WorkflowMachineType | undefined
    target: WorkflowTargetRef | null | undefined
    /** The machine that the target names, when it is among those of the account. */
    machine: WorkflowRunMachine | undefined
    missing: MissingMachines
  }) => {
    if (!type || !target) return undefined
    if (machineTypeTargets[type] !== target.kind) return t('wrongType', { type: machineTypeWord(type) })
    if (machine?.unowned) return t('noOwner')
    if (machine || missing[type]) return undefined
    return t('missing')
  }
}
