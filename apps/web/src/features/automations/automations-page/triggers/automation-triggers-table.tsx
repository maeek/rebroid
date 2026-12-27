'use client'

import { createContext, useContext, useMemo } from 'react'
import {
  IconEdit,
  IconLoader2,
  IconPlayerPlayFilled,
  IconSchema,
  IconToggleLeft,
  IconToggleRight,
  IconTrash
} from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { MutationSwitch } from '@/components/ui/mutation-switch'
import { cn } from '@/lib/utils'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import { workflowTargetKey } from '@/shared/model/workflows/workflow-machine'
import { pagePath } from '@/shared/navigation/path'
import { AutomationRunStatusBadge } from '@/shared/ui/automation/automation-run-status-badge'
import { TargetMachineLink } from '@/shared/ui/automation/workflow-machine'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { ResourceLink } from '@/shared/ui/resource-link'
import { ScheduleValue } from '@/shared/ui/schedule/schedule-value'
import { AutomationTags } from '../shared/automation-tag-badge'
import { WorkflowRunResult } from '../shared/workflow-run-result'
import { getScheduleCron } from './automation-trigger-utils'
import type { AutomationOption, AutomationRun, AutomationTrigger, WorkflowMachine } from '@/shared/contracts/automation'
import type { DataGridCellContext, DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import type { DataGridLoadMore } from '@/shared/ui/data-grid/data-grid-load-more'
import type { StateViewAction } from '@/shared/ui/state-view'
import type { OnChangeFn, SortingState } from '@tanstack/react-table'
import styles from '@/shared/ui/data-grid/data-grid-table.module.css'

export function EmptySchedules({
  missingMachines,
  missingWorkflows,
  containersOnly,
  canCreateApp
}: {
  missingMachines: boolean
  missingWorkflows: boolean
  /** Every workflow runs on containers, which are not on the Machines page. */
  containersOnly: boolean
  canCreateApp: boolean
}) {
  const t = useTranslations('automationTriggers.empty')
  let action: StateViewAction | undefined
  if (missingWorkflows) action = { label: t('newWorkflow'), href: pagePath('/automations/workflows/new') }
  else if (missingMachines && containersOnly)
    action = { label: t('viewContainers'), href: pagePath('/admin/docker/containers') }
  else if (missingMachines)
    action = canCreateApp
      ? { label: t('createDevice'), href: pagePath('/machines/new/android') }
      : { label: t('viewDevices'), href: pagePath('/machines') }
  let description = t('description')
  if (missingMachines && missingWorkflows) description = t('missingBoth')
  else if (missingWorkflows) description = t('missingWorkflow')
  else if (missingMachines) description = t('missingMachine')
  return (
    <DataGridEmptyState
      headingLevel={2}
      artwork='trigger'
      artworkSize='page'
      title={t('title')}
      description={description}
      actions={action ? [action] : undefined}
    />
  )
}

type TriggerSwitchActions = {
  busyId: string | null
  disabled: boolean
  toggleFeedback?: { pendingId: string | null; savedId: string | null }
  onToggleEnabled: (trigger: AutomationTrigger, enabled: boolean) => Promise<void>
}
const TriggerSwitchContext = createContext<TriggerSwitchActions | null>(null)
const TriggerEnabledCell = ({ row }: DataGridCellContext<AutomationTrigger, unknown>) => {
  const t = useTranslations('automationTriggers.table')
  const context = useContext(TriggerSwitchContext)
  if (!context) throw new Error('Trigger switches require their grid context.')
  const { busyId, disabled, toggleFeedback, onToggleEnabled } = context
  const busy = disabled || busyId === row.original.id
  return (
    <div className='flex items-center'>
      <MutationSwitch
        checked={row.original.enabled}
        pending={toggleFeedback?.pendingId === row.original.id}
        success={toggleFeedback?.savedId === row.original.id}
        disabled={busy}
        aria-label={
          row.original.enabled
            ? t('disableNamed', { name: row.original.name })
            : t('enableNamed', { name: row.original.name })
        }
        onCheckedChange={enabled => void onToggleEnabled(row.original, enabled)}
      />
    </div>
  )
}

export function AutomationTriggersTable({
  machineByTarget,
  automationById,
  busyId,
  disabled = false,
  loading = false,
  loadMore,
  selectedIds,
  sorting,
  triggers,
  triggerRuns,
  onDelete,
  onDeleteSelected,
  onDisableSelected,
  onEdit,
  onEnableSelected,
  onRun,
  onRunSelected,
  onSelectedIdsChange,
  onSortingChange,
  onToggleEnabled,
  toggleFeedback
}: {
  machineByTarget: ReadonlyMap<string, WorkflowMachine>
  automationById: Map<string, AutomationOption>
  busyId: string | null
  disabled?: boolean
  loading?: boolean
  /** On phones, later pages load as the list scrolls. */
  loadMore?: DataGridLoadMore
  selectedIds: Set<string>
  sorting: SortingState
  triggers: AutomationTrigger[]
  triggerRuns?: ReadonlyMap<string, AutomationRun | null>
  onDelete: (trigger: AutomationTrigger) => void
  onDeleteSelected: () => void
  onDisableSelected: () => Promise<void>
  onEdit: (trigger: AutomationTrigger) => void
  onEnableSelected: () => Promise<void>
  onRun?: (trigger: AutomationTrigger) => Promise<void>
  onRunSelected?: () => Promise<void>
  onSelectedIdsChange: (ids: Set<string>) => void
  onSortingChange: OnChangeFn<SortingState>
  toggleFeedback?: { pendingId: string | null; savedId: string | null }
  onToggleEnabled: (trigger: AutomationTrigger, enabled: boolean) => Promise<void>
}) {
  const t = useTranslations('automationTriggers.table')
  const columns = useMemo<DataGridColumnDef<AutomationTrigger>[]>(() => {
    /** The host of a virtual machine, that it is a container, or how a device is used. */
    const targetDetail = ({ target, profileName, profileMode }: AutomationTrigger) => {
      const machine = machineByTarget.get(workflowTargetKey(target))
      if (machine?.kind === 'virtual-machine') return machine.hostName ?? machine.hostId
      if (target.kind === 'virtual-machine') return target.hostId
      if (target.kind === 'container') return t('container')
      if (machine?.kind === 'external') return t('verifiedAttachmentRequired')
      return t('profile', { name: profileName ?? 'default', mode: profileMode ?? 'persistent' })
    }
    return [
      {
        id: 'name',
        accessorFn: trigger => trigger.name,
        header: t('columns.name'),
        size: 352,
        enableHiding: false,
        meta: { compactSlot: 'title', label: t('columns.name'), skeleton: { kind: 'stacked' } },
        cell: ({ row }) => {
          const trigger = row.original
          const automation = automationById.get(trigger.automationId)
          return (
            <div className={`grid gap-1 ${styles.settingsStack}`}>
              <button
                type='button'
                disabled={disabled}
                data-grid-hint={trigger.description ? `${trigger.name}\n${trigger.description}` : undefined}
                onClick={() => onEdit(trigger)}
                className={cn(
                  'justify-self-start truncate text-left font-medium text-primary hover:underline',
                  'focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50',
                  styles.settingsTouchTarget
                )}
              >
                {trigger.name}
              </button>
              <div className='flex items-center gap-2'>
                <ResourceLink
                  href={pagePath('/automations/workflows/[id]', { id: trigger.automationId })}
                  className='truncate text-xs'
                >
                  {automation?.name ?? trigger.automationId}
                </ResourceLink>
                <AutomationTags tags={trigger.tags} />
              </div>
            </div>
          )
        }
      },
      {
        id: 'target',
        header: t('columns.target'),
        size: 288,
        enableSorting: false,
        meta: {
          compactSlot: 'details',
          label: t('columns.target'),
          skeleton: { kind: 'stacked', secondaryHeight: 'h-5' }
        },
        cell: ({ row }) => {
          const trigger = row.original
          return (
            <div className='grid gap-1 text-sm text-foreground-muted'>
              <TargetMachineLink
                target={trigger.target}
                machines={machineByTarget}
                className='truncate'
              />
              <span className='truncate'>{targetDetail(trigger)}</span>
            </div>
          )
        }
      },
      {
        id: 'schedule',
        header: t('columns.schedule'),
        size: 176,
        enableSorting: false,
        meta: { compactSlot: 'details', label: t('columns.schedule'), skeleton: { kind: 'text', width: 'w-32' } },
        cell: ({ row }) => <ScheduleValue expression={getScheduleCron(row.original)} />
      },
      {
        id: 'nextRunAt',
        accessorFn: trigger => trigger.nextRunAt ?? '',
        header: t('columns.nextRun'),
        size: 176,
        meta: { label: t('columns.nextRun'), skeleton: { kind: 'text', width: 'w-32' } },
        cell: ({ row }) => (
          <DataGridTime
            value={row.original.enabled ? row.original.nextRunAt : null}
            emptyLabel={t('noRunScheduled')}
          />
        )
      },
      {
        id: 'lastRunAt',
        accessorFn: trigger => trigger.lastRunAt ?? '',
        header: t('columns.lastRun'),
        size: 176,
        meta: { compactSlot: 'details', label: t('columns.lastRun'), skeleton: { kind: 'stacked' } },
        cell: ({ row }) => {
          const trigger = row.original
          const receipt = triggerRuns?.get(trigger.id)
          if (receipt === null) {
            return (
              <span
                role='status'
                className='inline-flex items-center gap-1.5 text-sm text-foreground-muted'
              >
                <IconLoader2
                  aria-hidden
                  className='size-4 shrink-0 motion-safe:animate-spin'
                />
                {t('queueing')}
              </span>
            )
          }
          if (receipt && trigger.lastRunId !== receipt.id && (trigger.lastRunAt ?? '') <= receipt.createdAt) {
            return (
              <div className='grid gap-1'>
                <div className='flex items-center gap-2'>
                  <span
                    role='status'
                    className='shrink-0'
                  >
                    <AutomationRunStatusBadge
                      appearance='dot'
                      status={receipt.status}
                      runId={receipt.id}
                    />
                  </span>
                  <ResourceLink
                    href={workflowTraceHref(receipt.automationId, receipt.id)}
                    className='truncate text-sm'
                  >
                    {t('openRun')}
                  </ResourceLink>
                </div>
                <DataGridTime value={receipt.createdAt} />
              </div>
            )
          }
          return (
            <WorkflowRunResult
              status={trigger.lastStatus}
              at={trigger.lastRunAt}
              skippedAt={trigger.lastSkippedAt}
              error={trigger.lastError}
              workflowId={trigger.automationId}
              runId={trigger.lastRunId}
              linkRun
            />
          )
        }
      },
      {
        id: 'enabled',
        accessorFn: trigger => String(trigger.enabled),
        header: t('columns.enabled'),
        size: 128,
        meta: { compactSlot: 'control', label: t('columns.enabled'), skeleton: { kind: 'text', width: 'w-12' } },
        cell: TriggerEnabledCell
      }
    ]
  }, [machineByTarget, automationById, disabled, onEdit, t, triggerRuns])

  return (
    <TriggerSwitchContext.Provider value={{ busyId, disabled, toggleFeedback, onToggleEnabled }}>
      <DataGrid
        fillPage
        loading={loading}
        columns={columns}
        data={triggers}
        loadMore={loadMore}
        totalItems={triggers.length}
        pageIndex={0}
        pageSize={triggers.length || 20}
        getRowId={trigger => trigger.id}
        sorting={sorting}
        onSortingChange={onSortingChange}
        selection={{
          disabled,
          selectedIds,
          onSelectedIdsChange
        }}
        minWidth='72rem'
        rowContextMenu={row => {
          const hasBulkSelection = selectedIds.has(row.original.id) && selectedIds.size > 1
          return (
            <>
              {hasBulkSelection ? (
                <>
                  <ContextMenuItem
                    disabled={disabled}
                    onSelect={() => void onEnableSelected()}
                  >
                    {t('enableSelected', { count: selectedIds.size })}
                  </ContextMenuItem>
                  <ContextMenuItem
                    disabled={disabled}
                    onSelect={() => void onDisableSelected()}
                  >
                    {t('disableSelected', { count: selectedIds.size })}
                  </ContextMenuItem>
                  {onRunSelected ? (
                    <ContextMenuItem
                      disabled={disabled}
                      onSelect={() => void onRunSelected()}
                    >
                      <IconPlayerPlayFilled className='size-4' />
                      {t('runSelected', { count: selectedIds.size })}
                    </ContextMenuItem>
                  ) : null}
                  <ContextMenuItem
                    disabled={disabled}
                    variant='danger'
                    onSelect={onDeleteSelected}
                  >
                    <IconTrash className='size-4' />
                    {t('deleteSelected', { count: selectedIds.size })}
                  </ContextMenuItem>
                  <ContextMenuSeparator />
                </>
              ) : null}
              <ContextMenuItem
                disabled={disabled}
                onSelect={() => onEdit(row.original)}
              >
                <IconEdit className='size-4' />
                {t('edit')}
              </ContextMenuItem>
              {onRun ? (
                <ContextMenuItem
                  disabled={disabled || triggerRuns?.get(row.original.id) === null}
                  onSelect={() => void onRun(row.original)}
                >
                  <IconPlayerPlayFilled className='size-4' />
                  {t('runNow')}
                </ContextMenuItem>
              ) : null}
              <ContextMenuItem
                disabled={disabled || busyId === row.original.id}
                onSelect={() => void onToggleEnabled(row.original, !row.original.enabled)}
              >
                {row.original.enabled ? <IconToggleLeft className='size-4' /> : <IconToggleRight className='size-4' />}
                {t(row.original.enabled ? 'disable' : 'enable')}
              </ContextMenuItem>
              <ContextMenuItem asChild>
                <Link href={pagePath('/automations/workflows/[id]', { id: row.original.automationId })}>
                  <IconSchema className='size-4' />
                  {t('openWorkflow')}
                </Link>
              </ContextMenuItem>
              <ContextMenuSeparator />
              <ContextMenuItem
                disabled={disabled}
                variant='danger'
                onSelect={() => onDelete(row.original)}
              >
                <IconTrash className='size-4' />
                {t('delete')}
              </ContextMenuItem>
            </>
          )
        }}
      />
    </TriggerSwitchContext.Provider>
  )
}
