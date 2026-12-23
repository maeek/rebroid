import { useTranslations } from 'next-intl'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import { machinesByTarget } from '@/shared/model/workflows/workflow-machine'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { TargetMachineLink } from '@/shared/ui/automation/workflow-machine'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { ResourceLink } from '@/shared/ui/resource-link'
import { outcomeTarget, useDeliveryStatusLabel, useOutcomeReason } from '../../pages/webhooks/editor-grids'
import type { WorkflowStarts } from '../editor/types'
import type { WorkflowMachine } from '@/shared/contracts/automation'

/** The recent webhook deliveries of one workflow, above its runs. */
export function WorkflowDeliveries({
  workflowId,
  deliveries,
  machines,
  canRun
}: {
  workflowId: string
  deliveries: WorkflowStarts['deliveries']
  machines: readonly WorkflowMachine[]
  canRun: boolean
}) {
  const t = useTranslations('automationRuns.page')
  const statusLabel = useDeliveryStatusLabel()
  const outcomeReason = useOutcomeReason()
  const machineByTarget = machinesByTarget(machines)
  return (
    <details className='rounded-control border border-surface-border p-3'>
      <summary className='cursor-pointer font-medium'>{t('deliveries', { count: deliveries.length })}</summary>
      <ul className='mt-2 divide-y divide-surface-border'>
        {deliveries.map(delivery => (
          <li
            key={delivery.id}
            className='grid gap-1 py-2'
          >
            <div>
              <ResourceLink href={pagePath('/automations/webhooks/[id]', { id: delivery.endpointId })}>
                {delivery.endpointName}
              </ResourceLink>
              {' · '}
              <DateTimeValue
                compact
                value={delivery.createdAt}
              />
            </div>
            {delivery.outcomes.map(outcome => {
              const target = outcomeTarget(outcome)
              const reason = outcomeReason(outcome)
              return (
                <div
                  key={outcome.listenerId}
                  className='grid text-sm'
                >
                  <div className='flex flex-wrap gap-x-2'>
                    {outcome.runId ? (
                      <ResourceLink href={workflowTraceHref(workflowId, outcome.runId)}>
                        {t('deliveryRunQueued')}
                      </ResourceLink>
                    ) : (
                      <span>{t('deliveryNoRun', { status: statusLabel(outcome.status) })}</span>
                    )}
                    {target && (
                      <TargetMachineLink
                        target={target}
                        machines={machineByTarget}
                        className='wrap-anywhere'
                      />
                    )}
                    {outcome.status === 'workflow_changed' && canRun && (
                      <ResourceLink
                        href={withQuery(pagePath('/automations/workflows/[id]', { id: workflowId }), {
                          reviewListener: outcome.listenerId
                        })}
                      >
                        {t('reviewInputs')}
                      </ResourceLink>
                    )}
                  </div>
                  {reason && <span className='text-xs text-foreground-muted wrap-anywhere'>{reason}</span>}
                </div>
              )
            })}
          </li>
        ))}
      </ul>
    </details>
  )
}
