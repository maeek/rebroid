import { IconPlayerPlay } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { MutationButton } from '@/components/ui/mutation-button'
import { MutationSwitch } from '@/components/ui/mutation-switch'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { ResourceNameCell } from '@/shared/ui/resource-tile/resource-tile'
import { ScheduleValue } from '@/shared/ui/schedule/schedule-value'
import { actionKeepsHistory, actionNeedsMachine, defaultRetentionDaysFor, machineRefOf } from './schedule-utils'
import { ScheduledTaskLastRun } from './scheduled-task-last-run'
import { ScheduledTaskPlace } from './scheduled-task-place'
import { useScheduledTasksControllerContext } from './scheduled-tasks-context'
import { findSchedulerMachine, useSchedulerMachines } from './use-scheduler-machines'
import type { ScheduledTask, ScheduledTaskAction } from '@/shared/contracts/scheduled-task'
import type { DataGridCellContext, DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import type { HostChoice } from '@/shared/ui/host-field'
import styles from '@/shared/ui/data-grid/data-grid-table.module.css'

const ScheduledTaskEnabledCell = ({ row }: DataGridCellContext<ScheduledTask, unknown>) => {
  const t = useTranslations('settingsScheduledTasks.row')
  const { busyTaskId, toggleEnabled, toggleFeedback } = useScheduledTasksControllerContext()
  return (
    <MutationSwitch
      checked={row.original.enabled}
      pending={toggleFeedback?.pendingId === row.original.id}
      success={toggleFeedback?.savedId === row.original.id}
      disabled={busyTaskId !== null}
      aria-label={t(row.original.enabled ? 'disable' : 'enable', { name: row.original.name })}
      onCheckedChange={enabled => void toggleEnabled(row.original, enabled)}
    />
  )
}

const ScheduledTaskRunCell = ({
  task,
  requestRun
}: {
  task: ScheduledTask
  requestRun: (task: ScheduledTask) => void
}) => {
  const t = useTranslations('settingsScheduledTasks.row')
  const { busyTaskId, runningTaskId } = useScheduledTasksControllerContext()
  return (
    <MutationButton
      type='button'
      variant='ghost'
      size='sm'
      pending={runningTaskId === task.id}
      disabled={busyTaskId !== null}
      aria-label={t('run', { name: task.name })}
      onClick={() => requestRun(task)}
    >
      <IconPlayerPlay
        aria-hidden='true'
        className='size-4'
      />
      {t('runNow')}
    </MutationButton>
  )
}

/** The machine a power task acts on: its name, or "Machine not found" once its host no longer lists it. */
const ScheduledTaskMachine = ({ task }: { task: ScheduledTask }) => {
  const t = useTranslations('settingsScheduledTasks.row')
  const ref = machineRefOf(task.payload)
  const machines = useSchedulerMachines(Boolean(ref))
  if (!ref || !machines.data) return null
  const { machine, missing } = findSchedulerMachine(machines.data, ref)
  if (machine) return <span>{machine.displayName ?? machine.name}</span>
  return missing ? <span className='text-danger'>{t('machineNotFound')}</span> : null
}

const ScheduledTaskDetail = ({ task, action }: { task: ScheduledTask; action: string }) => {
  const t = useTranslations('settingsScheduledTasks.row')
  const parts: string[] = [task.kind === 'predefined' ? t('builtIn') : t('custom')]
  if (task.kind === 'custom' && action.trim().toLowerCase() !== task.name.trim().toLowerCase()) parts.push(action)
  if (actionKeepsHistory(task.actionType))
    parts.push(t('retentionDays', { days: task.payload?.retentionDays ?? defaultRetentionDaysFor(task.actionType) }))
  if (task.kind === 'predefined' && task.actionType === 'prune_all') parts.push(t('runsEveryCleanup'))
  return (
    <span className={cn('truncate text-xs text-foreground-muted', styles.settingsWideOnly)}>
      {parts.join(' · ')}
      {actionNeedsMachine(task.actionType) ? (
        <>
          {parts.length ? ' · ' : null}
          <ScheduledTaskMachine task={task} />
        </>
      ) : null}
    </span>
  )
}

const ScheduledTaskNextRun = ({ task }: { task: ScheduledTask }) => {
  const t = useTranslations('settingsScheduledTasks.row')
  return (
    <DataGridTime
      value={task.enabled ? task.nextRunAt : null}
      emptyLabel={t('noScheduledRun')}
    />
  )
}

type ColumnTranslator = ReturnType<typeof useTranslations<'settingsScheduledTasks.columns'>>

export const scheduledTaskColumns = ({
  actionLabel,
  openEditForm,
  requestRun,
  places,
  t
}: {
  t: ColumnTranslator
  actionLabel: (task: ScheduledTask) => string
  openEditForm: (task: ScheduledTask) => void
  requestRun: (task: ScheduledTask) => void
  /** Where each task runs. Left out while there is only one place. */
  places?: {
    actionOf: (task: ScheduledTask) => ScheduledTaskAction | undefined
    hosts: readonly HostChoice[]
  }
}): DataGridColumnDef<ScheduledTask>[] => [
  {
    id: 'name',
    accessorFn: task => task.name,
    header: t('task'),
    size: 288,
    enableHiding: false,
    meta: { compactSlot: 'title', skeleton: { kind: 'stacked', tile: true } },
    cell: ({ row: { original: task } }) => (
      <ResourceNameCell type='maintenanceTask'>
        <div className={cn('grid min-w-0 gap-1', styles.settingsStack)}>
          <Button
            type='button'
            variant='link'
            className='block h-auto w-fit max-w-full truncate p-0 text-left font-medium text-foreground'
            onClick={() => openEditForm(task)}
          >
            {task.name}
          </Button>
          <ScheduledTaskDetail
            task={task}
            action={actionLabel(task)}
          />
        </div>
      </ResourceNameCell>
    )
  },
  ...(places
    ? [
        {
          id: 'runsOn',
          accessorFn: (task: ScheduledTask) => places.actionOf(task)?.runsOn,
          header: t('runsOn'),
          size: 184,
          enableSorting: false,
          meta: { compactSlot: 'details', skeleton: { kind: 'text', width: 'w-24' } },
          cell: ({ row: { original: task } }) => (
            <ScheduledTaskPlace
              task={task}
              action={places.actionOf(task)}
              hosts={places.hosts}
            />
          )
        } satisfies DataGridColumnDef<ScheduledTask>
      ]
    : []),
  {
    id: 'enabled',
    accessorFn: task => task.enabled,
    header: t('enabled'),
    size: 112,
    enableHiding: false,
    meta: {
      compactSlot: 'control',
      skeleton: { kind: 'custom', render: () => <Skeleton className='h-6 w-10 rounded-full' /> }
    },
    cell: ScheduledTaskEnabledCell
  },
  {
    id: 'schedule',
    accessorFn: task => task.cronExpression,
    header: t('schedule'),
    size: 192,
    meta: { compactSlot: 'details', skeleton: { kind: 'stacked' } },
    cell: ({ row }) => (
      <ScheduleValue
        expression={row.original.cronExpression}
        className={styles.settingsInline}
      />
    )
  },
  {
    id: 'nextRunAt',
    accessorFn: task => (task.enabled ? (task.nextRunAt ?? '') : ''),
    header: t('nextRun'),
    size: 192,
    meta: { skeleton: { kind: 'stacked' } },
    cell: ({ row }) => <ScheduledTaskNextRun task={row.original} />
  },
  {
    id: 'lastRunAt',
    accessorFn: task => task.lastRunAt ?? '',
    header: t('lastRun'),
    size: 208,
    meta: { compactSlot: 'details', skeleton: { kind: 'stacked' } },
    cell: ({ row }) => <ScheduledTaskLastRun task={row.original} />
  },
  {
    id: 'run',
    header: () => <span className='sr-only'>{t('runNow')}</span>,
    size: 160,
    enableHiding: false,
    enableResizing: false,
    enableSorting: false,
    meta: {
      label: t('runNow'),
      // Narrow cards offer Run now from the row menu instead of a separate row.
      skeleton: { kind: 'custom', render: () => <Skeleton className='h-8 w-24 rounded-full' /> }
    },
    cell: ({ row }) => (
      <ScheduledTaskRunCell
        task={row.original}
        requestRun={requestRun}
      />
    )
  }
]
