'use client'

import { useMemo, type ReactNode } from 'react'
import { parseAutomationGridSort } from '@rebroid/core/automation/grid-sort'
import { usePathname, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Section } from '@/components/ui/section'
import { afterClosingBackEntry } from '@/lib/navigation/back-layers'
import { useFormatters } from '@/lib/use-formatters'
import { workflowTraceHref } from '@/shared/model/workflow-trace-href'
import {
  filteredTarget,
  machineFilter,
  machinesByTarget,
  workflowMachineKey,
  workflowMachineLookup,
  workflowTargetKey
} from '@/shared/model/workflows/workflow-machine'
import { pagePath, withQuery } from '@/shared/navigation/path'
import { AutomationRunStatusBadge } from '@/shared/ui/automation/automation-run-status-badge'
import { RunMachineLink } from '@/shared/ui/automation/workflow-machine'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmpty, DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridFilterSelect, dataGridFilterChips } from '@/shared/ui/data-grid/data-grid-filter-select'
import { DataGridWorkspace, type DataGridPageLayout } from '@/shared/ui/data-grid/data-grid-workspace'
import { useResourceGridController } from '@/shared/ui/data-grid/use-resource-grid-controller'
import { ResourceLink } from '@/shared/ui/resource-link'
import { WorkflowListRefresh } from '../shared/workflow-list-refresh'
import { useRunHistoryPages } from './use-run-history-pages'
import type {
  AutomationRunHistoryRow,
  AutomationRunStatus,
  AutomationRunTrigger,
  WorkflowMachine,
  WorkflowRunHistoryQuery
} from '@/shared/contracts/automation'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import type { Route } from 'next'
import styles from '@/shared/ui/data-grid/data-grid-table.module.css'

const runStatuses = ['queued', 'running', 'success', 'failed', 'canceled'] as const
const runTriggers = ['manual', 'schedule', 'webhook', 'api'] as const

const durationMs = (run: AutomationRunHistoryRow) => {
  if (!run.startedAt || !run.completedAt) return null
  const value = new Date(run.completedAt).getTime() - new Date(run.startedAt).getTime()
  return Number.isFinite(value) && value >= 0 ? value : null
}

type HistoryTranslator = ReturnType<typeof useTranslations<'automationRuns.history'>>

/** The trigger of a run, or the draft label when it tested unsaved editor changes. */
const triggerLabel = (t: HistoryTranslator, run: { trigger: string; draft?: boolean }) =>
  run.draft ? t('draftTrigger') : t('trigger', { trigger: run.trigger })

/** How the run used its machine, under the machine's name. */
const targetDetails: Record<
  AutomationRunHistoryRow['targetKind'],
  (t: HistoryTranslator, run: AutomationRunHistoryRow) => string
> = {
  managed: (t, run) =>
    t('profile', { name: run.targetProfileName ?? 'default', mode: run.targetProfileMode ?? 'persistent' }),
  external: t => t('externalAdb'),
  'virtual-machine': t => t('virtualMachine'),
  'container-workspace': t => t('containerWorkspace'),
  container: t => t('container')
}

const stepProgressLabel = (t: HistoryTranslator, run: AutomationRunHistoryRow) => {
  const { failedSteps: failed, completedSteps: completed } = run
  if (failed > 0) return t('stepsCompletedFailed', { completed, failed })

  return t('stepsCompleted', { completed })
}

export function AutomationTracesSection({
  renderPage,
  emptyState,
  applications,
  runs,
  workflowId,
  workflowNames,
  total = runs.length,
  nextCursor,
  gridQuery = {},
  loading = false
}: {
  renderPage?: DataGridPageLayout
  emptyState?: ReactNode
  loading?: boolean
  applications: WorkflowMachine[]
  runs: AutomationRunHistoryRow[]
  total?: number
  nextCursor?: string | null
  gridQuery?: WorkflowRunHistoryQuery
  workflowNames?: Record<string, string>
  workflowId?: string
}) {
  const t = useTranslations('automationRuns.history')
  const format = useFormatters()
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
      // Later runs load by cursor as the list scrolls, so the address never names a page.
      params.delete('page')
      for (const key of ['pageSize', 'q', 'status', 'trigger', 'targetDeviceId', 'targetHostId', 'sort'] as const) {
        const value = query[key]
        if (value === undefined) params.delete(key)
        else params.set(key, String(value))
      }
      return withQuery(pathname as Route, params)
    }
  })
  const history = useRunHistoryPages({ firstPage: runs, nextCursor, total, workflowId, query: gridQuery })
  const { status: statusFilter = 'all', trigger: sourceFilter = 'all', targetDeviceId } = grid.query
  const machines = useMemo(() => workflowMachineLookup(applications), [applications])
  const target = filteredTarget(grid.query)
  const filteredMachine = target ? machinesByTarget(applications).get(workflowTargetKey(target)) : undefined
  const targetFilter = filteredMachine ? workflowMachineKey(filteredMachine) : (targetDeviceId ?? 'all')
  const applyFilters = (filters: Partial<WorkflowRunHistoryQuery>) =>
    afterClosingBackEntry(() => grid.pushGridParams({ ...filters, page: 1 }))
  const setStatusFilter = (value: string) =>
    applyFilters({ status: value === 'all' ? undefined : (value as AutomationRunStatus) })
  const setSourceFilter = (value: string) =>
    applyFilters({ trigger: value === 'all' ? undefined : (value as AutomationRunTrigger) })
  const setTargetFilter = (value: string) => applyFilters(machineFilter(machines.byKey.get(value)))
  const columns = useMemo<DataGridColumnDef<AutomationRunHistoryRow>[]>(
    () => [
      {
        id: 'startedAt',
        accessorFn: run => run.startedAt ?? run.createdAt,
        header: t('columns.run'),
        size: 220,
        enableHiding: false,
        meta: { compactSlot: 'title', label: t('columns.run'), skeleton: { kind: 'stacked' } },
        cell: ({ row: { original: run } }) => {
          const runLink = (
            <ResourceLink
              href={workflowTraceHref(workflowId ?? run.automationId, run.id)}
              className='truncate'
            >
              {t('runShort', { id: run.id.slice(0, 8) })}
            </ResourceLink>
          )
          return (
            <div className={`grid justify-items-start gap-1 ${styles.settingsStack}`}>
              {workflowNames ? (
                <ResourceLink
                  href={pagePath('/automations/workflows/[id]', { id: run.automationId })}
                  className='truncate'
                >
                  {workflowNames[run.automationId] ?? run.automationId}
                </ResourceLink>
              ) : (
                runLink
              )}
              <div className='flex items-center gap-2'>
                {workflowNames ? runLink : null}
                <DataGridTime value={run.startedAt ?? run.createdAt} />
              </div>
            </div>
          )
        }
      },
      {
        id: 'trigger',
        accessorFn: run => triggerLabel(t, run),
        header: t('columns.source'),
        size: 144,
        meta: { compactSlot: 'details', label: t('columns.source'), skeleton: { kind: 'text', width: 'w-24' } },
        cell: ({ row }) => <span className='text-sm text-foreground-muted'>{triggerLabel(t, row.original)}</span>
      },
      {
        id: 'target',
        accessorFn: run => machines.nameOf(run),
        header: t('columns.target'),
        size: 320,
        meta: {
          compactSlot: 'details',
          label: t('columns.target'),
          skeleton: { kind: 'stacked', secondaryHeight: 'h-5' }
        },
        cell: ({ row: { original: run } }) => (
          <div className='grid gap-1 text-sm'>
            <RunMachineLink
              run={run}
              machines={machines.byKey}
            />
            <span className='truncate text-foreground-muted'>{targetDetails[run.targetKind](t, run)}</span>
          </div>
        )
      },
      {
        id: 'steps',
        accessorFn: run => run.stepCount,
        header: t('columns.steps'),
        size: 160,
        meta: { label: t('columns.steps'), skeleton: { kind: 'text', width: 'w-24' } },
        cell: ({ row }) => <span className='text-sm text-foreground-muted'>{stepProgressLabel(t, row.original)}</span>
      },
      {
        id: 'duration',
        accessorFn: run => durationMs(run) ?? -1,
        header: t('columns.duration'),
        size: 112,
        meta: {
          compactSlot: 'details',
          label: t('columns.duration'),
          showCompactLabel: true,
          skeleton: { kind: 'text', width: 'w-20' }
        },
        cell: ({ row }) => {
          const value = durationMs(row.original)
          return value === null ? (
            <DataGridEmpty />
          ) : (
            <span className='text-sm text-foreground-muted'>{format.duration(value)}</span>
          )
        }
      },
      {
        id: 'status',
        accessorFn: run => run.status,
        header: t('columns.status'),
        size: 144,
        meta: { compactSlot: 'status', label: t('columns.status'), skeleton: { kind: 'badge' } },
        cell: ({ row }) => (
          <div className='grid gap-1'>
            <AutomationRunStatusBadge
              appearance='dot'
              status={row.original.status}
              runId={row.original.id}
            />
          </div>
        )
      }
    ],
    [format, machines, t, workflowId, workflowNames]
  )

  const workspace = (
    <DataGridWorkspace
      renderPage={renderPage}
      search={{
        applied: grid.query.q ?? '',
        value: grid.search,
        placeholder: t('searchPlaceholder'),
        scope: 'runHistory',
        items: () =>
          runs.map(run => ({
            key: run.id,
            title: t('runFull', { id: run.id }),
            detail: [workflowNames?.[run.automationId], machines.nameOf(run), t('status', { status: run.status })]
              .filter(Boolean)
              .join(' · '),
            href: workflowTraceHref(run.automationId, run.id)
          })),
        onChange: grid.setSearch,
        onSubmit: grid.onSearch
      }}
      filter={{
        content: (
          <>
            <DataGridFilterSelect
              label={t('filters.status')}
              value={statusFilter}
              onChange={setStatusFilter}
              allLabel={t('filters.anyStatus')}
              options={runStatuses.map(status => ({ value: status, label: t('status', { status }) }))}
            />
            <DataGridFilterSelect
              label={t('filters.source')}
              value={sourceFilter}
              onChange={setSourceFilter}
              allLabel={t('filters.anySource')}
              options={runTriggers.map(trigger => ({ value: trigger, label: t('trigger', { trigger }) }))}
            />
            <DataGridFilterSelect
              label={t('filters.target')}
              value={targetFilter}
              onChange={setTargetFilter}
              allLabel={t('filters.anyTarget')}
              options={applications.map(machine => ({ value: workflowMachineKey(machine), label: machine.name }))}
            />
          </>
        ),
        active: dataGridFilterChips([
          {
            id: 'status',
            label: t('filters.status'),
            value: statusFilter,
            valueLabel: t('status', { status: statusFilter }),
            onClear: () => setStatusFilter('all')
          },
          {
            id: 'source',
            label: t('filters.source'),
            value: sourceFilter,
            valueLabel: t('trigger', { trigger: sourceFilter }),
            onClear: () => setSourceFilter('all')
          },
          {
            id: 'target',
            label: t('filters.target'),
            value: targetFilter,
            valueLabel: filteredMachine?.name ?? targetFilter,
            onClear: () => setTargetFilter('all')
          }
        ]),
        onReset: () =>
          applyFilters({ status: undefined, trigger: undefined, targetDeviceId: undefined, targetHostId: undefined })
      }}
      refresh={
        renderPage && (
          <WorkflowListRefresh
            label={t('refresh')}
            version={runs}
            disabled={loading}
          />
        )
      }
      disabled={loading}
    >
      {emptyState ?? (
        <>
          <DataGrid
            fillPage
            loading={loading}
            columns={columns}
            data={history.rows}
            loadMore={history.loadMore}
            getRowId={run => run.id}
            sorting={grid.sorting}
            onSortingChange={grid.onSortingChange}
            minWidth='72rem'
            emptyState={
              <DataGridEmptyState
                artwork='activity'
                title={
                  gridQuery.q || gridQuery.trigger || gridQuery.targetDeviceId || gridQuery.status
                    ? t('emptyFilteredTitle')
                    : t('emptyTitle')
                }
                description={
                  gridQuery.q || gridQuery.trigger || gridQuery.targetDeviceId || gridQuery.status
                    ? t('emptyFilteredDescription')
                    : t('emptyDescription')
                }
              />
            }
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
      aria-label={t('sectionLabel')}
      description={t('sectionDescription')}
    >
      {workspace}
    </Section>
  )
}
