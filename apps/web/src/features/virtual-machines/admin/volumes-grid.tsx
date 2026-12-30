'use client'

import { useMemo, useState } from 'react'
import { isDiscImageName } from '@rebroid/core/virtual-machines/limits'
import { IconCopy, IconDisc, IconDiscOff, IconDownload, IconTrash, IconUpload } from '@tabler/icons-react'
import { useLocale, useTranslations } from 'next-intl'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { RowActionButton } from '@/components/ui/row-actions'
import { Section } from '@/components/ui/section'
import { formatBytes } from '@/lib/format-bytes'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmpty } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { dataGridAllFilterValue, dataGridFilterValueOptions } from '@/shared/ui/data-grid/data-grid-filter-select'
import { dataGridFilters } from '@/shared/ui/data-grid/data-grid-filters'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useAddressFilters } from '@/shared/ui/data-grid/use-address-filters'
import { useAddressGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import { ResourceDetail, ResourceNameCell } from '@/shared/ui/resource-tile/resource-tile'
import { vmGridPrimaryCell } from '../grid/vm-grid-cells'
import { DownloadGuestToolsDialog, useGuestToolsApproval } from './guest-tools-actions'
import { UploadVolumeDialog } from './upload-volume-dialog'
import { DeleteVolumesDialog, useCopyVolumePath, type VolumePool, type VolumeUsers } from './volume-actions'
import type { VirtualMachineVolumeList } from '@/shared/contracts/virtual-machines'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

export type VolumeRow = VirtualMachineVolumeList['volumes'][number] & {
  /** Everyone who can see a machine of the host may insert this disc. */
  isGuestTools?: boolean
}

const filterChoices = { format: null }
const noVolumes: readonly VolumeRow[] = []
/** Unique in the storage that the page shows. */
const volumeId = ({ name }: VolumeRow) => name
const nameOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

/** The volumes of one storage pool. Selected volumes can be deleted together; a volume in use asks first. */
export const VolumesGrid = ({
  volumes: listed,
  pool,
  users,
  loading = false
}: {
  /** Null when they are unknown because the pool is not running. */
  volumes: readonly VolumeRow[] | null
  pool?: VolumePool | null
  /** Undefined while they are read. Deleting a volume waits for them, because it asks about those in use. */
  users?: VolumeUsers
  loading?: boolean
}) => {
  const t = useTranslations('virtualMachines.admin.volumes.grid')
  const tActions = useTranslations('virtualMachines.admin.volumes.actions')
  const locale = useLocale()
  const volumes = listed ?? noVolumes
  const { filters, setFilters, resetFilters } = useAddressFilters(filterChoices)
  const { format } = filters
  const formats = useMemo(
    () => [...new Set(volumes.map(volume => volume.format).filter((value): value is string => value !== null))].sort(),
    [volumes]
  )
  const filtered = useMemo(
    () => (format === dataGridAllFilterValue ? [...volumes] : volumes.filter(volume => volume.format === format)),
    [volumes, format]
  )
  const { rows, focusRow, search } = useAddressGridSearch(filtered, volume => ({
    key: volume.name,
    title: volume.name,
    detail: volume.format ?? ''
  }))
  const { selectedIds, selected, setSelectedIds, deselect } = useRowSelection(rows, volumeId)
  const [deleting, setDeleting] = useState<readonly string[] | null>(null)
  const copyPath = useCopyVolumePath(pool ?? { path: null })
  const canCopy = pool?.path != null
  const manageable = pool != null
  const [uploading, setUploading] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const tTools = useTranslations('virtualMachines.admin.volumes.guestTools')
  const approval = useGuestToolsApproval(pool ?? null)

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
          cellContentClassName: vmGridPrimaryCell,
          skeleton: { kind: 'stacked', tile: true }
        },
        cell: ({ row }) => (
          <ResourceNameCell
            type='volume'
            name={row.original.name}
            detail={
              row.original.format || row.original.isGuestTools ? (
                <>
                  {row.original.format ? <ResourceDetail>{row.original.format}</ResourceDetail> : null}
                  {row.original.isGuestTools ? <Badge variant='neutral'>{tTools('badge')}</Badge> : null}
                </>
              ) : undefined
            }
          />
        )
      },
      {
        id: 'capacity',
        accessorFn: volume => volume.capacityBytes ?? -1,
        header: t('columns.capacity'),
        size: 130,
        meta: { kind: 'number', skeleton: { kind: 'text', width: 'w-12' } },
        cell: ({ row }) => size(row.original.capacityBytes)
      },
      {
        id: 'allocation',
        accessorFn: volume => volume.allocationBytes ?? -1,
        header: t('columns.allocation'),
        size: 130,
        meta: { kind: 'number', skeleton: { kind: 'text', width: 'w-12' } },
        cell: ({ row }) => size(row.original.allocationBytes)
      }
    ]
  }, [t, tTools, locale])

  return (
    <Section
      surface='plain'
      aria-label={t('label')}
    >
      <DataGridWorkspace
        search={{
          ...search,
          scope: 'resources',
          placeholder: t('searchPlaceholder')
        }}
        actions={
          pool ? (
            <>
              <Button
                type='button'
                variant='secondary'
                disabled={loading || pool.state === 'inactive'}
                onClick={() => setDownloading(true)}
              >
                <IconDownload className='size-4' />
                {tTools('download')}
              </Button>
              <Button
                type='button'
                variant='secondary'
                disabled={loading || pool.state === 'inactive'}
                onClick={() => setUploading(true)}
              >
                <IconUpload className='size-4' />
                {tActions('upload')}
              </Button>
            </>
          ) : undefined
        }
        filter={dataGridFilters(
          [
            {
              id: 'format',
              label: t('filters.format'),
              allLabel: t('filters.anyFormat'),
              value: format,
              onChange: value => setFilters({ format: value }),
              options: dataGridFilterValueOptions(formats)
            }
          ],
          { title: t('filterTitle'), onReset: resetFilters }
        )}
        selection={
          manageable
            ? {
                count: selected.length,
                bulkActions: [
                  {
                    id: 'delete',
                    icon: IconTrash,
                    label: tActions('delete'),
                    menuLabel: tActions('bulkDelete', { count: String(selected.length) }),
                    tone: 'danger',
                    // The dialog lists these names, and the host returns its volumes in no useful order.
                    onSelect: () => setDeleting(selected.map(volume => volume.name).toSorted(nameOrder.compare))
                  }
                ]
              }
            : undefined
        }
      >
        <DataGrid
          loading={loading}
          outdated={!loading && users === undefined}
          columns={columns}
          data={rows}
          fillPage
          focusRow={focusRow}
          getRowId={volumeId}
          sorting={[{ id: 'name', desc: false }]}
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
                      {isDiscImageName(volume.name) ? (
                        <>
                          <ContextMenuItem
                            disabled={approval.pending}
                            onSelect={() => void approval.set(volume.name, !volume.isGuestTools)}
                          >
                            {volume.isGuestTools ? <IconDiscOff className='size-4' /> : <IconDisc className='size-4' />}
                            {tTools(volume.isGuestTools ? 'withdraw' : 'approve')}
                          </ContextMenuItem>
                          <ContextMenuSeparator />
                        </>
                      ) : null}
                      <ContextMenuItem
                        variant='danger'
                        onSelect={() => setDeleting([volume.name])}
                      >
                        <IconTrash className='size-4' />
                        {tActions('delete')}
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
        <DownloadGuestToolsDialog
          open={downloading}
          pool={pool}
          onOpenChange={setDownloading}
        />
      ) : null}
      {pool ? (
        <UploadVolumeDialog
          open={uploading}
          pool={pool}
          onOpenChange={setUploading}
        />
      ) : null}
      {pool && users ? (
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
