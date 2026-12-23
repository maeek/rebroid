import { machineTypeTargets, type WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import { useTranslations } from 'next-intl'
import type { MissingMachines, WorkflowRunMachine } from '@/shared/contracts/automation'
import type { WorkflowTargetRef } from '@rebroid/core/automation/targets'

/** Says why the saved machine of a schedule or a webhook listener cannot run its workflow. Undefined when it can. */
export const useMachineIssue = () => {
  const t = useTranslations('automationTriggers.fields')
  const tField = useTranslations('automationWorkflows.targetField')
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
    if (machineTypeTargets[type] !== target.kind) return t('targetWrongType', { type })
    if (machine?.unowned) return tField('noOwner')
    if (machine || missing[type]) return undefined
    return t('targetMissing')
  }
}
