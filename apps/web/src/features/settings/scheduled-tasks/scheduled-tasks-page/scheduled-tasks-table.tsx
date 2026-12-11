'use client'

import { useCallback, useMemo, useRef, useState } from 'react'
import { IconEdit, IconPlayerPlayFilled, IconTrash } from '@tabler/icons-react'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { FormField } from '@/components/ui/form-field'
import { MutationButton } from '@/components/ui/mutation-button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useScheduledTasksControllerContext } from '@/features/settings/scheduled-tasks/scheduled-tasks-page/scheduled-tasks-context'
import { sortTasks } from '@/features/settings/scheduled-tasks/scheduled-tasks-page/scheduled-tasks-table-utils'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { reportBulkResults } from '@/shared/ui/data-grid/run-bulk-action'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import {
  groupScheduledTasks,
  runConfirmationDescription,
  runNeedsConfirmation,
  scheduledTaskGroup
} from './schedule-utils'
import { scheduledTaskColumns } from './scheduled-task-columns'
import type { ScheduledTask } from '@/shared/contracts/scheduled-task'
import type { SortingState } from '@tanstack/react-table'

export const ScheduledTasksTable = ({ loading = false }: { loading?: boolean }) => {
  const { actionByType, busyTaskId, deleteTask, openEditForm, runNow, tasks, toggleEnabled } =
    useScheduledTasksControllerContext()
  const [sorting, setSorting] = useState<SortingState>([{ id: 'name', desc: false }])
  const [searchDraft, setSearchDraft] = useState('')
  const [search, setSearch] = useState('')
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
  const candidates = useMemo(() => {
    return tasks.filter(task => {
      if (kindFilter !== 'all' && task.kind !== kindFilter) return false
      if (enabledFilter === 'enabled' && !task.enabled) return false
      if (enabledFilter === 'paused' && task.enabled) return false
      if (statusFilter !== 'all' && task.lastStatus !== statusFilter) return false
      return true
    })
  }, [enabledFilter, kindFilter, statusFilter, tasks])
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
      detail: actionLabel(task),
      keywords: `${task.name} ${actionLabel(task)} ${task.lastError ?? ''}`
    }),
    () => {
      setSearch('')
      setSearchDraft('')
    }
  )
  const sortedTasks = useMemo(
    () => groupScheduledTasks(sortTasks(filteredTasks, sorting, actionLabel)),
    [actionLabel, filteredTasks, sorting]
  )
  const selectedTasks = sortedTasks.filter(task => selectedIds.has(task.id))
  const selectedTasksAreCustom = selectedTasks.every(task => task.kind === 'custom')

  const runBatch = async (
    targets: ScheduledTask[],
    perform: (task: ScheduledTask) => Promise<void>,
    successTitle: string,
    failureTitle: string,
    onSettled?: (settled: number) => void
  ) => {
    if (bulkInFlight.current || busyTaskId !== null || !targets.length) return
    bulkInFlight.current = true
    setBulkPending(true)
    onSettled?.(0)
    try {
      const results: PromiseSettledResult<void>[] = []
      for (const task of targets) {
        try {
          await perform(task)
          results.push({ status: 'fulfilled', value: undefined })
        } catch (reason) {
          results.push({ status: 'rejected', reason })
        }
        onSettled?.(results.length)
      }
      deselect(reportBulkResults(targets, results, { successTitle, failureTitle }))
    } finally {
      bulkInFlight.current = false
      setBulkPending(false)
      if (onSettled) setBulkRunProgress(null)
    }
  }

  const runSelected = () =>
    runBatch(
      selectedTasks,
      task => runNow(task, true),
      'Selected tasks completed',
      'Could not run all selected tasks',
      settled => setBulkRunProgress({ settled, total: selectedTasks.length })
    )

  const updateSelectedEnabled = (enabled: boolean) =>
    runBatch(
      selectedTasks,
      task => toggleEnabled(task, enabled, true),
      enabled ? 'Selected tasks enabled' : 'Selected tasks disabled',
      'Could not update all selected tasks'
    )

  const confirmDelete = async () => {
    if (pendingDelete.length === 1) {
      await deleteTask(pendingDelete[0])
    } else {
      await runBatch(
        pendingDelete,
        task => deleteTask(task, true),
        'Selected tasks deleted',
        'Could not delete all selected tasks'
      )
    }
    setPendingDelete([])
  }

  const requestRun = useCallback(
    (task: ScheduledTask) => {
      if (runNeedsConfirmation(task)) setPendingRun(task)
      else void runNow(task)
    },
    [runNow]
  )

  const columns = useMemo(
    () => scheduledTaskColumns({ actionLabel, openEditForm, requestRun }),
    [actionLabel, openEditForm, requestRun]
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
            placeholder: 'Search scheduled tasks',
            items: searchItems,
            onChange: setSearchDraft,
            onSubmit: setSearch
          }}
          filter={{
            title: 'Filter scheduled tasks',
            content: (
              <>
                <FormField
                  label='Kind'
                  layout='vertical'
                >
                  <Select
                    value={kindFilter}
                    onValueChange={setKindFilter}
                  >
                    <SelectTrigger className='w-full'>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value='all'>Any kind</SelectItem>
                      <SelectItem value='predefined'>Built-in</SelectItem>
                      <SelectItem value='custom'>Custom</SelectItem>
                    </SelectContent>
                  </Select>
                </FormField>
                <FormField
                  label='State'
                  layout='vertical'
                >
                  <Select
                    value={enabledFilter}
                    onValueChange={setEnabledFilter}
                  >
                    <SelectTrigger className='w-full'>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value='all'>Any state</SelectItem>
                      <SelectItem value='enabled'>Enabled</SelectItem>
                      <SelectItem value='paused'>Paused</SelectItem>
                    </SelectContent>
                  </Select>
                </FormField>
                <FormField
                  label='Last result'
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
                      <SelectItem value='all'>Any result</SelectItem>
                      <SelectItem value='never_run'>Never run</SelectItem>
                      <SelectItem value='success'>Success</SelectItem>
                      <SelectItem value='failed'>Failed</SelectItem>
                    </SelectContent>
                  </Select>
                </FormField>
              </>
            ),
            active: [
              ...(kindFilter !== 'all'
                ? [
                    {
                      id: 'kind',
                      label: 'Kind',
                      value: kindFilter === 'predefined' ? 'Built-in' : 'Custom',
                      onRemove: () => setKindFilter('all')
                    }
                  ]
                : []),
              ...(enabledFilter !== 'all'
                ? [
                    {
                      id: 'enabled',
                      label: 'State',
                      value: enabledFilter === 'enabled' ? 'Enabled' : 'Paused',
                      onRemove: () => setEnabledFilter('all')
                    }
                  ]
                : []),
              ...(statusFilter !== 'all'
                ? [
                    {
                      id: 'status',
                      label: 'Result',
                      value: statusFilter === 'never_run' ? 'Never run' : statusFilter,
                      onRemove: () => setStatusFilter('all')
                    }
                  ]
                : [])
            ],
            onReset: () => {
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
                  pendingLabel={
                    bulkRunProgress ? `${bulkRunProgress.settled} of ${bulkRunProgress.total} finished` : undefined
                  }
                  onClick={() => void runSelected()}
                >
                  Run
                </MutationButton>
                <span
                  role='status'
                  aria-atomic='true'
                  className='sr-only'
                >
                  {bulkRunProgress
                    ? `${bulkRunProgress.settled} of ${bulkRunProgress.total} maintenance tasks finished.`
                    : ''}
                </span>
                <Button
                  size='sm'
                  variant='ghost'
                  disabled={bulkPending || busyTaskId !== null}
                  onClick={() => void updateSelectedEnabled(true)}
                >
                  Enable
                </Button>
                <Button
                  size='sm'
                  variant='ghost'
                  disabled={bulkPending || busyTaskId !== null}
                  onClick={() => void updateSelectedEnabled(false)}
                >
                  Disable
                </Button>
                <Button
                  size='sm'
                  variant='danger-ghost'
                  disabled={bulkPending || busyTaskId !== null || !selectedTasksAreCustom}
                  onClick={() => setPendingDelete(selectedTasks)}
                >
                  <IconTrash className='size-4' />
                  Delete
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
              label: 'Scheduled tasks',
              resetKey: JSON.stringify([search, kindFilter, enabledFilter, statusFilter])
            }}
            focusRow={focusRow}
            getRowId={task => task.id}
            getRowGroupLabel={scheduledTaskGroup}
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
                title='No scheduled tasks yet'
                description='Create a task to run maintenance on a schedule.'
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
                        Run selected ({selectedTasks.length})
                      </ContextMenuItem>
                      <ContextMenuItem
                        disabled={bulkPending || busyTaskId !== null}
                        onSelect={() => void updateSelectedEnabled(true)}
                      >
                        Enable selected ({selectedTasks.length})
                      </ContextMenuItem>
                      <ContextMenuItem
                        disabled={bulkPending || busyTaskId !== null}
                        onSelect={() => void updateSelectedEnabled(false)}
                      >
                        Disable selected ({selectedTasks.length})
                      </ContextMenuItem>
                      <ContextMenuItem
                        className='text-danger focus:text-danger'
                        disabled={bulkPending || busyTaskId !== null || !selectedTasksAreCustom}
                        onSelect={() => setPendingDelete(selectedTasks)}
                      >
                        <IconTrash className='size-4' />
                        Delete selected ({selectedTasks.length})
                      </ContextMenuItem>
                    </>
                  ) : null}
                  <ContextMenuItem onSelect={() => openEditForm(row.original)}>
                    <IconEdit className='size-4' />
                    Edit
                  </ContextMenuItem>
                  <ContextMenuItem
                    disabled={bulkPending || busyTaskId !== null}
                    onSelect={() => requestRun(row.original)}
                  >
                    <IconPlayerPlayFilled className='size-4' />
                    Run now
                  </ContextMenuItem>
                  {row.original.kind === 'custom' ? (
                    <ContextMenuItem
                      className='text-danger focus:text-danger'
                      disabled={bulkPending || busyTaskId !== null}
                      onSelect={() => setPendingDelete([row.original])}
                    >
                      <IconTrash className='size-4' />
                      Delete
                    </ContextMenuItem>
                  ) : null}
                </>
              )
            }}
          />
        </DataGridWorkspace>
      </div>
      <ConfirmMutationDialog
        open={pendingRun !== null}
        title={pendingRun ? `Run “${pendingRun.name}” now?` : 'Run task now?'}
        description={pendingRun ? runConfirmationDescription(pendingRun) : undefined}
        confirmLabel='Run now'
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
            ? `Delete “${pendingDelete[0]?.name}”?`
            : `Delete ${pendingDelete.length} scheduled tasks?`
        }
        description='Rebroid deletes the schedule and task settings and keeps past runs.'
        confirmLabel={pendingDelete.length === 1 ? 'Delete task' : 'Delete tasks'}
        pendingLabel='Deleting…'
        pending={bulkPending || busyTaskId !== null}
        onOpenChange={open => {
          if (!open) setPendingDelete([])
        }}
        onConfirm={() => void confirmDelete()}
      />
    </>
  )
}
