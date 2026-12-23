'use client'

import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { renameWebhookAction } from '@/server/orchestrator/automations/webhook-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { machinesByTarget } from '@/shared/model/workflows/workflow-machine'
import { pagePath } from '@/shared/navigation/path'
import { TargetMachineLink } from '@/shared/ui/automation/workflow-machine'
import { EditableTitle } from '@/shared/ui/page/editable-title'
import { PageBackLink, PageBreadcrumbRow } from '@/shared/ui/page/page-breadcrumbs'
import { PageHeadingRow } from '@/shared/ui/page/page-heading-row'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { PageTrail } from '@/shared/ui/page/page-trail'
import { WorkflowListRefresh } from '../../automations-page/shared/workflow-list-refresh'
import { DeliverySettings } from './delivery-settings'
import { WebhookDeliveriesGrid, WebhookListenersGrid } from './editor-grids'
import { RemoveListener } from './endpoint-actions'
import { WebhookListenerDialog } from './listener-dialog'
import { useWebhookStateLabel, useWebhookStatusTime, webhookState } from './webhook-status'
import type { ListenerMachines } from './listener-target'
import type { AutomationOption, WorkflowMachine } from '@/shared/contracts/automation'
import type { WebhookDelivery, WebhookEndpoint } from '@/shared/contracts/webhooks'

type WebhookEditorData = {
  endpoint: WebhookEndpoint
  workflows: AutomationOption[]
  /** The machines to choose from. */
  choices: ListenerMachines
  /** What the listeners and deliveries can name. */
  machines: WorkflowMachine[]
  deliveries: WebhookDelivery[]
  canRun: boolean
  enabled: boolean
}

function WebhookEditorLayout({ data }: { data?: WebhookEditorData }) {
  const t = useTranslations('automationPages')
  const stateLabel = useWebhookStateLabel()
  const router = useRouter()
  const { endpoint, workflows = [], machines = [], deliveries = [], canRun = false, enabled = false } = data ?? {}
  const name = endpoint?.name
  const now = useWebhookStatusTime(endpoint ? [endpoint] : [])
  const status = endpoint && webhookState(endpoint, now)
  const workflowNames = new Map(workflows.map(item => [item.id, item.name]))
  const machineByTarget = machinesByTarget(machines)
  const listenersById = new Map(endpoint?.listeners.map(listener => [listener.id, listener]))
  const onRename =
    endpoint && enabled
      ? async (value: string) => {
          unwrapActionResult(await renameWebhookAction(endpoint.id, value))
          router.refresh()
        }
      : undefined
  return (
    <StandardPage className='gap-2'>
      <header className='grid min-w-0 gap-3 px-(--page-inline-gutter) pt-(--page-header-top-inset) pb-4'>
        <PageBreadcrumbRow className='hidden sm:flex'>
          <PageTrail
            page='/automations/webhooks/[id]'
            resource={name}
          />
        </PageBreadcrumbRow>
        <PageHeadingRow
          className='flex-nowrap items-center sm:pt-4'
          titleClassName='gap-2.5'
        >
          <PageBackLink
            href={pagePath('/automations/webhooks')}
            label={t('webhooks.editor.back')}
            className='sm:hidden'
          />
          <h1 className='min-w-0 text-lg font-medium [overflow-wrap:anywhere] sm:text-3xl'>
            {name === undefined ? (
              <Skeleton className='h-9 w-40 max-w-full' />
            ) : (
              <EditableTitle
                title={name}
                label={t('webhooks.editor.name')}
                maxLength={100}
                onRename={onRename}
              />
            )}
          </h1>
          {endpoint ? (
            <Badge variant={status === 'enabled' ? 'success' : 'neutral'}>{status && stateLabel(status)}</Badge>
          ) : (
            <Skeleton className='h-5 w-16 shrink-0' />
          )}
        </PageHeadingRow>
      </header>
      <PageContent>
        <DeliverySettings
          endpoint={endpoint}
          disabled={!enabled}
        >
          <Section
            surface='plain'
            title={t('webhooks.editor.listeners')}
            actions={
              data ? (
                canRun && (
                  <WebhookListenerDialog
                    endpointId={data.endpoint.id}
                    workflows={workflows}
                    machines={data.choices}
                  />
                )
              ) : (
                <Skeleton className='h-9 w-24' />
              )
            }
          >
            <WebhookListenersGrid
              listeners={endpoint?.listeners ?? []}
              workflowNames={workflowNames}
              machines={machineByTarget}
              loading={!data}
              actions={listener =>
                data && (
                  <>
                    {canRun && (
                      <WebhookListenerDialog
                        review={listener.needsReview}
                        endpointId={data.endpoint.id}
                        listener={listener}
                        workflows={workflows}
                        machines={data.choices}
                      />
                    )}
                    <RemoveListener
                      compact
                      endpointId={data.endpoint.id}
                      listenerId={listener.id}
                      name={workflowNames.get(listener.workflowId) ?? listener.workflowId}
                    />
                  </>
                )
              }
            />
          </Section>
          <Section
            surface='plain'
            title={t('webhooks.editor.recentDeliveries')}
            actions={
              <WorkflowListRefresh
                label={t('webhooks.editor.refreshDeliveries')}
                version={data?.deliveries}
                variant='ghost'
                className='max-sm:size-11'
                disabled={!data}
              />
            }
          >
            <WebhookDeliveriesGrid
              deliveries={deliveries}
              machines={machineByTarget}
              reviewBindings={outcome => {
                const listener = listenersById.get(outcome.listenerId)
                if (!listener || listener.workflowId !== outcome.workflowId) {
                  return <span className='text-xs text-foreground-muted'>{t('webhooks.review.listenerRemoved')}</span>
                }
                if (!data || !enabled)
                  return <span className='text-xs text-foreground-muted'>{t('webhooks.review.workflowsDisabled')}</span>
                if (!canRun)
                  return <span className='text-xs text-foreground-muted'>{t('webhooks.review.runPermission')}</span>
                const workflow = workflows.find(item => item.id === listener.workflowId)
                if (workflow?.inputRevision === undefined)
                  return <span className='text-xs text-foreground-muted'>{t('webhooks.review.unavailable')}</span>
                if (
                  (listener.startPolicy === 'start-if-needed' && !data.choices.canStart) ||
                  (listener.profileMode && !data.choices.canSwitchProfile)
                ) {
                  return <span className='text-xs text-foreground-muted'>{t('webhooks.review.devicePermission')}</span>
                }
                return (
                  <div className='grid justify-items-end'>
                    <span className='text-xs text-foreground-muted'>
                      <TargetMachineLink
                        target={listener.target}
                        machines={machineByTarget}
                      />
                    </span>
                    <WebhookListenerDialog
                      review
                      endpointId={data.endpoint.id}
                      listener={listener}
                      workflows={workflows}
                      machines={data.choices}
                    />
                  </div>
                )
              }}
              workflowNames={workflowNames}
              loading={!data}
            />
          </Section>
        </DeliverySettings>
      </PageContent>
    </StandardPage>
  )
}

export const WebhookEditorPage = (props: WebhookEditorData) => <WebhookEditorLayout data={props} />
export const WebhookEditorPageSkeleton = () => <WebhookEditorLayout />
