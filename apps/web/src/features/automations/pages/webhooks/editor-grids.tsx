'use client'

import { createContext, use, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import { workflowTargetId, workflowTargetKey } from '@/shared/model/workflows/workflow-machine'
import { pagePath } from '@/shared/navigation/path'
import { TargetMachineLink } from '@/shared/ui/automation/workflow-machine'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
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

/** The host of a virtual machine, since two hosts can have machines with one name or UUID. */
const targetHost = (machines: MachineByTarget, { target }: WebhookListener) => {
  if (target.kind !== 'virtual-machine') return null
  const machine = machines.get(workflowTargetKey(target))
  return (machine?.kind === 'virtual-machine' && machine.hostName) || target.hostId
}

// The page reads its data again on live events. A cell written inside a grid is a new component each time, which would
// close the dialog that is open in it, so the cells with dialogs stand here and read what they show from the grid.
const ListenerActions = createContext<(listener: WebhookListener) => ReactNode>(() => null)

function ListenerActionsCell({ row: { original } }: { row: { original: WebhookListener } }) {
  return <div className='inline-flex flex-wrap items-center gap-1'>{use(ListenerActions)(original)}</div>
}

type OutcomeDetails = {
  machines: MachineByTarget
  workflowNames: ReadonlyMap<string, string>
  reviewBindings: (outcome: DeliveryOutcome) => ReactNode
}

const Outcomes = createContext<OutcomeDetails>({
  machines: new Map(),
  workflowNames: new Map(),
  reviewBindings: () => null
})

function OutcomesCell({ row: { original } }: { row: { original: WebhookDelivery } }) {
  const t = useTranslations('automationPages.webhooks')
  const statusLabel = useDeliveryStatusLabel()
  const outcomeReason = useOutcomeReason()
  const { machines, workflowNames, reviewBindings } = use(Outcomes)
  if (!original.outcomes.length) return <span className='text-foreground-muted'>{t('deliveries.noListeners')}</span>
  return (
    <ul className='grid gap-1'>
      {original.outcomes.map(outcome => {
        const target = outcomeTarget(outcome)
        const reason = outcomeReason(outcome)
        return (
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
                {target && (
                  <>
                    {' · '}
                    <TargetMachineLink
                      target={target}
                      machines={machines}
                    />
                  </>
                )}
              </span>
              {reason && <span className='text-xs text-foreground-muted wrap-anywhere'>{reason}</span>}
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
        )
      })}
    </ul>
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
        <ResourceLink href={pagePath('/automations/workflows/[id]', { id: row.original.workflowId })}>
          {getValue<string>()}
        </ResourceLink>
      )
    },
    {
      id: 'target',
      accessorFn: ({ target }) => machines.get(workflowTargetKey(target))?.name ?? workflowTargetId(target),
      header: t('listeners.target'),
      size: 200,
      meta: {
        label: t('listeners.target'),
        compactSlot: 'details',
        showCompactLabel: true,
        skeleton: { kind: 'text' }
      },
      cell: ({ row: { original } }) => {
        const host = targetHost(machines, original)
        return (
          <div className='grid min-w-0 justify-items-start'>
            <TargetMachineLink
              target={original.target}
              machines={machines}
              className='wrap-anywhere'
            />
            {host && <span className='text-xs text-foreground-muted wrap-anywhere'>{host}</span>}
          </div>
        )
      }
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
      cell: OutcomesCell
    }
  ]
  return (
    <Outcomes value={{ machines, workflowNames, reviewBindings }}>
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
    </Outcomes>
  )
}
