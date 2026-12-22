import { useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { useWorkflowStepLabel } from '@/i18n/catalog'
import type { WorkflowMachineType } from '@rebroid/core/automation/machine-types'

const maxNamedSteps = 5

/** Names the steps that do not work on a type of machine. */
export function UnsupportedStepsNotice({
  type,
  steps,
  tone
}: {
  type: WorkflowMachineType
  /** What the steps use, each once. */
  steps: readonly string[]
  tone: 'danger' | 'warning'
}) {
  const t = useTranslations('automationEditor.unsupportedSteps')
  const stepLabel = useWorkflowStepLabel()
  return (
    <Notice
      tone={tone}
      title={t('title', { type })}
    >
      {t('steps', {
        steps: steps.slice(0, maxNamedSteps).map(stepLabel).join(', '),
        more: Math.max(0, steps.length - maxNamedSteps)
      })}
    </Notice>
  )
}
