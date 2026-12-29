'use client'

import { useMemo } from 'react'
import { IconLoader2, IconPencil, IconPlus, IconPower, IconSend, IconTrash } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { RowActionButton } from '@/components/ui/row-actions'
import { Section } from '@/components/ui/section'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { useCellHint } from '@/shared/ui/data-grid/data-grid-cell-hint'
import { DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { ResourceNameCell } from '@/shared/ui/resource-tile/resource-tile'
import { useDeliveryProblem, useDestinationTypeName } from './destination-text'
import type { AlertDestination } from '@/shared/contracts/alerts'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

const DestinationState = ({ destination }: { destination: AlertDestination }) => {
  const t = useTranslations('alerts.destinations.state')
  const hint = useCellHint()
  const problem = useDeliveryProblem()(destination)
  if (!destination.enabled) return <Badge variant='neutral'>{t('off')}</Badge>
  if (problem)
    return (
      <span
        {...hint(problem)}
        className='inline-flex'
      >
        <Badge variant='danger'>{t('failing')}</Badge>
      </span>
    )
  return destination.lastSentAt === null ? (
    <Badge variant='neutral'>{t('unused')}</Badge>
  ) : (
    <Badge variant='success'>{t('working')}</Badge>
  )
}

export const DestinationsGrid = ({
  destinations,
  loading,
  busyId,
  onAdd,
  onTest,
  onEdit,
  onEnabledChange,
  onRemove
}: {
  destinations: AlertDestination[]
  loading: boolean
  /** The one that a message is sent to, or that is being turned on or off. */
  busyId?: string
  onAdd: () => void
  onTest: (destination: AlertDestination) => void
  onEdit: (destination: AlertDestination) => void
  onEnabledChange: (destination: AlertDestination, enabled: boolean) => void
  onRemove: (destination: AlertDestination) => void
}) => {
  const t = useTranslations('alerts.destinations')
  const typeName = useDestinationTypeName()
  const { rows, focusRow, search } = useLocalGridSearch(destinations, ({ id, name, type, server }) => ({
    key: id,
    title: name,
    detail: server,
    keywords: `${name} ${typeName(type)} ${server}`
  }))
  const busy = busyId !== undefined

  const columns = useMemo<DataGridColumnDef<AlertDestination>[]>(
    () => [
      {
        id: 'name',
        accessorFn: ({ name }) => name,
        header: t('columns.name'),
        size: 240,
        enableHiding: false,
        enableSorting: false,
        meta: {
          compactSlot: 'title',
          mobile: 'title',
          label: t('columns.name'),
          skeleton: { kind: 'text', width: 'w-28', tile: true }
        },
        cell: ({ row: { original } }) => (
          <ResourceNameCell
            type='alert'
            name={original.name}
          />
        )
      },
      {
        id: 'type',
        accessorFn: ({ type }) => typeName(type),
        header: t('columns.type'),
        size: 120,
        enableSorting: false,
        meta: { mobile: 'subtitle', label: t('columns.type'), skeleton: { kind: 'text', width: 'w-14' } },
        cell: ({ row: { original } }) => <span className='block truncate'>{typeName(original.type)}</span>
      },
      {
        id: 'server',
        accessorFn: ({ server }) => server,
        header: t('columns.server'),
        size: 220,
        enableSorting: false,
        meta: { mobile: 'hidden', label: t('columns.server'), skeleton: { kind: 'text', width: 'w-28' } },
        cell: ({ row: { original } }) => <span className='block truncate'>{original.server}</span>
      },
      {
        id: 'state',
        accessorFn: ({ enabled }) => String(enabled),
        header: t('columns.state'),
        size: 130,
        enableSorting: false,
        meta: { mobile: 'subtitle', label: t('columns.state'), skeleton: { kind: 'text', width: 'w-16' } },
        cell: ({ row: { original } }) => <DestinationState destination={original} />
      },
      {
        id: 'lastSent',
        accessorFn: ({ lastSentAt }) => lastSentAt ?? '',
        header: t('columns.lastSent'),
        size: 150,
        enableSorting: false,
        meta: { mobile: 'subtitle', label: t('columns.lastSent'), skeleton: { kind: 'text', width: 'w-20' } },
        cell: ({ row: { original } }) => (
          <DataGridTime
            value={original.lastSentAt}
            emptyLabel={t('neverSent')}
          />
        )
      }
    ],
    [t, typeName]
  )

  return (
    <Section
      surface='plain'
      aria-label={t('label')}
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
          getRowId={({ id }) => id}
          minWidth='52rem'
          unfilteredCount={destinations.length}
          rowQuickAction={({ original }) => (
            <RowActionButton
              label={t('test.label', { name: original.name })}
              disabled={busy}
              onClick={() => onTest(original)}
            >
              {busyId === original.id ? (
                <IconLoader2
                  aria-hidden
                  className='motion-safe:animate-spin'
                />
              ) : (
                <IconSend aria-hidden />
              )}
            </RowActionButton>
          )}
          rowContextMenu={({ original }) => (
            <>
              <ContextMenuItem
                disabled={busy}
                onSelect={() => onTest(original)}
              >
                <IconSend className='size-4' />
                {t('test.action')}
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => onEdit(original)}>
                <IconPencil className='size-4' />
                {t('edit')}
              </ContextMenuItem>
              <ContextMenuItem
                disabled={busy}
                onSelect={() => onEnabledChange(original, !original.enabled)}
              >
                <IconPower className='size-4' />
                {original.enabled ? t('turnOff') : t('turnOn')}
              </ContextMenuItem>
              <ContextMenuSeparator />
              <ContextMenuItem
                variant='danger'
                disabled={busy}
                onSelect={() => onRemove(original)}
              >
                <IconTrash className='size-4' />
                {t('remove.confirm')}
              </ContextMenuItem>
            </>
          )}
          emptyState={
            <DataGridEmptyState
              title={t('empty.title')}
              description={t('empty.description')}
              actions={[{ label: t('add'), onClick: onAdd, icon: <IconPlus className='size-4' /> }]}
            />
          }
        />
      </DataGridWorkspace>
    </Section>
  )
}
