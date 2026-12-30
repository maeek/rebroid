'use client'

import { useMemo } from 'react'
import { IconAlertTriangle, IconCircleCheck, IconCircleX } from '@tabler/icons-react'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Section } from '@/components/ui/section'
import { useMinuteClock } from '@/hooks/use-minute-clock'
import { useFormatters } from '@/lib/use-formatters'
import { cn } from '@/lib/utils'
import { useAlertText, type AlertText } from '@/shared/model/alerts/alert-text'
import { useHostCount } from '@/shared/model/hosts/host-colors-context'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmpty, DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { hostColumn } from '@/shared/ui/data-grid/host-column'
import { useAddressGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import type { Alert, Alerts } from '@/shared/contracts/alerts'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

type Row = { alert: Alert; text: AlertText }

const AlertIcon = ({ alert, tone }: { alert: Alert; tone: AlertText['tone'] }) => {
  if (alert.endedAt !== null)
    return (
      <IconCircleCheck
        aria-hidden
        className='size-4 shrink-0 text-foreground-muted'
      />
    )
  const Icon = tone === 'danger' ? IconCircleX : IconAlertTriangle
  return (
    <Icon
      aria-hidden
      className={cn('size-4 shrink-0', tone === 'danger' ? 'text-danger' : 'text-warning')}
    />
  )
}

/** How long an alert lasted, or has lasted so far. */
const Lasted = ({ alert: { startedAt, endedAt } }: { alert: Alert }) => {
  const formatters = useFormatters()
  const now = useMinuteClock()
  const until = endedAt === null ? now : Date.parse(endedAt)
  if (until === null) return <DataGridEmpty />
  return (
    <span className='whitespace-nowrap tabular-nums'>
      {formatters.uptime(Math.max(until - Date.parse(startedAt), 60_000), 'minutes')}
    </span>
  )
}

/** The open alerts first, then those that ended, each part with its newest first. */
export const AlertsGrid = ({ alerts, loading = false }: { alerts: Alerts; loading?: boolean }) => {
  const t = useTranslations('alerts')
  const textOf = useAlertText()
  const all = useMemo<Row[]>(
    () => [...alerts.open, ...alerts.ended].map(alert => ({ alert, text: textOf(alert) })),
    [alerts, textOf]
  )
  const { rows, focusRow, search } = useAddressGridSearch(all, ({ alert, text }) => ({
    key: alert.id,
    title: text.title,
    detail: text.host,
    keywords: `${text.title} ${text.host}`
  }))

  const knownHosts = useHostCount()
  const severalHosts = knownHosts > 1 || new Set(all.map(({ alert }) => alert.hostId)).size > 1
  const columns = useMemo<DataGridColumnDef<Row>[]>(
    () => [
      ...(severalHosts
        ? [
            hostColumn<Row>({
              label: t('columns.host'),
              hostOf: ({ alert, text }) => ({ hostId: alert.hostId, name: text.host }),
              sortable: false
            })
          ]
        : []),
      {
        id: 'alert',
        accessorFn: ({ text }) => text.title,
        header: t('columns.alert'),
        size: 380,
        enableHiding: false,
        enableSorting: false,
        meta: {
          compactSlot: 'title',
          mobile: 'title',
          label: t('columns.alert'),
          skeleton: { kind: 'text', width: 'w-48' }
        },
        cell: ({
          row: {
            original: { alert, text }
          }
        }) => (
          <span className='flex min-w-0 items-center gap-2.5'>
            <AlertIcon
              alert={alert}
              tone={text.tone}
            />
            {text.href ? (
              <Link
                href={text.href}
                className='truncate font-medium'
              >
                {text.title}
              </Link>
            ) : (
              <span className='truncate font-medium'>{text.title}</span>
            )}
          </span>
        )
      },
      {
        id: 'state',
        accessorFn: ({ alert }) => (alert.endedAt === null ? 'open' : 'ended'),
        header: t('columns.state'),
        size: 110,
        enableSorting: false,
        meta: { mobile: 'subtitle', label: t('columns.state'), skeleton: { kind: 'text', width: 'w-14' } },
        cell: ({
          row: {
            original: { alert, text }
          }
        }) =>
          alert.endedAt === null ? (
            <Badge variant={text.tone}>{t('state.open')}</Badge>
          ) : (
            <Badge variant='neutral'>{t('state.ended')}</Badge>
          )
      },
      {
        id: 'started',
        accessorFn: ({ alert }) => alert.startedAt,
        header: t('columns.started'),
        size: 150,
        enableSorting: false,
        meta: { mobile: 'subtitle', label: t('columns.started'), skeleton: { kind: 'text', width: 'w-20' } },
        cell: ({ row: { original } }) => <DataGridTime value={original.alert.startedAt} />
      },
      {
        id: 'lasted',
        accessorFn: ({ alert }) => alert.endedAt ?? '',
        header: t('columns.lasted'),
        size: 110,
        enableSorting: false,
        meta: { mobile: 'hidden', label: t('columns.lasted'), skeleton: { kind: 'text', width: 'w-12' } },
        cell: ({ row: { original } }) => <Lasted alert={original.alert} />
      }
    ],
    [severalHosts, t]
  )

  return (
    <Section
      surface='plain'
      aria-label={t('views.overview')}
    >
      <DataGridWorkspace
        search={{ ...search, scope: 'resources', placeholder: t('search') }}
        disabled={loading}
      >
        <DataGrid
          loading={loading}
          columns={columns}
          data={rows}
          fillPage
          focusRow={focusRow}
          getRowId={({ alert }) => alert.id}
          minWidth='56rem'
          unfilteredCount={all.length}
          emptyState={
            <DataGridEmptyState
              artwork='activity'
              title={t('empty.title')}
              description={t('empty.description')}
            />
          }
        />
      </DataGridWorkspace>
    </Section>
  )
}
