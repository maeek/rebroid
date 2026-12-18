'use client'

import { useMemo, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Section } from '@/components/ui/section'
import { formatBytes } from '@/lib/format-bytes'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmpty } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { vmGridPrimaryCell } from '../grid/vm-grid-cells'
import { sortInventory } from './inventory-model'
import type { VirtualMachineVolumeList } from '@/shared/contracts/virtual-machines'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import type { SortingState } from '@tanstack/react-table'

export type VolumeRow = VirtualMachineVolumeList['volumes'][number]

/** The volumes of one storage pool. Read-only. */
export const VolumesGrid = ({
  volumes,
  loading = false,
  initialSearch = ''
}: {
  volumes: readonly VolumeRow[]
  loading?: boolean
  /** The volume a link named, shown on its own at first. */
  initialSearch?: string
}) => {
  const t = useTranslations('virtualMachines.admin.volumes.grid')
  const locale = useLocale()
  const [sorting, setSorting] = useState<SortingState>([{ id: 'name', desc: false }])
  const [searchDraft, setSearchDraft] = useState(initialSearch)
  const [search, setSearch] = useState(initialSearch)
  const { rows, searchItems, focusRow } = useLocalGridSearch(
    [...volumes],
    search,
    volume => ({ key: volume.name, title: volume.name, detail: volume.format ?? '' }),
    () => {
      setSearchDraft('')
      setSearch('')
    }
  )
  const sorted = useMemo(
    () =>
      sortInventory(
        rows,
        sorting,
        (volume, id) => (id === 'format' ? (volume.format ?? '') : volume.name),
        new Set(['capacity', 'allocation']),
        (volume, id) => (id === 'capacity' ? (volume.capacityBytes ?? -1) : (volume.allocationBytes ?? -1))
      ),
    [rows, sorting]
  )

  const columns = useMemo<DataGridColumnDef<VolumeRow>[]>(() => {
    const size = (bytes: number | null) =>
      bytes === null ? <DataGridEmpty /> : formatBytes(bytes, { precision: 'compact', locale })
    return [
      {
        id: 'name',
        accessorFn: volume => volume.name,
        header: t('columns.name'),
        size: 320,
        enableHiding: false,
        meta: {
          compactSlot: 'title',
          mobile: 'title',
          label: t('columns.name'),
          cellContentClassName: vmGridPrimaryCell,
          skeleton: { kind: 'text', width: 'w-40' }
        },
        cell: ({ row }) => <span className='truncate font-medium'>{row.original.name}</span>
      },
      {
        id: 'format',
        accessorFn: volume => volume.format ?? '',
        header: t('columns.format'),
        size: 120,
        meta: { mobile: 'subtitle', label: t('columns.format'), skeleton: { kind: 'text', width: 'w-12' } },
        cell: ({ row }) => row.original.format ?? <DataGridEmpty />
      },
      {
        id: 'capacity',
        accessorFn: volume => volume.capacityBytes ?? -1,
        header: t('columns.capacity'),
        size: 130,
        meta: { kind: 'number', label: t('columns.capacity'), skeleton: { kind: 'text', width: 'w-12' } },
        cell: ({ row }) => size(row.original.capacityBytes)
      },
      {
        id: 'allocation',
        accessorFn: volume => volume.allocationBytes ?? -1,
        header: t('columns.allocation'),
        size: 130,
        meta: { kind: 'number', label: t('columns.allocation'), skeleton: { kind: 'text', width: 'w-12' } },
        cell: ({ row }) => size(row.original.allocationBytes)
      }
    ]
  }, [t, locale])

  return (
    <Section
      surface='plain'
      aria-label={t('label')}
    >
      <DataGridWorkspace
        search={{
          value: searchDraft,
          applied: search,
          scope: 'resources',
          placeholder: t('searchPlaceholder'),
          items: searchItems,
          onChange: setSearchDraft,
          onSubmit: setSearch
        }}
        disabled={loading}
      >
        <DataGrid
          loading={loading}
          columns={columns}
          data={sorted}
          fillPage
          focusRow={focusRow}
          getRowId={volume => volume.name}
          sorting={sorting}
          onSortingChange={updater =>
            setSorting(current => (typeof updater === 'function' ? updater(current) : updater))
          }
          minWidth='40rem'
          unfilteredCount={volumes.length}
          emptyState={
            <DataGridEmptyState
              artwork='inventory'
              artworkSize='page'
              title={t('emptyTitle')}
              description={t('emptyDescription')}
            />
          }
        />
      </DataGridWorkspace>
    </Section>
  )
}
