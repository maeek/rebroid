import { useTranslations } from 'next-intl'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import { ResourceLink } from '@/shared/ui/resource-link'
import type { AutomationRun } from '@/shared/contracts/automation'

/** Says that a step of another run started this one, and links there. */
export const ParentRun = ({ parent }: { parent: NonNullable<AutomationRun['parent']> }) => {
  const t = useTranslations('workflowLimits.run')
  return (
    <p className='text-sm'>
      {t.rich('startedByRun', {
        run: chunks => <ResourceLink href={workflowTraceHref(parent.automationId, parent.runId)}>{chunks}</ResourceLink>
      })}
    </p>
  )
}
