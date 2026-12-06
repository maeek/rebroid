'use client'

import type { ReactNode } from 'react'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { ResourceLink } from '@/shared/ui/resource-link'
import { StateView } from '@/shared/ui/state-view'
import type { WebhookDelivery, WebhookListener } from '@/shared/contracts/webhooks'
import type { ColumnDef } from '@tanstack/react-table'

export const deliveryStatusLabels = {
  queued: 'Run queued',
  target_busy: 'Target busy',
  invalid_inputs: 'Invalid inputs',
  workflow_changed: 'Skipped because the workflow changed',
  unavailable: 'Unavailable'
} satisfies Record<WebhookDelivery['outcomes'][number]['status'], string>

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
  const columns: ColumnDef<WebhookListener>[] = [
    {
      id: 'workflow',
      accessorFn: listener => workflowNames.get(listener.workflowId) ?? listener.workflowId,
      header: 'Workflow',
      size: 225,
      enableHiding: false,
      meta: { label: 'Workflow', compactSlot: 'title', skeleton: { kind: 'text' } },
      cell: ({ getValue, row }) => (
        <ResourceLink href={'/automations/' + encodeURIComponent(row.original.workflowId)}>
          {getValue<string>()}
        </ResourceLink>
      )
    },
    {
      id: 'target',
      accessorFn: listener => targetNames.get(listener.targetDeviceId) ?? listener.targetDeviceId,
      header: 'Target device',
      size: 200,
      meta: { label: 'Target device', compactSlot: 'details', showCompactLabel: true, skeleton: { kind: 'text' } },
      cell: ({ getValue }) => <span className='[overflow-wrap:anywhere]'>{getValue<string>()}</span>
    },
    {
      id: 'mappings',
      header: 'Input mappings',
      size: 250,
      meta: { label: 'Input mappings', compactSlot: 'details', showCompactLabel: true, skeleton: { kind: 'text' } },
      cell: ({ row: { original } }) => {
        const mappings = Object.entries(original.mappings)
        if (!mappings.length) return <span className='text-foreground-muted'>None</span>
        return (
          <ul className='grid gap-1'>
            {mappings.map(([key, path]) => (
              <li key={key}>
                <code className='break-all text-xs'>
                  {key} ← {path}
                </code>
              </li>
            ))}
          </ul>
        )
      }
    },
    {
      id: 'actions',
      header: 'Actions',
      size: 136,
      enableHiding: false,
      enableResizing: false,
      meta: { label: 'Actions', compactSlot: 'control', skeleton: { kind: 'text', width: 'w-12' } },
      cell: ({ row: { original } }) => <div className='inline-flex items-center gap-1'>{actions(original)}</div>
    }
  ]
  return (
    <DataGrid
      columns={columns}
      data={listeners}
      getRowId={listener => listener.id}
      virtualized={{ label: 'Webhook listeners' }}
      loading={loading ? { rowCount: 2 } : false}
      minWidth='44rem'
      emptyState={
        <StateView
          scope='section'
          kind='empty'
          artwork='workflow'
          title='No listeners yet'
          description='Listeners connect this endpoint to workflows and target devices.'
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
  const columns: ColumnDef<WebhookDelivery>[] = [
    {
      accessorKey: 'createdAt',
      header: 'Received',
      size: 185,
      enableHiding: false,
      meta: { label: 'Received', compactSlot: 'title', skeleton: { kind: 'text' } },
      cell: ({ row: { original } }) => (
        <DateTimeValue
          value={original.createdAt}
          compact
        />
      )
    },
    {
      accessorKey: 'id',
      header: 'Delivery ID',
      size: 200,
      meta: { label: 'Delivery ID', compactSlot: 'details', showCompactLabel: true, skeleton: { kind: 'text' } },
      cell: ({ row: { original } }) => (
        <code className='select-all break-all text-xs text-foreground-muted'>{original.id}</code>
      )
    },
    {
      id: 'outcomes',
      header: 'Listener outcomes',
      size: 392,
      meta: {
        label: 'Listener outcomes',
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
                    {deliveryStatusLabels[outcome.status]}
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
                    Open run
                  </ResourceLink>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <span className='text-foreground-muted'>No active listeners</span>
        )
    }
  ]
  return (
    <DataGrid
      columns={columns}
      data={deliveries}
      getRowId={delivery => delivery.id}
      virtualized={{ label: 'Webhook deliveries' }}
      loading={loading ? { rowCount: 2 } : false}
      minWidth='44rem'
      emptyState={
        <StateView
          scope='section'
          kind='empty'
          artwork='activity'
          title='No deliveries yet'
          description='Incoming events and their listener outcomes appear here.'
        />
      }
    />
  )
}
