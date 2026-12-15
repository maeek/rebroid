'use client'

import type { ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { ResourceLink } from '@/shared/ui/resource-link'
import { StateView } from '@/shared/ui/state-view'
import type { WebhookDelivery, WebhookListener } from '@/shared/contracts/webhooks'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

type DeliveryStatus = WebhookDelivery['outcomes'][number]['status']

/** @deprecated English only. Use `useDeliveryStatusLabel`. */
export const deliveryStatusLabels = {
  queued: 'Run queued',
  target_busy: 'Target busy',
  invalid_inputs: 'Invalid inputs',
  workflow_changed: 'Skipped because the workflow changed',
  unavailable: 'Unavailable'
} satisfies Record<DeliveryStatus, string>

/** What a delivery did for one listener, in the active language. */
export function useDeliveryStatusLabel() {
  const t = useTranslations('automationPages.webhooks.deliveryStatus')
  return (status: DeliveryStatus) => t(status)
}

export function WebhookListenersGrid({
  listeners,
  workflowNames,
  targetNames,
  actions,
  loading
}: {
  listeners: WebhookListener[]
  workflowNames: ReadonlyMap<string, string>
  targetNames: ReadonlyMap<string, string>
  actions: (listener: WebhookListener) => ReactNode
  loading: boolean
}) {
  const t = useTranslations('automationPages.webhooks')
  const columns: DataGridColumnDef<WebhookListener>[] = [
    {
      id: 'workflow',
      accessorFn: listener => workflowNames.get(listener.workflowId) ?? listener.workflowId,
      header: t('listeners.workflow'),
      size: 225,
      enableHiding: false,
      meta: { label: t('listeners.workflow'), compactSlot: 'title', skeleton: { kind: 'text' } },
      cell: ({ getValue, row }) => (
        <ResourceLink href={'/automations/' + encodeURIComponent(row.original.workflowId)}>
          {getValue<string>()}
        </ResourceLink>
      )
    },
    {
      id: 'target',
      accessorFn: listener => targetNames.get(listener.targetDeviceId) ?? listener.targetDeviceId,
      header: t('listeners.target'),
      size: 200,
      meta: {
        label: t('listeners.target'),
        compactSlot: 'details',
        showCompactLabel: true,
        skeleton: { kind: 'text' }
      },
      cell: ({ getValue }) => <span className='[overflow-wrap:anywhere]'>{getValue<string>()}</span>
    },
    {
      id: 'mappings',
      header: t('listeners.mappings'),
      size: 250,
      meta: {
        label: t('listeners.mappings'),
        compactSlot: 'details',
        showCompactLabel: true,
        skeleton: { kind: 'text' }
      },
      cell: ({ row: { original } }) => {
        const mappings = Object.entries(original.mappings)
        if (!mappings.length) return <span className='text-foreground-muted'>{t('listeners.noMappings')}</span>
        return (
          <ul className='grid gap-1'>
            {mappings.map(([key, path]) => (
              <li key={key}>
                <code className='break-all text-xs'>{`${key} ← ${path}`}</code>
              </li>
            ))}
          </ul>
        )
      }
    },
    {
      id: 'actions',
      header: t('listeners.actions'),
      size: 136,
      enableHiding: false,
      enableResizing: false,
      meta: { label: t('listeners.actions'), compactSlot: 'control', skeleton: { kind: 'text', width: 'w-12' } },
      cell: ({ row: { original } }) => <div className='inline-flex items-center gap-1'>{actions(original)}</div>
    }
  ]
  return (
    <DataGrid
      columns={columns}
      data={listeners}
      getRowId={listener => listener.id}
      virtualized={{ label: t('listeners.gridLabel') }}
      loading={loading ? { rowCount: 2 } : false}
      minWidth='44rem'
      emptyState={
        <StateView
          scope='section'
          kind='empty'
          artwork='workflow'
          title={t('listeners.emptyTitle')}
          description={t('listeners.emptyDescription')}
        />
      }
    />
  )
}

export function WebhookDeliveriesGrid({
  deliveries,
  targetNames,
  workflowNames,
  reviewBindings,
  loading
}: {
  targetNames?: ReadonlyMap<string, string>
  deliveries: WebhookDelivery[]
  reviewBindings: (outcome: WebhookDelivery['outcomes'][number]) => ReactNode
  workflowNames: ReadonlyMap<string, string>
  loading: boolean
}) {
  const t = useTranslations('automationPages.webhooks')
  const statusLabel = useDeliveryStatusLabel()
  const columns: DataGridColumnDef<WebhookDelivery>[] = [
    {
      accessorKey: 'createdAt',
      header: t('deliveries.received'),
      size: 185,
      enableHiding: false,
      meta: { label: t('deliveries.received'), compactSlot: 'title', skeleton: { kind: 'text' } },
      cell: ({ row: { original } }) => <DataGridTime value={original.createdAt} />
    },
    {
      accessorKey: 'id',
      header: t('deliveries.id'),
      size: 200,
      meta: { label: t('deliveries.id'), compactSlot: 'details', showCompactLabel: true, skeleton: { kind: 'text' } },
      cell: ({ row: { original } }) => (
        <code className='select-all break-all text-xs text-foreground-muted'>{original.id}</code>
      )
    },
    {
      id: 'outcomes',
      header: t('deliveries.outcomes'),
      size: 392,
      meta: {
        label: t('deliveries.outcomes'),
        compactSlot: 'details',
        showCompactLabel: true,
        skeleton: { kind: 'stacked' }
      },
      cell: ({ row: { original } }) =>
        original.outcomes.length ? (
          <ul className='grid gap-1'>
            {original.outcomes.map(outcome => (
              <li
                key={outcome.listenerId}
                className='flex min-w-0 items-center justify-between gap-2'
              >
                <div className='grid min-w-0'>
                  <span className='font-medium [overflow-wrap:anywhere]'>
                    {workflowNames.get(outcome.workflowId) ?? outcome.workflowId}
                  </span>
                  <span className='text-xs text-foreground-muted'>
                    {statusLabel(outcome.status)}
                    {outcome.targetDeviceId &&
                      ' · ' + (targetNames?.get(outcome.targetDeviceId) ?? outcome.targetDeviceId)}
                  </span>
                </div>
                {outcome.status === 'workflow_changed' && reviewBindings(outcome)}
                {outcome.runId && (
                  <ResourceLink
                    href={workflowTraceHref(outcome.workflowId, outcome.runId)}
                    className='inline-flex min-h-11 shrink-0 items-center'
                  >
                    {t('deliveries.openRun')}
                  </ResourceLink>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <span className='text-foreground-muted'>{t('deliveries.noListeners')}</span>
        )
    }
  ]
  return (
    <DataGrid
      columns={columns}
      data={deliveries}
      getRowId={delivery => delivery.id}
      virtualized={{ label: t('deliveries.gridLabel') }}
      loading={loading ? { rowCount: 2 } : false}
      minWidth='44rem'
      emptyState={
        <StateView
          scope='section'
          kind='empty'
          artwork='activity'
          title={t('deliveries.emptyTitle')}
          description={t('deliveries.emptyDescription')}
        />
      }
    />
  )
}
