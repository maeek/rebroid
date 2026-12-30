'use client'

import { useCallback, useMemo, useRef, useState } from 'react'
import { IconEdit, IconPlayerPlayFilled, IconToggleLeft, IconToggleRight, IconTrash } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { useScheduledTasksControllerContext } from '@/features/settings/scheduled-tasks/scheduled-tasks-page/scheduled-tasks-context'
import { sortTasks } from '@/features/settings/scheduled-tasks/scheduled-tasks-page/scheduled-tasks-table-utils'
import { useFailureText } from '@/hooks/use-failure-text'
import { featurePresentations } from '@/shared/capabilities'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridFilterSelect, dataGridFilterChips } from '@/shared/ui/data-grid/data-grid-filter-select'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { reportBulkResults } from '@/shared/ui/data-grid/run-bulk-action'
import { useAddressFilters } from '@/shared/ui/data-grid/use-address-filters'
import { useAddressGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import { destructiveRunActionFor, groupByCapability } from './schedule-utils'
import { scheduledTaskColumns } from './scheduled-task-columns'
import type { ScheduledTask } from '@/shared/contracts/scheduled-task'
import type { SortingState } from '@tanstack/react-table'

const filterChoices = {
  feature: null,
  kind: ['predefined', 'custom'],
  state: ['enabled', 'paused'],
  result: ['never_run', 'success', 'failed']
} as const

export const ScheduledTasksTable = ({ loading = false }: { loading?: boolean }) => {
  const t = useTranslations('settingsScheduledTasks.table')
  const tFeatures = useTranslations('platformFeatures.names')
  const tColumns = useTranslations('settingsScheduledTasks.columns')
  const tLastRun = useTranslations('settingsScheduledTasks.lastRun')
  const tRow = useTranslations('settingsScheduledTasks.row')
  const failureText = useFailureText()
  const { actionByType, busyTaskId, deleteTask, deleteTasks, openEditForm, runNow, setTasksEnabled, tasks } =
    useScheduledTasksControllerContext()
  const [sorting, setSorting] = useState<SortingState>([{ id: 'name', desc: false }])
  const { filters, setFilters, resetFilters } = useAddressFilters(filterChoices)
  const { feature: featureFilter, kind: kindFilter, state: enabledFilter, result: statusFilter } = filters
  const bulkInFlight = useRef(false)
  const [bulkRunProgress, setBulkRunProgress] = useState<{ settled: number; total: number } | null>(null)
  const [bulkPending, setBulkPending] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<ScheduledTask[]>([])
  const [pendingRun, setPendingRun] = useState<ScheduledTask | null>(null)
  const actionLabel = useCallback(
    (task: ScheduledTask) => actionByType.get(task.actionType)?.label ?? task.actionType,
    [actionByType]
  )
  const capabilityOf = useCallback(
    (task: ScheduledTask) => actionByType.get(task.actionType)?.capability,
    [actionByType]
  )
  const featureLabel = useCallback(
    (task: ScheduledTask) => {
      const capability = capabilityOf(task)
      return capability ? tFeatures(featurePresentations[capability].name) : t('otherFeature')
    },
    [capabilityOf, t, tFeatures]
  )
  const featureOptions = [
    ...new Map(groupByCapability(tasks, capabilityOf).map(task => [capabilityOf(task) ?? 'other', featureLabel(task)]))
  ].map(([value, label]) => ({ value, label }))
  const candidates = useMemo(() => {
    return tasks.filter(task => {
      if (featureFilter !== 'all' && (capabilityOf(task) ?? 'other') !== featureFilter) return false
      if (kindFilter !== 'all' && task.kind !== kindFilter) return false
      if (enabledFilter === 'enabled' && !task.enabled) return false
      if (enabledFilter === 'paused' && task.enabled) return false
      if (statusFilter !== 'all' && task.lastStatus !== statusFilter) return false
      return true
    })
  }, [capabilityOf, enabledFilter, featureFilter, kindFilter, statusFilter, tasks])
  const {
    rows: filteredTasks,
    focusRow,
    search
  } = useAddressGridSearch(candidates, task => ({
    key: task.id,
    title: task.name,
    detail: `${featureLabel(task)} · ${actionLabel(task)}`,
    keywords: `${task.name} ${actionLabel(task)} ${featureLabel(task)} ${task.lastError ?? ''}`
  }))
  // Sorted here and not by the grid, which would also reorder the features.
  const sortedTasks = useMemo(
    () => groupByCapability(sortTasks(filteredTasks, sorting, actionLabel), capabilityOf),
    [actionLabel, capabilityOf, filteredTasks, sorting]
  )
  const { selectedIds, selected: selectedTasks, setSelectedIds, deselect } = useRowSelection(sortedTasks)
  const selectedTasksAreCustom = selectedTasks.every(task => task.kind === 'custom')
  const busy = bulkPending || busyTaskId !== null
  const pendingRunAction = pendingRun ? destructiveRunActionFor(pendingRun) : undefined
  const statusOptions = [
    { value: 'never_run', label: tLastRun('neverRun') },
    { value: 'success', label: tLastRun('success') },
    { value: 'failed', label: tLastRun('failed') }
  ]

  const runBatch = async (
    targets: ScheduledTask[],
    perform: (targets: ScheduledTask[]) => Promise<ReadonlySet<string>>
  ) => {
    if (bulkInFlight.current || busyTaskId !== null || !targets.length) return
    bulkInFlight.current = true
    setBulkPending(true)
    try {
      deselect(await perform(targets))
    } finally {
      bulkInFlight.current = false
      setBulkPending(false)
      setBulkRunProgress(null)
    }
  }

  // One request per task: a task can run for minutes, and the button counts the finished ones.
  const runSelected = () =>
    runBatch(selectedTasks, async targets => {
      const results: PromiseSettledResult<void>[] = []
      for (const task of targets) {
        setBulkRunProgress({ settled: results.length, total: targets.length })
        try {
          await runNow(task, true)
          results.push({ status: 'fulfilled', value: undefined })
        } catch (reason) {
          results.push({ status: 'rejected', reason })
        }
      }
      return reportBulkResults(failureText, targets, results, {
        successTitle: t('bulk.ranTitle'),
        failureTitle: t('bulk.runFailedTitle')
      })
    })

  const updateSelectedEnabled = (enabled: boolean) =>
    runBatch(selectedTasks, targets =>
      setTasksEnabled(targets, enabled, {
        successTitle: enabled ? t('bulk.enabledTitle') : t('bulk.disabledTitle'),
        failureTitle: t('bulk.updateFailedTitle')
      })
    )

  const confirmDelete = async () => {
    if (pendingDelete.length === 1) {
      await deleteTask(pendingDelete[0])
    } else {
      await runBatch(pendingDelete, targets =>
        deleteTasks(targets, { successTitle: t('bulk.deletedTitle'), failureTitle: t('bulk.deleteFailedTitle') })
      )
    }
    setPendingDelete([])
  }

  const requestRun = useCallback(
    (task: ScheduledTask) => {
      if (destructiveRunActionFor(task)) setPendingRun(task)
      else void runNow(task)
    },
    [runNow]
  )

  const columns = useMemo(
    () => scheduledTaskColumns({ actionLabel, openEditForm, requestRun, t: tColumns }),
    [actionLabel, openEditForm, requestRun, tColumns]
  )

  return (
    <>
      <div
        className='grid gap-3'
        data-testid={loading ? 'scheduler-grid-skeleton' : undefined}
      >
        {loading ? null : (
          <span
            role='status'
            aria-atomic='true'
            className='sr-only'
          >
            {bulkRunProgress ? t('runProgressStatus', bulkRunProgress) : ''}
          </span>
        )}
        <DataGridWorkspace
          search={{
            ...search,
            scope: 'scheduledTasks',
            placeholder: t('searchPlaceholder')
          }}
          filter={{
            title: t('filterTitle'),
            content: (
              <>
                <DataGridFilterSelect
                  label={t('feature')}
                  value={featureFilter}
                  onChange={feature => setFilters({ feature })}
                  allLabel={t('anyFeature')}
                  options={featureOptions}
                />
                <DataGridFilterSelect
                  label={t('kind')}
                  value={kindFilter}
                  onChange={kind => setFilters({ kind })}
                  allLabel={t('anyKind')}
                  options={[
                    { value: 'predefined', label: tRow('builtIn') },
                    { value: 'custom', label: tRow('custom') }
                  ]}
                />
                <DataGridFilterSelect
                  label={t('state')}
                  value={enabledFilter}
                  onChange={state => setFilters({ state })}
                  allLabel={t('anyState')}
                  options={[
                    { value: 'enabled', label: t('enabled') },
                    { value: 'paused', label: t('paused') }
                  ]}
                />
                <DataGridFilterSelect
                  label={t('lastResult')}
                  value={statusFilter}
                  onChange={result => setFilters({ result })}
                  allLabel={t('anyResult')}
                  options={statusOptions}
                />
              </>
            ),
            active: dataGridFilterChips([
              {
                id: 'feature',
                label: t('feature'),
                value: featureFilter,
                valueLabel:
                  featureOptions.find(option => option.value === featureFilter)?.label ??
                  (loading ? '…' : featureFilter),
                onClear: () => setFilters({ feature: 'all' })
              },
              {
                id: 'kind',
                label: t('kind'),
                value: kindFilter,
                valueLabel: kindFilter === 'predefined' ? tRow('builtIn') : tRow('custom'),
                onClear: () => setFilters({ kind: 'all' })
              },
              {
                id: 'enabled',
                label: t('state'),
                value: enabledFilter,
                valueLabel: enabledFilter === 'enabled' ? t('enabled') : t('paused'),
                onClear: () => setFilters({ state: 'all' })
              },
              {
                id: 'status',
                label: t('result'),
                value: statusFilter,
                valueLabel: statusOptions.find(option => option.value === statusFilter)?.label ?? statusFilter,
                onClear: () => setFilters({ result: 'all' })
              }
            ]),
            onReset: resetFilters
          }}
          selection={{
            count: selectedTasks.length,
            mode: bulkRunProgress !== null,
            bulkActions: [
              {
                id: 'run',
                icon: IconPlayerPlayFilled,
                label: t('run'),
                menuLabel: t('runSelected', { count: selectedTasks.length }),
                disabled: busy,
                pending: bulkRunProgress !== null,
                pendingLabel: bulkRunProgress ? t('runProgress', bulkRunProgress) : t('run'),
                onSelect: () => void runSelected()
              },
              {
                id: 'enable',
                icon: IconToggleRight,
                label: t('enable'),
                menuLabel: t('enableSelected', { count: selectedTasks.length }),
                disabled: busy,
                onSelect: () => void updateSelectedEnabled(true)
              },
              {
                id: 'disable',
                icon: IconToggleLeft,
                label: t('disable'),
                menuLabel: t('disableSelected', { count: selectedTasks.length }),
                disabled: busy,
                onSelect: () => void updateSelectedEnabled(false)
              },
              {
                id: 'delete',
                icon: IconTrash,
                label: t('delete'),
                menuLabel: t('deleteSelected', { count: selectedTasks.length }),
                tone: 'danger',
                disabled: busy || !selectedTasksAreCustom,
                onSelect: () => setPendingDelete(selectedTasks)
              }
            ]
          }}
          disabled={loading}
        >
          <DataGrid
            columns={columns}
            data={sortedTasks}
            virtualized={{
              fillPage: true,
              label: t('gridLabel'),
              resetKey: JSON.stringify([search.applied, featureFilter, kindFilter, enabledFilter, statusFilter])
            }}
            focusRow={focusRow}
            getRowId={task => task.id}
            getRowGroupLabel={featureLabel}
            sorting={sorting}
            onSortingChange={updater =>
              setSorting(current => (typeof updater === 'function' ? updater(current) : updater))
            }
            selection={{
              selectedIds,
              onSelectedIdsChange: setSelectedIds
            }}
            minWidth='78rem'
            loading={loading ? { rowCount: 5, selectable: true, rowMenu: true } : false}
            emptyState={
              <DataGridEmptyState
                artwork='workflow'
                artworkSize='page'
                title={t('emptyTitle')}
                description={t('emptyDescription')}
              />
            }
            rowContextMenu={row => (
              <>
                <ContextMenuItem onSelect={() => openEditForm(row.original)}>
                  <IconEdit className='size-4' />
                  {t('edit')}
                </ContextMenuItem>
                <ContextMenuItem
                  disabled={busy}
                  onSelect={() => requestRun(row.original)}
                >
                  <IconPlayerPlayFilled className='size-4' />
                  {t('runNow')}
                </ContextMenuItem>
                {row.original.kind === 'custom' ? (
                  <>
                    <ContextMenuSeparator />
                    <ContextMenuItem
                      variant='danger'
                      disabled={busy}
                      onSelect={() => setPendingDelete([row.original])}
                    >
                      <IconTrash className='size-4' />
                      {t('delete')}
                    </ContextMenuItem>
                  </>
                ) : null}
              </>
            )}
          />
        </DataGridWorkspace>
      </div>
      <ConfirmMutationDialog
        open={pendingRun !== null}
        title={pendingRun ? t('runTitle', { name: pendingRun.name }) : t('runTitleGeneric')}
        description={pendingRunAction ? t(`runConfirmation.${pendingRunAction}`) : undefined}
        confirmLabel={t('runNow')}
        tone='warning'
        onOpenChange={open => {
          if (!open) setPendingRun(null)
        }}
        onConfirm={() => {
          const task = pendingRun
          setPendingRun(null)
          if (task) void runNow(task)
        }}
      />
      <ConfirmMutationDialog
        open={pendingDelete.length > 0}
        title={
          pendingDelete.length === 1
            ? t('deleteTitleOne', { name: pendingDelete[0]?.name })
            : t('deleteTitleMany', { count: pendingDelete.length })
        }
        description={t('deleteDescription')}
        confirmLabel={t('deleteConfirm', { count: pendingDelete.length })}
        pendingLabel={t('deleting')}
        pending={busy}
        onOpenChange={open => {
          if (!open) setPendingDelete([])
        }}
        onConfirm={() => void confirmDelete()}
      />
    </>
  )
}
