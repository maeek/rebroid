'use client'

import { useMemo, useState } from 'react'
import { IconCopy, IconTrash, IconUpload } from '@tabler/icons-react'
import { useSearchParams } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { RowActionButton } from '@/components/ui/row-actions'
import { Section } from '@/components/ui/section'
import { formatBytes } from '@/lib/format-bytes'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmpty } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { dataGridFilterChips, DataGridFilterSelect } from '@/shared/ui/data-grid/data-grid-filter-select'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import { vmGridPrimaryCell } from '../grid/vm-grid-cells'
import { sortInventory } from './inventory-model'
import { UploadVolumeDialog } from './upload-volume-dialog'
import { DeleteVolumesDialog, useCopyVolumePath, type VolumePool, type VolumeUsers } from './volume-actions'
import type { VirtualMachineVolumeList } from '@/shared/contracts/virtual-machines'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import type { SortingState } from '@tanstack/react-table'

export type VolumeRow = VirtualMachineVolumeList['volumes'][number]

const formatParam = 'format'
const anyFormat = 'all'
const noVolumes: readonly VolumeRow[] = []

/** The `?format=` filter, kept in the address without a navigation. */
const useFormatParam = () => {
  const searchParams = useSearchParams()
  const [format, setFormatState] = useState(() => searchParams.get(formatParam) ?? anyFormat)
  const setFormat = (next: string) => {
    setFormatState(next)
    const url = new URL(window.location.href)
    if (next === anyFormat) url.searchParams.delete(formatParam)
    else url.searchParams.set(formatParam, next)
    window.history.replaceState(window.history.state, '', url)
  }
  return [format, setFormat] as const
}

/** The volumes of one storage pool. Selected volumes can be deleted together; a volume in use asks first. */
export const VolumesGrid = ({
  volumes: listed,
  pool,
  users = {},
  loading = false,
  initialSearch = ''
}: {
  /** Null when they are unknown because the pool is not running. */
  volumes: readonly VolumeRow[] | null
  pool?: VolumePool | null
  users?: VolumeUsers
  loading?: boolean
  /** The volume a link named, shown on its own at first. */
  initialSearch?: string
}) => {
  const t = useTranslations('virtualMachines.admin.volumes.grid')
  const tActions = useTranslations('virtualMachines.admin.volumes.actions')
  const locale = useLocale()
  const volumes = listed ?? noVolumes
  const [sorting, setSorting] = useState<SortingState>([{ id: 'name', desc: false }])
  const [searchDraft, setSearchDraft] = useState(initialSearch)
  const [search, setSearch] = useState(initialSearch)
  const [format, setFormat] = useFormatParam()
  const formats = useMemo(
    () => [...new Set(volumes.map(volume => volume.format).filter((value): value is string => value !== null))].sort(),
    [volumes]
  )
  const filtered = useMemo(
    () => (format === anyFormat ? [...volumes] : volumes.filter(volume => volume.format === format)),
    [volumes, format]
  )
  const { rows, searchItems, focusRow } = useLocalGridSearch(
    filtered,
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

  const rowIds = useMemo(() => sorted.map(volume => ({ id: volume.name })), [sorted])
  const { selectedIds, setSelectedIds, deselect } = useRowSelection(rowIds)
  const selected = useMemo(() => sorted.filter(volume => selectedIds.has(volume.name)), [sorted, selectedIds])
  const [deleting, setDeleting] = useState<readonly string[] | null>(null)
  const copyPath = useCopyVolumePath(pool ?? { path: null })
  const canCopy = pool?.path != null
  const manageable = pool != null
  const [uploading, setUploading] = useState(false)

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
        actions={
          pool ? (
            <Button
              type='button'
              variant='secondary'
              disabled={loading || pool.state === 'inactive'}
              onClick={() => setUploading(true)}
            >
              <IconUpload className='size-4' />
              {tActions('upload')}
            </Button>
          ) : undefined
        }
        filter={{
          title: t('filterTitle'),
          content: (
            <DataGridFilterSelect
              label={t('filters.format')}
              value={format}
              onChange={setFormat}
              allLabel={t('filters.anyFormat')}
              options={formats.map(value => ({ value, label: value }))}
            />
          ),
          active: dataGridFilterChips([
            {
              id: 'format',
              label: t('filters.format'),
              value: format,
              valueLabel: format,
              onClear: () => setFormat(anyFormat)
            }
          ]),
          onReset: () => setFormat(anyFormat)
        }}
        selection={
          manageable
            ? {
                count: selected.length,
                actions: (
                  <Button
                    type='button'
                    variant='danger-ghost'
                    onClick={() => setDeleting(selected.map(volume => volume.name))}
                  >
                    <IconTrash className='size-4' />
                    {tActions('delete')}
                  </Button>
                )
              }
            : undefined
        }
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
          selection={
            manageable ? { selectAllLimit: 1000, selectedIds, onSelectedIdsChange: setSelectedIds } : undefined
          }
          rowQuickAction={
            manageable
              ? ({ original: volume }) => (
                  <>
                    {canCopy ? (
                      <RowActionButton
                        label={tActions('rowCopy', { name: volume.name })}
                        onClick={() => void copyPath(volume.name)}
                      >
                        <IconCopy className='size-4' />
                      </RowActionButton>
                    ) : null}
                    <RowActionButton
                      label={tActions('rowDelete', { name: volume.name })}
                      onClick={() => setDeleting([volume.name])}
                    >
                      <IconTrash className='size-4' />
                    </RowActionButton>
                  </>
                )
              : undefined
          }
          rowContextMenu={
            manageable
              ? ({ original: volume }) => {
                  const bulk = selectedIds.has(volume.name) && selected.length > 1
                  return (
                    <>
                      {canCopy ? (
                        <>
                          <ContextMenuItem onSelect={() => void copyPath(volume.name)}>
                            <IconCopy className='size-4' />
                            {tActions('copyPath')}
                          </ContextMenuItem>
                          <ContextMenuSeparator />
                        </>
                      ) : null}
                      <ContextMenuItem
                        variant='danger'
                        onSelect={() => setDeleting(bulk ? selected.map(row => row.name) : [volume.name])}
                      >
                        <IconTrash className='size-4' />
                        {bulk ? tActions('bulkDelete', { count: String(selected.length) }) : tActions('delete')}
                      </ContextMenuItem>
                    </>
                  )
                }
              : undefined
          }
          unfilteredCount={volumes.length}
          emptyState={
            <DataGridEmptyState
              artwork='inventory'
              artworkSize='page'
              title={listed ? t('emptyTitle') : t('unknownTitle')}
              description={listed ? t('emptyDescription') : t('unknownDescription')}
            />
          }
        />
      </DataGridWorkspace>
      {pool ? (
        <UploadVolumeDialog
          open={uploading}
          pool={pool}
          onOpenChange={setUploading}
        />
      ) : null}
      {pool ? (
        <DeleteVolumesDialog
          pool={pool}
          names={deleting}
          users={users}
          onDeleted={names => deselect(new Set(names))}
          onClose={() => setDeleting(null)}
        />
      ) : null}
    </Section>
  )
}
