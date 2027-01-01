import { useEffect, useMemo, useRef } from 'react'
import { machineTypeTargets, type WorkflowMachineType } from '@rebroid/core/automation/machine-types'
import { useTranslations } from 'next-intl'
import { toast } from '@/hooks/use-toast'
import { useWorkflowStepLabel } from '@/i18n/catalog'
import { useStepSummary, type StepSummary } from '../../actions/management/step-summary'
import { visitSteps } from '../../steps/tree/automation-step-tree'
import type { AutomationStepForm } from '../step-form'
import type { WorkflowCommand } from '@/shared/contracts/workflow-steps'
import type { WorkflowDataLoss } from '@rebroid/core/contracts/automations'

/** What is known before the run about what a step acts on. A value from another step is known only then. */
const nameOf = ({ object }: StepSummary) =>
  object && object.every(({ bound }) => !bound) ? object.map(({ text }) => text).join('') || undefined : undefined

/** Whether a step can lose data on a type of machine. Without a type, whether it can on any. */
export const canLoseData = (command: WorkflowCommand | undefined, type: WorkflowMachineType | null | undefined) => {
  if (!command) return false
  if (command.losesData) return true
  if (!type) return false
  return Boolean(command.on?.[machineTypeTargets[type]]?.losesData)
}

/** The steps of the open workflow that can lose data, each object once, as the server tells them once it is saved. */
const collectDataLoss = (
  steps: AutomationStepForm[],
  type: WorkflowMachineType | null,
  commandByUses: ReadonlyMap<string, WorkflowCommand>,
  summaryOf: ReturnType<typeof useStepSummary>
): WorkflowDataLoss[] => {
  const found = new Map<string, WorkflowDataLoss>()
  const add = (loss: WorkflowDataLoss) => found.set(JSON.stringify(loss), loss)
  visitSteps(steps, (step, _id, block) => {
    if (step.kind !== 'action') return
    const command = commandByUses.get(step.uses)
    if (!canLoseData(command, block ? block.machineType : type)) return
    const { uses } = step
    if (command?.management) {
      const object = nameOf(summaryOf(step, command))
      add({ uses, ...(object && { object }) })
    } else if (!block) add({ uses, machine: true })
    else if (!Array.isArray(block.on)) add({ uses })
    else for (const { label } of block.on) add({ uses, ...(label && { object: label }) })
  })
  return [...found.values()]
}

/**
 * What the open workflow can delete or overwrite. A step that joins a workflow which already runs by itself is told
 * once, because nobody is asked when it runs then.
 */
export const useDataLoss = ({
  steps,
  type,
  commandByUses,
  runsByItself
}: {
  steps: AutomationStepForm[]
  type: WorkflowMachineType | null
  commandByUses: ReadonlyMap<string, WorkflowCommand>
  runsByItself: boolean
}) => {
  const t = useTranslations('workflowEditorBlocks.dataLoss')
  const stepLabel = useWorkflowStepLabel()
  const summaryOf = useStepSummary()
  const losesData = useMemo(
    () => collectDataLoss(steps, type, commandByUses, summaryOf),
    [steps, type, commandByUses, summaryOf]
  )
  const told = useRef<Set<string> | null>(null)
  useEffect(() => {
    const uses = new Set(losesData.map(loss => loss.uses))
    const joined = told.current && [...uses].filter(item => !told.current?.has(item))
    told.current = new Set([...(told.current ?? []), ...uses])
    if (!runsByItself || !joined?.length) return
    toast({ title: t('joinedTitle', { step: stepLabel(joined[0]) }), description: t('joined') })
  }, [losesData, runsByItself, stepLabel, t])
  return losesData
}
