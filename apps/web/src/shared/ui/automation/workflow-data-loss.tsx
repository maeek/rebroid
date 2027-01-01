import { useFormatter, useTranslations } from 'next-intl'
import { useWorkflowStepLabel } from '@/i18n/catalog'
import type { WorkflowDataLoss } from '@rebroid/core/contracts/automations'

/** Of each step, so that one that deletes twenty images does not push the form away. */
const shownObjects = 5

/**
 * What a workflow can delete or overwrite, by name. Shown once, where a person decides that it runs: in the run dialog
 * and where a schedule, a webhook or a shortcut is set up.
 */
export const WorkflowDataLossList = ({
  losesData = [],
  unattended = false
}: {
  losesData?: readonly WorkflowDataLoss[]
  /** It runs later by itself, so nobody is asked then. */
  unattended?: boolean
}) => {
  const t = useTranslations('workflowLimits.dataLoss')
  const format = useFormatter()
  const stepLabel = useWorkflowStepLabel()
  if (losesData.length === 0) return null

  const objectOf = ({ object, machine }: WorkflowDataLoss) => object ?? (machine ? t('machine') : t('later'))
  const objectsOf = (uses: string) => {
    const objects = losesData.filter(loss => loss.uses === uses).map(objectOf)
    const more = objects.length - shownObjects
    return format.list(more > 1 ? [...objects.slice(0, shownObjects), t('more', { count: more })] : objects)
  }
  return (
    <section className='grid gap-1.5 text-sm'>
      <h3 className='font-medium'>{t(unattended ? 'unattended' : 'title')}</h3>
      <ul className='grid gap-1 text-foreground-muted'>
        {[...new Set(losesData.map(({ uses }) => uses))].map(uses => (
          <li
            key={uses}
            className='[overflow-wrap:anywhere]'
          >
            {t.rich('step', {
              step: stepLabel(uses),
              objects: objectsOf(uses),
              strong: chunks => <span className='text-foreground'>{chunks}</span>
            })}
          </li>
        ))}
      </ul>
    </section>
  )
}
