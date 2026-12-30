'use client'

import { useMemo, useState } from 'react'
import {
  IconPlayerPlayFilled,
  IconPlayerStopFilled,
  IconToggleLeft,
  IconToggleRight,
  IconTrash,
  IconUpload
} from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { Section } from '@/components/ui/section'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmpty } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { dataGridFilterChips, DataGridFilterSelect } from '@/shared/ui/data-grid/data-grid-filter-select'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { hostColumn } from '@/shared/ui/data-grid/host-column'
import { useGridDetails } from '@/shared/ui/data-grid/use-grid-details'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import { HostName } from '@/shared/ui/host-name'
import { ResourceDetail, ResourceNameCell } from '@/shared/ui/resource-tile/resource-tile'
import { vmGridPrimaryCell, VmOpenMenuItem, VmRowOpenAction, VmStateStatus } from '../grid/vm-grid-cells'
import { AutostartContext, autostartColumn } from './autostart-cell'
import { CapacityText } from './capacity-bar'
import {
  allHosts,
  hostIsAway,
  hostNameOf,
  poolAllocationShare,
  poolHref,
  poolStateTone,
  type HostRead
} from './inventory-model'
import {
  DeactivatePoolsDialog,
  poolChangeApplies,
  RemovePoolDialog,
  usePoolActions,
  type PoolChange,
  type PoolTarget
} from './pool-actions'
import { UploadVolumeDialog } from './upload-volume-dialog'
import type { VirtualMachineStoragePoolList } from '@/shared/contracts/virtual-machines'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

export type PoolRow = VirtualMachineStoragePoolList['pools'][number]

const poolKey = (pool: Pick<PoolRow, 'hostId' | 'uuid'>) => `${pool.hostId}/${pool.uuid}`

const changeIcons = {
  activate: IconPlayerPlayFilled,
  deactivate: IconPlayerStopFilled,
  autostartOn: IconToggleRight,
  autostartOff: IconToggleLeft
} as const satisfies Record<PoolChange, unknown>

const changes: readonly PoolChange[] = ['activate', 'deactivate', 'autostartOn', 'autostartOff']

/** The storage of every host that answered. A row opens its page; selected ones can be changed together. */
export const StoragePoolsGrid = ({
  reads,
  initialHost = allHosts,
  loading = false,
  outdated = false
}: {
  reads: readonly HostRead<VirtualMachineStoragePoolList>[]
  initialHost?: string
  loading?: boolean
  /** The rows are from an earlier visit: they show, and their actions wait. */
  outdated?: boolean
}) => {
  const t = useTranslations('virtualMachines.admin.pools.grid')
  const details = useGridDetails()
  const tActions = useTranslations('virtualMachines.admin.pools.actions')
  const tRemove = useTranslations('virtualMachines.admin.pools.remove')
  const tVolumes = useTranslations('virtualMachines.admin.volumes.actions')
  const router = useRouter()
  const [chosenHost, setHost] = useState<string>()
  // Which host the address means is known once the hosts are read.
  const host = chosenHost ?? initialHost
  const pools = useMemo(() => reads.flatMap(read => read.list?.pools ?? []), [reads])
  const filtered = useMemo(
    () => (host === allHosts ? pools : pools.filter(pool => pool.hostId === host)),
    [pools, host]
  )
  const { rows, focusRow, search } = useLocalGridSearch(filtered, pool => ({
    key: `${pool.hostId}/${pool.uuid}`,
    title: pool.name,
    detail: hostNameOf(reads, pool.hostId),
    keywords: [pool.name, hostNameOf(reads, pool.hostId), pool.type, pool.path].filter(Boolean).join(' ')
  }))
  const rowIds = useMemo(() => rows.map(pool => ({ id: poolKey(pool) })), [rows])
  const { selectedIds, setSelectedIds, deselect } = useRowSelection(rowIds)
  const selected = useMemo(() => rows.filter(pool => selectedIds.has(poolKey(pool))), [rows, selectedIds])
  const { change, pending } = usePoolActions()
  const [deactivating, setDeactivating] = useState<readonly PoolRow[] | null>(null)
  const [removing, setRemoving] = useState<PoolRow | null>(null)
  // The storage stays while its dialog closes.
  const [upload, setUpload] = useState<{ pool: PoolRow; open: boolean } | null>(null)
  const applicable = (list: readonly PoolRow[], kind: PoolChange) => list.filter(pool => poolChangeApplies(pool, kind))
  const deselectChanged = (changed: readonly PoolTarget[]) => deselect(new Set(changed.map(poolKey)))
  const run = (list: readonly PoolRow[], kind: PoolChange) => {
    if (kind === 'deactivate') setDeactivating(applicable(list, kind))
    else void change(list, kind).then(deselectChanged)
  }

  const setAutostart = async (target: Pick<PoolRow, 'hostId' | 'uuid'>, enabled: boolean) => {
    const pool = pools.find(item => poolKey(item) === poolKey(target))
    if (pool) await change([pool], enabled ? 'autostartOn' : 'autostartOff')
  }

  const columns = useMemo<DataGridColumnDef<PoolRow>[]>(
    () => [
      ...(reads.length > 1
        ? [
            hostColumn<PoolRow>({
              label: t('columns.host'),
              hostOf: ({ hostId }) => ({ hostId, name: hostNameOf(reads, hostId) })
            })
          ]
        : []),
      {
        id: 'name',
        accessorFn: pool => pool.name,
        header: t('columns.name'),
        size: 150,
        enableHiding: false,
        meta: {
          compactSlot: 'title',
          mobile: 'title',
          label: t('columns.name'),
          cellContentClassName: vmGridPrimaryCell,
          skeleton: { kind: 'stacked', tile: true }
        },
        cell: ({ row }) => (
          <ResourceNameCell
            type='storagePool'
            href={poolHref(row.original)}
            name={row.original.name}
            detail={row.original.path ? <ResourceDetail code>{row.original.path}</ResourceDetail> : undefined}
          />
        )
      },
      {
        id: 'type',
        accessorFn: pool => pool.type ?? '',
        header: t('columns.type'),
        size: 100,
        meta: { mobile: 'hidden', label: t('columns.type'), skeleton: { kind: 'text', width: 'w-12' } },
        cell: ({ row }) => (row.original.type ? t(`type.${row.original.type}`) : <DataGridEmpty />)
      },
      {
        id: 'state',
        accessorFn: pool => pool.state,
        header: t('columns.state'),
        size: 110,
        meta: {
          kind: 'status',
          mobile: 'subtitle',
          label: t('columns.state'),
          skeleton: { kind: 'badge' }
        },
        cell: ({ row }) => (
          <VmStateStatus
            tone={poolStateTone(row.original.state)}
            label={t(`state.${row.original.state}`)}
          />
        )
      },
      autostartColumn(t('columns.autostart')),
      {
        id: 'capacity',
        accessorFn: pool => poolAllocationShare(pool) ?? -1,
        header: t('columns.capacity'),
        size: 320,
        meta: { mobile: 'subtitle', label: t('columns.capacity'), skeleton: { kind: 'text', width: 'w-48' } },
        cell: ({ row }) => (
          <CapacityText
            capacityBytes={row.original.capacityBytes}
            allocationBytes={row.original.allocationBytes}
            availableBytes={row.original.availableBytes}
          />
        )
      }
    ],
    [reads, t]
  )

  return (
    <Section
      surface='plain'
      aria-label={t('label')}
    >
      <AutostartContext
        value={{ working: pending, isAway: hostId => hostIsAway(reads, hostId), onChange: setAutostart }}
      >
        <DataGridWorkspace
          cards='vm-pools'
          search={{
            ...search,
            scope: 'resources',
            placeholder: t('searchPlaceholder')
          }}
          filter={{
            title: t('filterTitle'),
            content: (
              <DataGridFilterSelect
                label={t('filters.host')}
                value={host}
                onChange={setHost}
                allLabel={t('filters.anyHost')}
                options={reads.map(read => ({
                  value: read.hostId,
                  label: (
                    <HostName
                      hostId={read.hostId}
                      name={read.name}
                    />
                  )
                }))}
              />
            ),
            active: dataGridFilterChips([
              {
                id: 'host',
                label: t('filters.host'),
                value: host,
                valueLabel: hostNameOf(reads, host),
                onClear: () => setHost(allHosts)
              }
            ]),
            onReset: () => setHost(allHosts)
          }}
          selection={{
            count: selected.length,
            bulkActions: changes.map(kind => {
              const count = applicable(selected, kind).length
              return {
                id: kind,
                icon: changeIcons[kind],
                label: tActions(kind),
                menuLabel: tActions(`bulk.${kind}`, { count: String(count) }),
                iconOnly: kind.startsWith('autostart'),
                disabled: pending || count === 0,
                onSelect: () => run(selected, kind)
              }
            })
          }}
        >
          <DataGrid
            loading={loading}
            outdated={outdated}
            columns={columns}
            data={rows}
            fillPage
            focusRow={focusRow}
            getRowId={poolKey}
            rowDetails={{ state: details, getLabel: pool => pool.name, getHref: poolHref }}
            sorting={[{ id: 'name', desc: false }]}
            minWidth='64rem'
            rowActivation={{
              getLabel: pool => t('rowOpen', { name: pool.name }),
              onActivate: pool => router.push(poolHref(pool))
            }}
            rowQuickAction={({ original: pool }) => (
              <VmRowOpenAction
                label={t('rowOpen', { name: pool.name })}
                href={poolHref(pool)}
              />
            )}
            selection={{ selectAllLimit: 1000, selectedIds, onSelectedIdsChange: setSelectedIds }}
            rowContextMenu={({ original: pool }) => (
              <>
                <VmOpenMenuItem
                  label={t('rowOpen', { name: pool.name })}
                  href={poolHref(pool)}
                />
                {changes
                  .filter(kind => poolChangeApplies(pool, kind))
                  .map(kind => {
                    const Icon = changeIcons[kind]
                    return (
                      <ContextMenuItem
                        key={kind}
                        disabled={pending || (kind.startsWith('autostart') && hostIsAway(reads, pool.hostId))}
                        onSelect={() => run([pool], kind)}
                      >
                        <Icon className='size-4' />
                        {tActions(kind)}
                      </ContextMenuItem>
                    )
                  })}
                {pool.state === 'inactive' ? null : (
                  <ContextMenuItem onSelect={() => setUpload({ pool, open: true })}>
                    <IconUpload className='size-4' />
                    {tVolumes('upload')}
                  </ContextMenuItem>
                )}
                <ContextMenuSeparator />
                <ContextMenuItem
                  variant='danger'
                  disabled={pending}
                  disabledReason={pool.state === 'inactive' ? null : tRemove('activeDescription')}
                  onSelect={() => setRemoving(pool)}
                >
                  <IconTrash className='size-4' />
                  {tActions('remove')}
                </ContextMenuItem>
              </>
            )}
            unfilteredCount={pools.length}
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
      </AutostartContext>
      <DeactivatePoolsDialog
        pools={deactivating}
        onDeactivated={deselectChanged}
        onClose={() => setDeactivating(null)}
      />
      <RemovePoolDialog
        pool={removing}
        hostName={removing ? hostNameOf(reads, removing.hostId) : ''}
        onClose={() => setRemoving(null)}
      />
      {upload ? (
        <UploadVolumeDialog
          key={poolKey(upload.pool)}
          pool={upload.pool}
          open={upload.open}
          onOpenChange={open => setUpload({ ...upload, open })}
        />
      ) : null}
    </Section>
  )
}
