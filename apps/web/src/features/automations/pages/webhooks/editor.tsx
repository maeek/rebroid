'use client'

import { IconChevronLeft, IconRefresh } from '@tabler/icons-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { renameWebhookAction } from '@/server/orchestrator/automations/webhook-actions'
import { unwrapActionResult } from '@/shared/actions/action-result'
import { EditableTitle } from '@/shared/ui/page/editable-title'
import { PageBreadcrumbRow, PageBreadcrumbs, pageBackButtonClassName } from '@/shared/ui/page/page-breadcrumbs'
import { PageHeadingRow } from '@/shared/ui/page/page-heading-row'
import { PageContent, StandardPage } from '@/shared/ui/page/page-layout'
import { DeliverySettings } from './delivery-settings'
import { WebhookDeliveriesGrid, WebhookListenersGrid } from './editor-grids'
import { RemoveListener } from './endpoint-actions'
import { WebhookListenerDialog } from './listener-dialog'
import { useWebhookStatusTime, webhookStatus } from './webhook-status'
import type { TriggerApplication } from '../../automations-page/triggers/automation-trigger-resource-options'
import type { AutomationOption } from '@/shared/contracts/automation'
import type { WebhookDelivery, WebhookEndpoint } from '@/shared/contracts/webhooks'

type WebhookEditorData = {
  endpoint: WebhookEndpoint
  workflows: AutomationOption[]
  targets: TriggerApplication[]
  deliveries: WebhookDelivery[]
  canRun: boolean
  canStart: boolean
  canSwitchProfile: boolean
  enabled: boolean
}

function WebhookEditorLayout({ data }: { data?: WebhookEditorData }) {
  const router = useRouter()
  const {
    endpoint,
    workflows = [],
    targets = [],
    deliveries = [],
    canRun = false,
    canStart = false,
    canSwitchProfile = false,
    enabled = false
  } = data ?? {}
  const name = endpoint?.name
  const now = useWebhookStatusTime(endpoint ? [endpoint] : [])
  const status = endpoint && webhookStatus(endpoint, now)
  const workflowNames = new Map(workflows.map(item => [item.id, item.name]))
  const targetNames = new Map(targets.map(item => [item.id, item.name]))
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
          <PageBreadcrumbs
            items={[
              { label: 'Automations' },
              { label: 'Webhooks', href: '/automations/webhooks' },
              { label: name ?? 'Webhook' }
            ]}
          />
        </PageBreadcrumbRow>
        <PageHeadingRow
          className='flex-nowrap items-center sm:pt-4'
          titleClassName='gap-2.5'
        >
          <Button
            asChild
            size='icon-md'
            variant='ghost'
            className={`${pageBackButtonClassName} sm:hidden`}
          >
            <Link
              href='/automations/webhooks'
              aria-label='Back to webhooks'
              title='Back to webhooks'
            >
              <IconChevronLeft aria-hidden />
            </Link>
          </Button>
          <h1 className='min-w-0 text-lg font-medium [overflow-wrap:anywhere] sm:text-3xl'>
            {name === undefined ? (
              <Skeleton className='h-9 w-40 max-w-full' />
            ) : (
              <EditableTitle
                title={name}
                label='Webhook name'
                maxLength={100}
                onRename={onRename}
              />
            )}
          </h1>
          {endpoint ? (
            <Badge variant={status === 'Enabled' ? 'success' : 'neutral'}>{status}</Badge>
          ) : (
            <Skeleton className='h-5 w-16 shrink-0' />
          )}
        </PageHeadingRow>
      </header>
      <PageContent>
        <DeliverySettings
          endpoint={endpoint}
          disabled={!enabled}
        />
        <Section
          surface='plain'
          title='Listeners'
          actions={
            data ? (
              canRun && (
                <WebhookListenerDialog
                  endpointId={data.endpoint.id}
                  {...{ workflows, targets, canStart, canSwitchProfile }}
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
            targetNames={targetNames}
            loading={!data}
            actions={listener =>
              endpoint && (
                <>
                  {canRun && (
                    <WebhookListenerDialog
                      review={listener.needsReview}
                      endpointId={endpoint.id}
                      listener={listener}
                      {...{ workflows, targets, canStart, canSwitchProfile }}
                    />
                  )}
                  <RemoveListener
                    compact
                    endpointId={endpoint.id}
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
          title='Recent deliveries'
          actions={
            <Button
              type='button'
              variant='ghost'
              size='icon-md'
              className='max-sm:size-11'
              aria-label='Refresh deliveries'
              title='Refresh deliveries'
              disabled={!data}
              onClick={() => router.refresh()}
            >
              <IconRefresh aria-hidden />
            </Button>
          }
        >
          <WebhookDeliveriesGrid
            deliveries={deliveries}
            targetNames={targetNames}
            reviewBindings={outcome => {
              const listener = listenersById.get(outcome.listenerId)
              if (!listener || listener.workflowId !== outcome.workflowId) {
                return <span className='text-xs text-foreground-muted'>Listener removed</span>
              }
              if (!endpoint || !enabled)
                return <span className='text-xs text-foreground-muted'>Workflows are disabled</span>
              if (!canRun)
                return (
                  <span className='text-xs text-foreground-muted'>Run workflows permission required to review</span>
                )
              const workflow = workflows.find(item => item.id === listener.workflowId)
              const target = targets.find(item => item.id === listener.targetDeviceId)
              if (workflow?.inputRevision === undefined || !target)
                return <span className='text-xs text-foreground-muted'>Workflow or target unavailable</span>
              if (
                (listener.startPolicy === 'start-if-needed' && !canStart) ||
                (listener.profileMode && !canSwitchProfile)
              ) {
                return <span className='text-xs text-foreground-muted'>Device permissions required to review</span>
              }
              return (
                <div className='grid justify-items-end'>
                  <span className='text-xs text-foreground-muted'>{target.name}</span>
                  <WebhookListenerDialog
                    review
                    endpointId={endpoint.id}
                    listener={listener}
                    {...{ workflows, targets, canStart, canSwitchProfile }}
                  />
                </div>
              )
            }}
            workflowNames={workflowNames}
            loading={!data}
          />
        </Section>
      </PageContent>
    </StandardPage>
  )
}

export const WebhookEditorPage = (props: WebhookEditorData) => <WebhookEditorLayout data={props} />
export const WebhookEditorPageSkeleton = () => <WebhookEditorLayout />
