'use client'

import { useMemo, type ReactNode } from 'react'
import { parseAutomationGridSort } from '@rebroid/automation-core/grid-sort'
import { usePathname, useSearchParams } from 'next/navigation'
import { Badge } from '@/components/ui/badge'
import { FormField } from '@/components/ui/form-field'
import { Section } from '@/components/ui/section'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { afterClosingBackEntry } from '@/lib/navigation/back-layers'
import { appResourceHref } from '@/shared/model/applications/app-resource-links'
import { externalDeviceHref } from '@/shared/model/applications/external-device-links'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridPagination } from '@/shared/ui/data-grid/data-grid-pagination'
import { DataGridWorkspace, type DataGridPageLayout } from '@/shared/ui/data-grid/data-grid-workspace'
import { useResourceGridController } from '@/shared/ui/data-grid/use-resource-grid-controller'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { ResourceLink } from '@/shared/ui/resource-link'
import { WorkflowListRefresh } from '../shared/workflow-list-refresh'
import type { ApplicationName } from '@/shared/contracts/application'
import type {
  AutomationRunHistoryRow,
  AutomationRunStatus,
  AutomationRunTrigger,
  WorkflowRunHistoryQuery
} from '@/shared/contracts/automation'
import type { ColumnDef } from '@tanstack/react-table'
import styles from '@/shared/ui/data-grid/data-grid-table.module.css'

const statusVariant = (status: AutomationRunStatus) =>
  status === 'failed' || status === 'canceled' ? 'danger' : status === 'success' ? 'success' : 'neutral'

const durationMs = (run: AutomationRunHistoryRow) => {
  if (!run.startedAt || !run.completedAt) return null
  const value = new Date(run.completedAt).getTime() - new Date(run.startedAt).getTime()
  return Number.isFinite(value) && value >= 0 ? value : null
}

const durationLabel = (run: AutomationRunHistoryRow) => {
  const value = durationMs(run)
  if (value === null) return '-'
  if (value < 1000) return `${value} ms`

  return `${(value / 1000).toFixed(1)} s`
}

const triggerLabel = (run: AutomationRunHistoryRow) => {
  if (run.trigger === 'manual') return 'Manual'
  if (run.trigger === 'schedule') return 'Schedule'
  return run.trigger
}

const stepProgressLabel = (run: AutomationRunHistoryRow) => {
  const { failedSteps: failed, completedSteps: completed } = run
  if (failed > 0) return `${completed} completed, ${failed} failed`

  return `${completed} completed`
}

export function AutomationTracesSection({
  renderPage,
  emptyState,
  applications,
  runs,
  workflowId,
  workflowNames,
  total = runs.length,
  gridQuery = {},
  loading = false
}: {
  renderPage?: DataGridPageLayout
  emptyState?: ReactNode
  loading?: boolean
  applications: ApplicationName[]
  runs: AutomationRunHistoryRow[]
  total?: number
  gridQuery?: WorkflowRunHistoryQuery
  workflowNames?: Record<string, string>
  workflowId?: string
}) {
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const pageSize = gridQuery.pageSize ?? 50
  const grid = useResourceGridController({
    items: runs,
    gridQuery,
    pageSize,
    parseSort: value => parseAutomationGridSort(value, 'runs'),
    buildHref: ({ gridQuery: query }) => {
      const params = new URLSearchParams(searchParams.toString())
      for (const key of ['page', 'pageSize', 'q', 'status', 'trigger', 'targetDeviceId', 'sort'] as const) {
        const value = query[key]
        if (value === undefined) params.delete(key)
        else params.set(key, String(value))
      }
      return `${pathname}?${params.toString()}`
    }
  })
  const {
    status: statusFilter = 'all',
    trigger: sourceFilter = 'all',
    targetDeviceId: targetFilter = 'all'
  } = grid.query
  const applyFilters = (filters: Partial<WorkflowRunHistoryQuery>) =>
    afterClosingBackEntry(() => grid.pushGridParams({ ...filters, page: 1 }))
  const setStatusFilter = (value: string) =>
    applyFilters({ status: value === 'all' ? undefined : (value as AutomationRunStatus) })
  const setSourceFilter = (value: string) =>
    applyFilters({ trigger: value === 'all' ? undefined : (value as AutomationRunTrigger) })
  const setTargetFilter = (value: string) => applyFilters({ targetDeviceId: value === 'all' ? undefined : value })
  const applicationById = useMemo(
    () => new Map(applications.map(application => [application.id, application])),
    [applications]
  )
  const columns = useMemo<ColumnDef<AutomationRunHistoryRow>[]>(
    () => [
      {
        id: 'startedAt',
        accessorFn: run => run.startedAt ?? run.createdAt,
        header: 'Run',
        size: 176,
        enableHiding: false,
        meta: { compactSlot: 'title', label: 'Run', skeleton: { kind: 'stacked' } },
        cell: ({ row }) => (
          <div className={`grid justify-items-start gap-1 ${styles.settingsStack}`}>
            {workflowNames && (
              <ResourceLink href={'/automations/' + encodeURIComponent(row.original.automationId)}>
                {workflowNames[row.original.automationId] ?? row.original.automationId}
              </ResourceLink>
            )}
            <ResourceLink href={workflowTraceHref(workflowId ?? row.original.automationId, row.original.id)}>
              Run {row.original.id.slice(0, 8)}
            </ResourceLink>
            <DateTimeValue
              value={row.original.startedAt ?? row.original.createdAt}
              compact
            />
          </div>
        )
      },
      {
        id: 'trigger',
        accessorFn: triggerLabel,
        header: 'Source',
        size: 144,
        meta: { compactSlot: 'details', label: 'Source', skeleton: { kind: 'text', width: 'w-24' } },
        cell: ({ row }) => <span className='text-sm text-foreground-muted'>{triggerLabel(row.original)}</span>
      },
      {
        id: 'target',
        accessorFn: run => applicationById.get(run.targetDeviceId)?.name ?? run.targetDeviceId,
        header: 'Target',
        size: 320,
        meta: { compactSlot: 'details', label: 'Target', skeleton: { kind: 'stacked', secondaryHeight: 'h-5' } },
        cell: ({ row }) => {
          const application = applicationById.get(row.original.targetDeviceId)
          return (
            <div className='grid gap-1 text-sm'>
              <ResourceLink
                href={
                  row.original.targetKind === 'external'
                    ? externalDeviceHref(row.original.targetDeviceId)
                    : appResourceHref(row.original.targetDeviceId)
                }
              >
                {application?.name ?? row.original.targetDeviceId}
              </ResourceLink>
              <span className='truncate text-foreground-muted'>
                {row.original.targetKind === 'external'
                  ? 'External ADB'
                  : `${row.original.targetProfileName ?? 'default'} / ${row.original.targetProfileMode ?? 'persistent'}`}
              </span>
            </div>
          )
        }
      },
      {
        id: 'steps',
        accessorFn: run => run.stepCount,
        header: 'Steps',
        size: 160,
        meta: { label: 'Steps', skeleton: { kind: 'text', width: 'w-24' } },
        cell: ({ row }) => <span className='text-sm text-foreground-muted'>{stepProgressLabel(row.original)}</span>
      },
      {
        id: 'duration',
        accessorFn: run => durationMs(run) ?? -1,
        header: 'Duration',
        size: 112,
        meta: {
          compactSlot: 'details',
          label: 'Duration',
          showCompactLabel: true,
          skeleton: { kind: 'text', width: 'w-20' }
        },
        cell: ({ row }) => <span className='text-sm text-foreground-muted'>{durationLabel(row.original)}</span>
      },
      {
        id: 'status',
        accessorFn: run => run.status,
        header: 'Status',
        size: 144,
        meta: { compactSlot: 'status', label: 'Status', skeleton: { kind: 'badge' } },
        cell: ({ row }) => (
          <div className='grid gap-1'>
            <Badge
              variant={statusVariant(row.original.status)}
              className='w-fit capitalize'
            >
              {row.original.status}
            </Badge>
          </div>
        )
      }
    ],
    [applicationById, workflowId, workflowNames]
  )

  const workspace = (
    <DataGridWorkspace
      renderPage={renderPage}
      appliedSearch={grid.query.q ?? ''}
      refresh={
        renderPage && (
          <WorkflowListRefresh
            label='Refresh runs'
            version={runs}
            disabled={loading}
          />
        )
      }
      disabled={loading}
      search={grid.search}
      searchPlaceholder='Search runs, targets, or errors'
      searchScopeLabel='Run history'
      searchItems={() =>
        runs.map(run => ({
          key: run.id,
          title: 'Run ' + run.id,
          detail: [
            workflowNames?.[run.automationId],
            applicationById.get(run.targetDeviceId)?.name ?? run.targetDeviceId,
            run.status
          ]
            .filter(Boolean)
            .join(' · '),
          href: workflowTraceHref(run.automationId, run.id)
        }))
      }
      onSearchChange={grid.setSearch}
      onSearch={grid.onSearch}
      filters={
        <>
          <FormField
            label='Status'
            layout='vertical'
          >
            <Select
              value={statusFilter}
              onValueChange={setStatusFilter}
            >
              <SelectTrigger className='w-full'>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value='all'>Any status</SelectItem>
                {['queued', 'running', 'success', 'failed', 'canceled'].map(value => (
                  <SelectItem
                    key={value}
                    value={value}
                  >
                    {value}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          <FormField
            label='Source'
            layout='vertical'
          >
            <Select
              value={sourceFilter}
              onValueChange={setSourceFilter}
            >
              <SelectTrigger className='w-full'>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value='all'>Any source</SelectItem>
                {['manual', 'schedule', 'webhook', 'api'].map(value => (
                  <SelectItem
                    key={value}
                    value={value}
                  >
                    {value}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          <FormField
            label='Target'
            layout='vertical'
          >
            <Select
              value={targetFilter}
              onValueChange={setTargetFilter}
            >
              <SelectTrigger className='w-full'>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value='all'>Any target</SelectItem>
                {applications.map(application => (
                  <SelectItem
                    key={application.id}
                    value={application.id}
                  >
                    {application.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
        </>
      }
      activeFilters={[
        ...(statusFilter !== 'all'
          ? [{ id: 'status', label: 'Status', value: statusFilter, onRemove: () => setStatusFilter('all') }]
          : []),
        ...(sourceFilter !== 'all'
          ? [{ id: 'source', label: 'Source', value: sourceFilter, onRemove: () => setSourceFilter('all') }]
          : []),
        ...(targetFilter !== 'all'
          ? [
              {
                id: 'target',
                label: 'Target',
                value: applicationById.get(targetFilter)?.name ?? targetFilter,
                onRemove: () => setTargetFilter('all')
              }
            ]
          : [])
      ]}
      onResetFilters={() => applyFilters({ status: undefined, trigger: undefined, targetDeviceId: undefined })}
    >
      {emptyState ?? (
        <>
          <DataGrid
            loading={loading}
            columns={columns}
            data={runs}
            totalItems={total}
            pageIndex={(gridQuery.page ?? 1) - 1}
            pageSize={pageSize}
            getRowId={run => run.id}
            sorting={grid.sorting}
            onSortingChange={grid.onSortingChange}
            minWidth='72rem'
            emptyState={
              <DataGridEmptyState
                artwork='activity'
                title={
                  gridQuery.q || gridQuery.trigger || gridQuery.targetDeviceId || gridQuery.status
                    ? 'No matching runs'
                    : 'No runs yet'
                }
                description={
                  gridQuery.q || gridQuery.trigger || gridQuery.targetDeviceId || gridQuery.status
                    ? 'Change your search or filters to find another run.'
                    : 'Run this workflow on a device to record its first execution.'
                }
              />
            }
          />
          <DataGridPagination
            loading={loading}
            itemLabels={{ singular: 'run', plural: 'runs' }}
            totalItems={total}
            pageIndex={(gridQuery.page ?? 1) - 1}
            pageSize={pageSize}
            onPageIndexChange={grid.onPageIndexChange}
            onPageSizeChange={grid.onPageSizeChange}
          />
        </>
      )}
    </DataGridWorkspace>
  )
  return renderPage ? (
    workspace
  ) : (
    <Section
      surface='plain'
      aria-label='Workflow executions'
      description='Select a run to inspect its steps and recorded events.'
    >
      {workspace}
    </Section>
  )
}
