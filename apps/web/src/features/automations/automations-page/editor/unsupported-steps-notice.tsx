import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { useWorkflowStepLabel } from '@/i18n/catalog'
import { machineTypeWord } from '@/shared/model/workflows/workflow-machine'
import { stateKey } from '../actions/machine/awaited-state-labels'
import type { UnsupportedUse } from './unsupported-steps'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

const maxNamedSteps = 5

/** Names the steps that do not work on a type of machine, and the states that it does not have. */
export function UnsupportedStepsNotice({
  type,
  steps,
  tone
}: {
  /** Null for a workflow without a machine. */
  type: WorkflowMachineType | null
  steps: readonly UnsupportedUse[]
  tone: 'danger' | 'warning'
}) {
  const t = useTranslations('automationEditor.unsupportedSteps')
  const tState = useTranslations('automationActions.waitForState')
  const stepLabel = useWorkflowStepLabel()
  const stateLabel = (state: string) => {
    const key = stateKey(state)
    return key ? tState(key) : state
  }
  const named = steps.flatMap(({ uses, state }) => (state === undefined ? [stepLabel(uses)] : []))
  const awaited = steps.flatMap(({ uses, state }) =>
    state === undefined ? [] : [`${stepLabel(uses)}: ${stateLabel(state)}`]
  )
  const list = (labels: string[]) =>
    t('steps', { steps: labels.slice(0, maxNamedSteps).join(', '), more: Math.max(0, labels.length - maxNamedSteps) })
  return (
    <div className='grid gap-2'>
      {named.length > 0 ? (
        <Notice
          tone={tone}
          title={type === null ? t('needMachine') : t('title', { type: machineTypeWord(type) })}
        >
          {list(named)}
        </Notice>
      ) : null}
      {type !== null && awaited.length > 0 ? (
        <Notice
          tone={tone}
          title={t('statesTitle', { type: machineTypeWord(type), count: awaited.length })}
        >
          {list(awaited)}
        </Notice>
      ) : null}
    </div>
  )
}
