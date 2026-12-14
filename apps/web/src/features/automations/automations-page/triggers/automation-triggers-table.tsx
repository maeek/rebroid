'use client'

import { createContext, useContext, useMemo } from 'react'
import { IconEdit, IconLoader2, IconPlayerPlayFilled, IconTrash } from '@tabler/icons-react'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { MutationSwitch } from '@/components/ui/mutation-switch'
import { cn } from '@/lib/utils'
import { externalDeviceHref } from '@/shared/model/applications/external-device-links'
import { inventoryLabels } from '@/shared/model/applications/inventory-labels'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import { AutomationRunStatusBadge } from '@/shared/ui/automation/automation-run-status-badge'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { ResourceLink } from '@/shared/ui/resource-link'
import { ScheduleValue } from '@/shared/ui/schedule/schedule-value'
import { AutomationTagBadge } from '../shared/automation-tag-badge'
import { WorkflowRunResult } from '../shared/workflow-run-result'
import { getScheduleCron } from './automation-trigger-utils'
import type { ApplicationName } from '@/shared/contracts/application'
import type { AutomationOption, AutomationRun, AutomationTrigger } from '@/shared/contracts/automation'
import type { DataGridCellContext, DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import type { DataGridLoadMore } from '@/shared/ui/data-grid/data-grid-load-more'
import type { StateViewAction } from '@/shared/ui/state-view'
import type { AutomationTag } from '@rebroid/core/automation/definition'
import type { OnChangeFn, SortingState } from '@tanstack/react-table'
import styles from '@/shared/ui/data-grid/data-grid-table.module.css'

export function EmptySchedules({
  missingApps,
  missingWorkflows,
  canCreateApp
}: {
  missingApps: boolean
  missingWorkflows: boolean
  canCreateApp: boolean
}) {
  let action: StateViewAction | undefined
  if (missingWorkflows) action = { label: 'New workflow', href: '/automations/create' }
  else if (missingApps)
    action = canCreateApp
      ? { label: inventoryLabels.create, href: '/devices/new?kind=managed' }
      : { label: 'View devices', href: '/devices' }
  let description = 'Choose a workflow, a device and a time to run it.'
  if (missingApps && missingWorkflows) description = 'A schedule needs a workflow and a target device.'
  else if (missingWorkflows) description = 'Create a workflow before adding a schedule.'
  else if (missingApps) description = 'Choose a target you own to run the workflow on a schedule.'
  return (
    <DataGridEmptyState
      headingLevel={2}
      artwork='trigger'
      artworkSize='page'
      title='No schedules yet'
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
        aria-label={`${row.original.enabled ? 'Disable' : 'Enable'} ${row.original.name}`}
        onCheckedChange={enabled => void onToggleEnabled(row.original, enabled)}
      />
    </div>
  )
}

function TriggerTags({ tags }: { tags: AutomationTag[] }) {
  if (tags.length === 0) return null
  return (
    <div className='flex flex-wrap gap-1'>
      {tags.map(tag => (
        <AutomationTagBadge
          key={tag.name}
          tag={tag}
        />
      ))}
    </div>
  )
}

export function AutomationTriggersTable({
  applicationById,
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
  applicationById: Map<string, ApplicationName & { external?: boolean }>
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
  const columns = useMemo<DataGridColumnDef<AutomationTrigger>[]>(
    () => [
      {
        id: 'name',
        accessorFn: trigger => trigger.name,
        header: 'Name',
        size: 352,
        enableHiding: false,
        meta: { compactSlot: 'title', label: 'Name', skeleton: { kind: 'stacked' } },
        cell: ({ row }) => {
          const trigger = row.original
          const automation = automationById.get(trigger.automationId)
          return (
            <div className={`grid gap-1 ${styles.settingsStack}`}>
              <div className='flex flex-wrap items-center gap-2'>
                <button
                  type='button'
                  disabled={disabled}
                  onClick={() => onEdit(trigger)}
                  className={cn(
                    'text-left font-medium text-primary hover:underline',
                    'focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50',
                    styles.settingsTouchTarget
                  )}
                >
                  {trigger.name}
                </button>
              </div>
              <div className='grid gap-1'>
                {trigger.description ? (
                  <p className='line-clamp-2 text-xs text-foreground-muted'>{trigger.description}</p>
                ) : null}
                <ResourceLink
                  href={`/automations/${encodeURIComponent(trigger.automationId)}`}
                  className='truncate text-xs'
                >
                  {automation?.name ?? trigger.automationId}
                </ResourceLink>
                <TriggerTags tags={trigger.tags} />
              </div>
            </div>
          )
        }
      },
      {
        id: 'target',
        header: 'Target',
        size: 288,
        enableSorting: false,
        meta: { compactSlot: 'details', label: 'Target', skeleton: { kind: 'stacked', secondaryHeight: 'h-5' } },
        cell: ({ row }) => {
          const trigger = row.original
          const application = applicationById.get(trigger.targetDeviceId)
          return (
            <div className='grid gap-1 text-sm text-foreground-muted'>
              <ResourceLink
                href={
                  application?.external
                    ? externalDeviceHref(trigger.targetDeviceId)
                    : `/devices/${encodeURIComponent(trigger.targetDeviceId)}`
                }
                className='truncate'
              >
                {application?.name ?? trigger.targetDeviceId}
              </ResourceLink>
              <span className='truncate'>
                {application?.external
                  ? 'Verified attachment required'
                  : `${trigger.profileName ?? 'default'} / ${trigger.profileMode ?? 'persistent'}`}
              </span>
            </div>
          )
        }
      },
      {
        id: 'schedule',
        header: 'Schedule',
        size: 176,
        enableSorting: false,
        meta: { compactSlot: 'details', label: 'Schedule', skeleton: { kind: 'text', width: 'w-32' } },
        cell: ({ row }) => <ScheduleValue expression={getScheduleCron(row.original)} />
      },
      {
        id: 'nextRunAt',
        accessorFn: trigger => trigger.nextRunAt ?? '',
        header: 'Next run',
        size: 176,
        meta: { label: 'Next run', skeleton: { kind: 'text', width: 'w-32' } },
        cell: ({ row }) => (
          <DataGridTime
            value={row.original.enabled ? row.original.nextRunAt : null}
            emptyLabel='No run scheduled'
          />
        )
      },
      {
        id: 'lastRunAt',
        accessorFn: trigger => trigger.lastRunAt ?? '',
        header: 'Last run',
        size: 176,
        meta: { compactSlot: 'details', label: 'Last run', skeleton: { kind: 'stacked' } },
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
                Queueing…
              </span>
            )
          }
          if (receipt && trigger.lastRunId !== receipt.id && (trigger.lastRunAt ?? '') <= receipt.createdAt) {
            return (
              <div className='grid justify-items-start gap-1'>
                <span role='status'>
                  <AutomationRunStatusBadge
                    appearance='dot'
                    status={receipt.status}
                    runId={receipt.id}
                  />
                </span>
                <DataGridTime value={receipt.createdAt} />
                <ResourceLink
                  href={workflowTraceHref(receipt.automationId, receipt.id)}
                  className='text-sm'
                >
                  Open run
                </ResourceLink>
              </div>
            )
          }
          return (
            <WorkflowRunResult
              status={trigger.lastStatus}
              at={trigger.lastRunAt}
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
        header: 'Enabled',
        size: 128,
        meta: { compactSlot: 'control', label: 'Enabled', skeleton: { kind: 'text', width: 'w-12' } },
        cell: TriggerEnabledCell
      }
    ],
    [applicationById, automationById, disabled, onEdit, triggerRuns]
  )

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
                    Enable selected ({selectedIds.size})
                  </ContextMenuItem>
                  <ContextMenuItem
                    disabled={disabled}
                    onSelect={() => void onDisableSelected()}
                  >
                    Disable selected ({selectedIds.size})
                  </ContextMenuItem>
                  {onRunSelected ? (
                    <ContextMenuItem
                      disabled={disabled}
                      onSelect={() => void onRunSelected()}
                    >
                      <IconPlayerPlayFilled className='size-4' />
                      Run selected ({selectedIds.size})
                    </ContextMenuItem>
                  ) : null}
                  <ContextMenuItem
                    disabled={disabled}
                    className='text-danger focus:text-danger'
                    onSelect={onDeleteSelected}
                  >
                    <IconTrash className='size-4' />
                    Delete selected ({selectedIds.size})
                  </ContextMenuItem>
                </>
              ) : null}
              <ContextMenuItem
                disabled={disabled}
                onSelect={() => onEdit(row.original)}
              >
                <IconEdit className='size-4' />
                Edit
              </ContextMenuItem>
              {onRun ? (
                <ContextMenuItem
                  disabled={disabled || triggerRuns?.get(row.original.id) === null}
                  onSelect={() => void onRun(row.original)}
                >
                  <IconPlayerPlayFilled className='size-4' />
                  Run now
                </ContextMenuItem>
              ) : null}
              <ContextMenuItem
                disabled={disabled}
                className='text-danger focus:text-danger'
                onSelect={() => onDelete(row.original)}
              >
                <IconTrash className='size-4' />
                Delete
              </ContextMenuItem>
            </>
          )
        }}
      />
    </TriggerSwitchContext.Provider>
  )
}
