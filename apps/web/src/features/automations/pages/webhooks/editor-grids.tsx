'use client'

import { createContext, use, type ReactNode } from 'react'
import { targetIdOf } from '@rebroid/core/automation/stored-target'
import { useTranslations } from 'next-intl'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import { workflowTargetKey } from '@/shared/model/workflows/workflow-machine'
import { pagePath } from '@/shared/navigation/path'
import { TargetMachineLink } from '@/shared/ui/automation/workflow-machine'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmpty, DataGridId, DataGridTags, DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { ResourceLink } from '@/shared/ui/resource-link'
import { StateView } from '@/shared/ui/state-view'
import { useSkipReasonText } from '../../automations-page/shared/workflow-run-result'
import type { WorkflowMachine } from '@/shared/contracts/automation'
import type { WebhookDelivery, WebhookListener } from '@/shared/contracts/webhooks'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

type DeliveryOutcome = WebhookDelivery['outcomes'][number]
type DeliveryStatus = DeliveryOutcome['status']

/** By `workflowTargetKey`: a UUID alone does not tell two hosts apart. */
type MachineByTarget = ReadonlyMap<string, WorkflowMachine>

/** The machine of a delivery. Only one that is not a device is kept with its kind. */
export const outcomeTarget = ({ target, targetDeviceId }: DeliveryOutcome) =>
  target ?? (targetDeviceId ? { kind: 'device' as const, id: targetDeviceId } : null)

/** What a delivery did for one listener, in the active language. */
export function useDeliveryStatusLabel() {
  const t = useTranslations('automationPages.webhooks.deliveryStatus')
  return (status: DeliveryStatus) => t(status)
}

/** Why a delivery started no run on the machine, in the active language. Null when nothing more is known. */
export function useOutcomeReason() {
  const reasonText = useSkipReasonText()
  return ({ status, reason }: DeliveryOutcome) => (status === 'unavailable' && reason ? reasonText(reason) : null)
}

// The page reads its data again on live events. A cell written inside a grid is a new component each time, which would
// close the dialog that is open in it, so the cells with dialogs stand here and read what they show from the grid.
const ListenerActions = createContext<(listener: WebhookListener) => ReactNode>(() => null)

function ListenerActionsCell({ row: { original } }: { row: { original: WebhookListener } }) {
  return <div className='inline-flex items-center gap-1'>{use(ListenerActions)(original)}</div>
}

/** A delivery takes one row for each listener, or one row when there was none. */
type DeliveryRow = { id: string; delivery: WebhookDelivery; outcome: DeliveryOutcome | null }

const deliveryRows = (deliveries: readonly WebhookDelivery[]): DeliveryRow[] =>
  deliveries.flatMap((delivery): DeliveryRow[] =>
    delivery.outcomes.length === 0
      ? [{ id: delivery.id, delivery, outcome: null }]
      : delivery.outcomes.map(outcome => ({ id: `${delivery.id}:${outcome.listenerId}`, delivery, outcome }))
  )

const DeliveryActions = createContext<(outcome: DeliveryOutcome) => ReactNode>(() => null)

function DeliveryActionsCell({ row: { original } }: { row: { original: DeliveryRow } }) {
  const t = useTranslations('automationPages.webhooks')
  const review = use(DeliveryActions)
  const { outcome } = original
  if (outcome?.status === 'workflow_changed') return review(outcome)
  return outcome?.runId ? (
    <ResourceLink
      href={workflowTraceHref(outcome.workflowId, outcome.runId)}
      className='truncate'
    >
      {t('deliveries.openRun')}
    </ResourceLink>
  ) : (
    <DataGridEmpty />
  )
}

export function WebhookListenersGrid({
  listeners,
  workflowNames,
  machines,
  actions,
  loading
}: {
  listeners: WebhookListener[]
  workflowNames: ReadonlyMap<string, string>
  machines: MachineByTarget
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
        <ResourceLink
          href={pagePath('/automations/workflows/[id]', { id: row.original.workflowId })}
          className='truncate'
        >
          {getValue<string>()}
        </ResourceLink>
      )
    },
    {
      id: 'target',
      accessorFn: ({ target }) => machines.get(workflowTargetKey(target))?.name ?? targetIdOf(target),
      header: t('listeners.target'),
      size: 200,
      meta: {
        label: t('listeners.target'),
        compactSlot: 'details',
        showCompactLabel: true,
        skeleton: { kind: 'text' }
      },
      cell: ({ row: { original } }) => (
        <TargetMachineLink
          target={original.target}
          machines={machines}
          className='truncate'
        />
      )
    },
    {
      id: 'mappings',
      header: t('listeners.mappings'),
      size: 200,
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
          <DataGridTags
            max={1}
            items={mappings.map(([key, path]) => {
              const label = `${key} ← ${path}`
              return { key, label, node: <code className='truncate text-xs'>{label}</code> }
            })}
          />
        )
      }
    },
    {
      id: 'actions',
      header: t('listeners.actions'),
      size: 232,
      enableHiding: false,
      enableResizing: false,
      meta: { label: t('listeners.actions'), compactSlot: 'control', skeleton: { kind: 'text', width: 'w-12' } },
      cell: ListenerActionsCell
    }
  ]
  return (
    <ListenerActions value={actions}>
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
    </ListenerActions>
  )
}

export function WebhookDeliveriesGrid({
  deliveries,
  machines,
  workflowNames,
  reviewBindings,
  loading
}: {
  machines: MachineByTarget
  deliveries: WebhookDelivery[]
  reviewBindings: (outcome: WebhookDelivery['outcomes'][number]) => ReactNode
  workflowNames: ReadonlyMap<string, string>
  loading: boolean
}) {
  const t = useTranslations('automationPages.webhooks')
  const statusLabel = useDeliveryStatusLabel()
  const outcomeReason = useOutcomeReason()
  const columns: DataGridColumnDef<DeliveryRow>[] = [
    {
      id: 'createdAt',
      accessorFn: ({ delivery }) => delivery.createdAt,
      header: t('deliveries.received'),
      size: 150,
      enableHiding: false,
      meta: { label: t('deliveries.received'), compactSlot: 'title', skeleton: { kind: 'text' } },
      cell: ({ row: { original } }) => <DataGridTime value={original.delivery.createdAt} />
    },
    {
      id: 'workflow',
      accessorFn: ({ outcome }) => (outcome ? (workflowNames.get(outcome.workflowId) ?? outcome.workflowId) : ''),
      header: t('deliveries.workflow'),
      size: 220,
      meta: { label: t('deliveries.workflow'), mobile: 'subtitle', skeleton: { kind: 'text' } },
      cell: ({ getValue, row: { original } }) =>
        original.outcome ? (
          <span className='truncate font-medium'>{getValue<string>()}</span>
        ) : (
          <span className='text-foreground-muted'>{t('deliveries.noListeners')}</span>
        )
    },
    {
      id: 'target',
      accessorFn: ({ outcome }) => {
        const target = outcome && outcomeTarget(outcome)
        return target ? (machines.get(workflowTargetKey(target))?.name ?? targetIdOf(target)) : ''
      },
      header: t('deliveries.target'),
      size: 180,
      meta: { label: t('deliveries.target'), mobile: 'subtitle', skeleton: { kind: 'text' } },
      cell: ({ row: { original } }) => {
        const target = original.outcome && outcomeTarget(original.outcome)
        return target ? (
          <TargetMachineLink
            target={target}
            machines={machines}
            className='truncate'
          />
        ) : (
          <DataGridEmpty />
        )
      }
    },
    {
      id: 'outcomes',
      header: t('deliveries.outcomes'),
      size: 220,
      meta: { label: t('deliveries.outcomes'), compactSlot: 'details', skeleton: { kind: 'text' } },
      cell: ({ row: { original } }) => {
        if (!original.outcome) return <DataGridEmpty />
        const reason = outcomeReason(original.outcome)
        return (
          <div className='grid'>
            <span className='truncate'>{statusLabel(original.outcome.status)}</span>
            {reason ? <span className='truncate text-xs text-foreground-muted'>{reason}</span> : null}
          </div>
        )
      }
    },
    {
      id: 'deliveryId',
      accessorFn: ({ delivery }) => delivery.id,
      header: t('deliveries.id'),
      size: 150,
      meta: { label: t('deliveries.id'), skeleton: { kind: 'text' } },
      cell: ({ row: { original } }) => <DataGridId value={original.delivery.id} />
    },
    {
      id: 'actions',
      header: t('deliveries.actions'),
      size: 170,
      enableHiding: false,
      meta: { label: t('deliveries.actions'), compactSlot: 'control', skeleton: { kind: 'text', width: 'w-12' } },
      cell: DeliveryActionsCell
    }
  ]
  return (
    <DeliveryActions value={reviewBindings}>
      <DataGrid
        columns={columns}
        data={deliveryRows(deliveries)}
        getRowId={({ id }) => id}
        virtualized={{ label: t('deliveries.gridLabel') }}
        loading={loading ? { rowCount: 2 } : false}
        minWidth='56rem'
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
    </DeliveryActions>
  )
}
