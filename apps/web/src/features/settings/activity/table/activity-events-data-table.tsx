import { useMemo } from 'react'
import { IconEye } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import {
  auditActionLabel,
  auditActorLabel,
  auditValueLabel,
  auditTargetLabel,
  type AuditMessages
} from '@/shared/model/audit-event-presentation'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridStatus } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DateTimeValue } from '@/shared/ui/date-time-value'
import { useActivityController, useActivityData } from '../activity-context'
import activityStyles from '../activity-events.module.css'
import { outcomeTone } from '../activity-format'
import { useAuditMessages } from '../use-audit-messages'
import type { AuditEvent } from '@/shared/contracts/audit'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import styles from '@/shared/ui/data-grid/data-grid-table.module.css'

const EventOutcome = ({ outcome, audit }: { outcome: AuditEvent['outcome']; audit: AuditMessages }) => (
  <DataGridStatus tone={outcomeTone(outcome)}>{auditValueLabel(outcome, audit)}</DataGridStatus>
)

const targetColumn = (label: string, audit: AuditMessages): DataGridColumnDef<AuditEvent> => ({
  id: 'resourceLabel',
  accessorFn: event => event.resourceLabel ?? event.resourceId ?? event.resourceType ?? '',
  header: label,
  size: 264,
  meta: { label, compactSlot: 'details', skeleton: { kind: 'stacked' } },
  cell: ({ row }) => {
    const event = row.original
    const target = auditTargetLabel(event, audit)
    const type = event.resourceType ? auditValueLabel(event.resourceType, audit) : null
    return (
      <div
        className='grid min-w-0 gap-1'
        data-compact-empty={target === '—' || undefined}
      >
        <span
          className='overflow-hidden text-ellipsis whitespace-nowrap'
          title={target}
        >
          {target}
        </span>
        {type && type.toLowerCase() !== target.toLowerCase() ? (
          <span className={cn('text-xs text-foreground-muted', styles.settingsWideOnly)}>{type}</span>
        ) : null}
      </div>
    )
  }
})

export const ActivityEventsDataTable = () => {
  const t = useTranslations('settingsActivity.table')
  const audit = useAuditMessages()
  const { result, sorting, loading, application } = useActivityData()
  const scopedToApp = Boolean(application)
  const controller = useActivityController()
  const { setSelectedEvent } = controller
  const columns = useMemo<DataGridColumnDef<AuditEvent>[]>(
    () => [
      {
        id: 'createdAt',
        accessorFn: event => event.createdAt,
        header: t('time'),
        size: 176,
        enableHiding: false,
        meta: { label: t('time'), compactSlot: 'sort', skeleton: { kind: 'stacked' } },
        cell: ({ row }) => (
          <DateTimeValue
            value={row.original.createdAt}
            showSeconds
          />
        )
      },
      {
        id: 'action',
        accessorFn: event => event.action,
        header: t('event'),
        size: 264,
        enableHiding: false,
        meta: {
          label: t('event'),
          compactSlot: 'title',
          skeleton: {
            kind: 'custom',
            render: () => (
              <div className='grid gap-1'>
                <div className={activityStyles.eventHeading}>
                  <div className={cn('flex min-w-0 items-center', styles.settingsTouchTarget)}>
                    <Skeleton className='h-5 w-3/4' />
                  </div>
                  <div className={styles.settingsOnly}>
                    <Skeleton className='h-5 w-16 rounded-full' />
                  </div>
                </div>
                <Skeleton className='h-4 w-2/3' />
              </div>
            )
          }
        },
        cell: ({ row }) => (
          <div className='grid min-w-0 gap-1'>
            <div className={activityStyles.eventHeading}>
              <Button
                variant='bare'
                className={cn(
                  'h-auto min-w-0 justify-start whitespace-normal border-0 p-0 text-left text-primary wrap-anywhere hover:underline focus-visible:ring-inset',
                  styles.settingsTouchTarget
                )}
                aria-label={t('inspect', { action: auditActionLabel(row.original.action, audit) })}
                onClick={() => setSelectedEvent(row.original)}
              >
                <span className={activityStyles.eventName}>{auditActionLabel(row.original.action, audit)}</span>
              </Button>
              <div className={styles.settingsOnly}>
                <EventOutcome
                  outcome={row.original.outcome}
                  audit={audit}
                />
              </div>
            </div>
            <span className={cn('text-xs text-foreground-muted', styles.settingsWideOnly)}>
              {auditValueLabel(row.original.category, audit)}
            </span>
            <div className={styles.settingsOnly}>
              <div className='flex flex-wrap items-baseline gap-x-2 text-xs text-foreground-muted'>
                <span className='min-w-0 overflow-hidden text-ellipsis whitespace-nowrap'>
                  {auditActorLabel(row.original, audit)}
                </span>
                <DateTimeValue
                  value={row.original.createdAt}
                  compact
                  showSeconds
                />
              </div>
            </div>
          </div>
        )
      },
      {
        id: 'actorLabel',
        accessorFn: event => event.actorLabel,
        header: t('actor'),
        size: 168,
        meta: { label: t('actor'), skeleton: { kind: 'text' } },
        cell: ({ row }) => <span className='break-words'>{auditActorLabel(row.original, audit)}</span>
      },
      ...(scopedToApp ? [] : [targetColumn(t('target'), audit)]),
      {
        id: 'outcome',
        accessorFn: event => event.outcome,
        header: t('outcome'),
        size: 128,
        meta: { label: t('outcome'), skeleton: { kind: 'badge' } },
        cell: ({ row }) => (
          <EventOutcome
            outcome={row.original.outcome}
            audit={audit}
          />
        )
      }
    ],
    [scopedToApp, setSelectedEvent, t, audit]
  )

  return (
    <DataGrid
      fillPage
      loading={loading}
      columns={columns}
      data={controller.rows}
      loadMore={controller.loadMore}
      totalItems={result.total}
      pageIndex={result.page - 1}
      pageSize={result.pageSize}
      getRowId={event => String(event.id)}
      sorting={sorting}
      onSortingChange={updater => {
        const nextSorting = typeof updater === 'function' ? updater(sorting) : updater
        controller.setSorting(nextSorting)
      }}
      emptyState={
        <DataGridEmptyState
          artwork='activity'
          artworkSize={scopedToApp ? 'panel' : 'page'}
          title={t('emptyTitle')}
          description={t('emptyDescription')}
        />
      }
      rowActivation={{
        getLabel: event =>
          t('inspectBy', { action: auditActionLabel(event.action, audit), actor: auditActorLabel(event, audit) }),
        onActivate: setSelectedEvent,
        activeId: controller.selectedEvent ? String(controller.selectedEvent.id) : undefined
      }}
      rowContextMenu={row => (
        <ContextMenuItem onSelect={() => setSelectedEvent(row.original)}>
          <IconEye className='size-4' />
          {t('details')}
        </ContextMenuItem>
      )}
    />
  )
}
