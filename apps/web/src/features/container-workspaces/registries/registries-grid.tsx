'use client'

import { useMemo } from 'react'
import { IconPencil, IconRefresh, IconTrash } from '@tabler/icons-react'
import { useTranslations } from 'next-intl'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { RowActionButton } from '@/components/ui/row-actions'
import { Section } from '@/components/ui/section'
import { useFormatters } from '@/lib/use-formatters'
import { cn } from '@/lib/utils'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import type { WorkspaceRegistries, WorkspaceRegistry } from '@/shared/contracts/container-workspaces'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

/** `registry` is null for the images that come with Rebroid. */
type Row = { id: string; name: string; source: string; images: number; registry: WorkspaceRegistry | null }

const builtInId = 'built-in'

export const RegistriesGrid = ({
  registries: { builtInImages, registries },
  loading = false,
  busyId,
  onRefresh,
  onEdit,
  onDelete
}: {
  registries: WorkspaceRegistries
  loading?: boolean
  /** The registry whose file is being read. */
  busyId: string | null
  onRefresh: (registry: WorkspaceRegistry) => void
  onEdit: (registry: WorkspaceRegistry) => void
  onDelete: (registry: WorkspaceRegistry) => void
}) => {
  const t = useTranslations('workspaceTemplates.registries')
  const tNavigation = useTranslations('shell.navigation.pages')
  const formatters = useFormatters()

  const rows = useMemo<Row[]>(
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
          skeleton: { kind: 'text', width: 'w-28' }
        },
        cell: ({ row: { original } }) => <span className='block truncate font-medium'>{original.name}</span>
      },
      {
        id: 'source',
        accessorFn: ({ source }) => source,
        header: t('columns.source'),
        size: 380,
        enableSorting: false,
        meta: { mobile: 'subtitle', label: t('columns.source'), skeleton: { kind: 'text', width: 'w-48' } },
        cell: ({ row: { original } }) => (
          <span
            className='block truncate'
            title={original.source}
          >
            {original.source}
          </span>
        )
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
      <DataGrid
        loading={loading}
        columns={columns}
        data={rows}
        fillPage
        getRowId={({ id }) => id}
        minWidth='52rem'
        rowQuickAction={({ original: { registry } }) =>
          registry ? (
            <RowActionButton
              label={t('refresh', { name: registry.name })}
              disabled={busyId !== null}
              onClick={() => onRefresh(registry)}
            >
              <IconRefresh
                aria-hidden
                className={cn(busyId === registry.id && 'motion-safe:animate-spin')}
              />
            </RowActionButton>
          ) : null
        }
        rowContextMenu={({ original: { registry } }) =>
          registry ? (
            <>
              <ContextMenuItem
                disabled={busyId !== null}
                onSelect={() => onRefresh(registry)}
              >
                <IconRefresh className='size-4' />
                {t('refreshAction')}
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => onEdit(registry)}>
                <IconPencil className='size-4' />
                {t('editAction')}
              </ContextMenuItem>
              <ContextMenuItem
                className='text-danger focus:text-danger'
                onSelect={() => onDelete(registry)}
              >
                <IconTrash className='size-4' />
                {t('deleteAction')}
              </ContextMenuItem>
            </>
          ) : null
        }
      />
    </Section>
  )
}
