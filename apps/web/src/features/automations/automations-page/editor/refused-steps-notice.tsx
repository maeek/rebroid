import { useFormatter, useTranslations } from 'next-intl'
import { Notice } from '@/components/ui/notice'
import { useWorkflowStepLabel } from '@/i18n/catalog'
import { permissionName } from '@/i18n/named-failure-values'
import type { RefusedStep } from '@/shared/model/workflows/refused-step'

const maxNamedSteps = 5

/** Names the steps that the account may not run, and the permission that each one lacks. */
export function RefusedStepsNotice({ steps }: { steps: readonly RefusedStep[] }) {
  const tAll = useTranslations()
  const t = useTranslations('automationEditor.refusedSteps')
  const format = useFormatter()
  const stepLabel = useWorkflowStepLabel()
  const more = steps.length - maxNamedSteps
  return (
    <Notice
      tone='warning'
      title={t('title')}
      description={t('description')}
    >
      <ul className='grid gap-1'>
        {steps.slice(0, maxNamedSteps).map(({ uses, missing }) => (
          <li key={uses}>
            {t('step', {
              step: stepLabel(uses),
              permissions: format.list(missing.map(id => permissionName(tAll, id)))
            })}
          </li>
        ))}
        {more > 0 ? <li>{t('more', { count: more })}</li> : null}
      </ul>
    </Notice>
  )
}
