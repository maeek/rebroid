'use client'

import { useCallback, useMemo, useRef, useState } from 'react'
import { IconEdit, IconPlayerPlayFilled, IconTrash } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { MutationButton } from '@/components/ui/mutation-button'
import { useScheduledTasksControllerContext } from '@/features/settings/scheduled-tasks/scheduled-tasks-page/scheduled-tasks-context'
import { sortTasks } from '@/features/settings/scheduled-tasks/scheduled-tasks-page/scheduled-tasks-table-utils'
import { useFailureText } from '@/hooks/use-failure-text'
import { featurePresentations } from '@/shared/capabilities'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridFilterSelect, dataGridFilterChips } from '@/shared/ui/data-grid/data-grid-filter-select'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { reportBulkResults } from '@/shared/ui/data-grid/run-bulk-action'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import { destructiveRunActionFor, groupByCapability } from './schedule-utils'
import { scheduledTaskColumns } from './scheduled-task-columns'
import type { ScheduledTask } from '@/shared/contracts/scheduled-task'
import type { SortingState } from '@tanstack/react-table'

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
  const [searchDraft, setSearchDraft] = useState('')
  const [search, setSearch] = useState('')
  const [featureFilter, setFeatureFilter] = useState('all')
  const [kindFilter, setKindFilter] = useState('all')
  const [enabledFilter, setEnabledFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const { selectedIds, setSelectedIds, deselect } = useRowSelection(tasks)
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
    searchItems,
    focusRow
  } = useLocalGridSearch(
    candidates,
    search,
    task => ({
      key: task.id,
      title: task.name,
      detail: `${featureLabel(task)} · ${actionLabel(task)}`,
      keywords: `${task.name} ${actionLabel(task)} ${featureLabel(task)} ${task.lastError ?? ''}`
    }),
    () => {
      setSearch('')
      setSearchDraft('')
    }
  )
  const sortedTasks = useMemo(
    () => groupByCapability(sortTasks(filteredTasks, sorting, actionLabel), capabilityOf),
    [actionLabel, capabilityOf, filteredTasks, sorting]
  )
  const selectedTasks = sortedTasks.filter(task => selectedIds.has(task.id))
  const selectedTasksAreCustom = selectedTasks.every(task => task.kind === 'custom')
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
        <DataGridWorkspace
          search={{
            value: searchDraft,
            applied: search,
            scope: 'scheduledTasks',
            placeholder: t('searchPlaceholder'),
            items: searchItems,
            onChange: setSearchDraft,
            onSubmit: setSearch
          }}
          filter={{
            title: t('filterTitle'),
            content: (
              <>
                <DataGridFilterSelect
                  label={t('feature')}
                  value={featureFilter}
                  onChange={setFeatureFilter}
                  allLabel={t('anyFeature')}
                  options={featureOptions}
                />
                <DataGridFilterSelect
                  label={t('kind')}
                  value={kindFilter}
                  onChange={setKindFilter}
                  allLabel={t('anyKind')}
                  options={[
                    { value: 'predefined', label: tRow('builtIn') },
                    { value: 'custom', label: tRow('custom') }
                  ]}
                />
                <DataGridFilterSelect
                  label={t('state')}
                  value={enabledFilter}
                  onChange={setEnabledFilter}
                  allLabel={t('anyState')}
                  options={[
                    { value: 'enabled', label: t('enabled') },
                    { value: 'paused', label: t('paused') }
                  ]}
                />
                <DataGridFilterSelect
                  label={t('lastResult')}
                  value={statusFilter}
                  onChange={setStatusFilter}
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
                valueLabel: featureOptions.find(option => option.value === featureFilter)?.label ?? featureFilter,
                onClear: () => setFeatureFilter('all')
              },
              {
                id: 'kind',
                label: t('kind'),
                value: kindFilter,
                valueLabel: kindFilter === 'predefined' ? tRow('builtIn') : tRow('custom'),
                onClear: () => setKindFilter('all')
              },
              {
                id: 'enabled',
                label: t('state'),
                value: enabledFilter,
                valueLabel: enabledFilter === 'enabled' ? t('enabled') : t('paused'),
                onClear: () => setEnabledFilter('all')
              },
              {
                id: 'status',
                label: t('result'),
                value: statusFilter,
                valueLabel: statusOptions.find(option => option.value === statusFilter)?.label ?? statusFilter,
                onClear: () => setStatusFilter('all')
              }
            ]),
            onReset: () => {
              setFeatureFilter('all')
              setKindFilter('all')
              setEnabledFilter('all')
              setStatusFilter('all')
            }
          }}
          selection={{
            count: selectedTasks.length,
            mode: bulkRunProgress !== null,
            actions: (
              <>
                <MutationButton
                  size='sm'
                  variant='ghost'
                  disabled={bulkPending || busyTaskId !== null}
                  pending={bulkRunProgress !== null}
                  pendingLabel={bulkRunProgress ? t('runProgress', bulkRunProgress) : undefined}
                  onClick={() => void runSelected()}
                >
                  {t('run')}
                </MutationButton>
                <span
                  role='status'
                  aria-atomic='true'
                  className='sr-only'
                >
                  {bulkRunProgress ? t('runProgressStatus', bulkRunProgress) : ''}
                </span>
                <Button
                  size='sm'
                  variant='ghost'
                  disabled={bulkPending || busyTaskId !== null}
                  onClick={() => void updateSelectedEnabled(true)}
                >
                  {t('enable')}
                </Button>
                <Button
                  size='sm'
                  variant='ghost'
                  disabled={bulkPending || busyTaskId !== null}
                  onClick={() => void updateSelectedEnabled(false)}
                >
                  {t('disable')}
                </Button>
                <Button
                  size='sm'
                  variant='danger-ghost'
                  disabled={bulkPending || busyTaskId !== null || !selectedTasksAreCustom}
                  onClick={() => setPendingDelete(selectedTasks)}
                >
                  <IconTrash className='size-4' />
                  {t('delete')}
                </Button>
              </>
            )
          }}
          disabled={loading}
        >
          <DataGrid
            columns={columns}
            data={sortedTasks}
            virtualized={{
              fillPage: true,
              label: t('gridLabel'),
              resetKey: JSON.stringify([search, featureFilter, kindFilter, enabledFilter, statusFilter])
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
            rowContextMenu={row => {
              const hasBulkSelection = selectedIds.has(row.original.id) && selectedTasks.length > 1
              return (
                <>
                  {hasBulkSelection ? (
                    <>
                      <ContextMenuItem
                        disabled={bulkPending || busyTaskId !== null}
                        onSelect={() => void runSelected()}
                      >
                        <IconPlayerPlayFilled className='size-4' />
                        {t('runSelected', { count: selectedTasks.length })}
                      </ContextMenuItem>
                      <ContextMenuItem
                        disabled={bulkPending || busyTaskId !== null}
                        onSelect={() => void updateSelectedEnabled(true)}
                      >
                        {t('enableSelected', { count: selectedTasks.length })}
                      </ContextMenuItem>
                      <ContextMenuItem
                        disabled={bulkPending || busyTaskId !== null}
                        onSelect={() => void updateSelectedEnabled(false)}
                      >
                        {t('disableSelected', { count: selectedTasks.length })}
                      </ContextMenuItem>
                      <ContextMenuItem
                        variant='danger'
                        disabled={bulkPending || busyTaskId !== null || !selectedTasksAreCustom}
                        onSelect={() => setPendingDelete(selectedTasks)}
                      >
                        <IconTrash className='size-4' />
                        {t('deleteSelected', { count: selectedTasks.length })}
                      </ContextMenuItem>
                      <ContextMenuSeparator />
                    </>
                  ) : null}
                  <ContextMenuItem onSelect={() => openEditForm(row.original)}>
                    <IconEdit className='size-4' />
                    {t('edit')}
                  </ContextMenuItem>
                  <ContextMenuItem
                    disabled={bulkPending || busyTaskId !== null}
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
                        disabled={bulkPending || busyTaskId !== null}
                        onSelect={() => setPendingDelete([row.original])}
                      >
                        <IconTrash className='size-4' />
                        {t('delete')}
                      </ContextMenuItem>
                    </>
                  ) : null}
                </>
              )
            }}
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
        pending={bulkPending || busyTaskId !== null}
        onOpenChange={open => {
          if (!open) setPendingDelete([])
        }}
        onConfirm={() => void confirmDelete()}
      />
    </>
  )
}
