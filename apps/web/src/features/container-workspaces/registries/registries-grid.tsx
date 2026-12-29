'use client'

import { useMemo } from 'react'
import { IconPencil, IconRefresh, IconTrash } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { RowActionButton } from '@/components/ui/row-actions'
import { Section } from '@/components/ui/section'
import { useFormatters } from '@/lib/use-formatters'
import { cn } from '@/lib/utils'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import { ResourceNameCell } from '@/shared/ui/resource-tile/resource-tile'
import type { WorkspaceRegistries, WorkspaceRegistry } from '@/shared/contracts/container-workspaces'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

/** `registry` is null for the images that come with Rebroid. */
type Row = { id: string; name: string; source: string; images: number; registry: WorkspaceRegistry | null }

const builtInId = 'built-in'

export const RegistriesGrid = ({
  registries: { builtInImages, registries },
  loading = false,
  busyIds,
  onRefresh,
  onRefreshAll,
  onEdit,
  onDelete
}: {
  registries: WorkspaceRegistries
  loading?: boolean
  /** The registries whose files are being read. */
  busyIds: ReadonlySet<string>
  onRefresh: (registry: WorkspaceRegistry) => void
  /** Resolves with the ids that were read. */
  onRefreshAll: (registries: readonly WorkspaceRegistry[]) => Promise<ReadonlySet<string>>
  onEdit: (registry: WorkspaceRegistry) => void
  onDelete: (registries: readonly WorkspaceRegistry[]) => void
}) => {
  const t = useTranslations('workspaceTemplates.registries')
  const tNavigation = useTranslations('shell.navigation.pages')
  const formatters = useFormatters()

  const all = useMemo<Row[]>(
    () => [
      { id: builtInId, name: t('builtIn'), source: 'linuxserver.io', images: builtInImages, registry: null },
      ...registries.map(registry => ({
        id: registry.id,
        name: registry.name,
        source: registry.url,
        images: registry.images,
        registry
      }))
    ],
    [builtInImages, registries, t]
  )
  const { rows, focusRow, search } = useLocalGridSearch(all, ({ id, name, source }) => ({
    key: id,
    title: name,
    detail: source,
    keywords: `${name} ${source}`
  }))
  const { selectedIds, setSelectedIds, deselect } = useRowSelection(rows)
  const selected = rows.flatMap(({ id, registry }) => (registry && selectedIds.has(id) ? [registry] : []))
  const busy = busyIds.size > 0
  const refreshLabel = t('bulk.refresh', { count: selected.length })
  const deleteLabel = t('bulk.delete', { count: selected.length })
  const refreshSelected = () => void onRefreshAll(selected).then(read => deselect(read))

  const columns = useMemo<DataGridColumnDef<Row>[]>(
    () => [
      {
        id: 'name',
        accessorFn: ({ name }) => name,
        header: t('columns.name'),
        size: 220,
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
            type='imageRegistry'
            name={original.name}
          />
        )
      },
      {
        id: 'source',
        accessorFn: ({ source }) => source,
        header: t('columns.source'),
        size: 380,
        enableSorting: false,
        meta: { mobile: 'subtitle', label: t('columns.source'), skeleton: { kind: 'text', width: 'w-48' } },
        cell: ({ row: { original } }) => <span className='block truncate'>{original.source}</span>
      },
      {
        id: 'images',
        accessorFn: ({ images }) => images,
        header: t('columns.images'),
        size: 100,
        enableSorting: false,
        meta: { mobile: 'hidden', label: t('columns.images'), skeleton: { kind: 'text', width: 'w-8' } },
        cell: ({ row: { original } }) => <span className='tabular-nums'>{original.images}</span>
      },
      {
        id: 'updated',
        accessorFn: ({ registry }) => registry?.refreshedAt ?? '',
        header: t('columns.updated'),
        size: 200,
        enableSorting: false,
        meta: { mobile: 'hidden', label: t('columns.updated'), skeleton: { kind: 'text', width: 'w-24' } },
        cell: ({ row: { original } }) =>
          original.registry ? (
            <span className='block truncate'>{formatters.dateTime(original.registry.refreshedAt)}</span>
          ) : (
            <span className='block truncate text-foreground-muted'>{t('withRebroid')}</span>
          )
      }
    ],
    [formatters, t]
  )

  return (
    <Section
      surface='plain'
      aria-label={tNavigation('imageRegistries')}
    >
      <DataGridWorkspace
        search={{
          ...search,
          scope: 'resources',
          placeholder: t('search')
        }}
        disabled={loading}
        selection={{
          count: selected.length,
          bulkActions: [
            {
              id: 'refresh',
              icon: IconRefresh,
              label: refreshLabel,
              menuLabel: refreshLabel,
              disabled: busy,
              onSelect: refreshSelected
            },
            {
              id: 'delete',
              icon: IconTrash,
              label: deleteLabel,
              menuLabel: deleteLabel,
              tone: 'danger',
              disabled: busy,
              onSelect: () => onDelete(selected)
            }
          ]
        }}
      >
        <DataGrid
          loading={loading}
          columns={columns}
          data={rows}
          fillPage
          focusRow={focusRow}
          getRowId={({ id }) => id}
          selection={{
            disabled: loading || busy,
            canSelectId: id => id !== builtInId,
            selectedIds,
            onSelectedIdsChange: setSelectedIds
          }}
          minWidth='52rem'
          unfilteredCount={all.length}
          rowQuickAction={({ original: { registry } }) =>
            registry ? (
              <RowActionButton
                label={t('refresh', { name: registry.name })}
                disabled={busy}
                onClick={() => onRefresh(registry)}
              >
                <IconRefresh
                  aria-hidden
                  className={cn(busyIds.has(registry.id) && 'motion-safe:animate-spin')}
                />
              </RowActionButton>
            ) : null
          }
          rowContextMenu={({ original: { registry } }) =>
            registry ? (
              <>
                <ContextMenuItem
                  disabled={busy}
                  onSelect={() => onRefresh(registry)}
                >
                  <IconRefresh className='size-4' />
                  {t('refreshAction')}
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => onEdit(registry)}>
                  <IconPencil className='size-4' />
                  {t('editAction')}
                </ContextMenuItem>
                <ContextMenuSeparator />
                <ContextMenuItem
                  variant='danger'
                  disabled={busy}
                  onSelect={() => onDelete([registry])}
                >
                  <IconTrash className='size-4' />
                  {t('deleteAction')}
                </ContextMenuItem>
              </>
            ) : null
          }
        />
      </DataGridWorkspace>
    </Section>
  )
}
