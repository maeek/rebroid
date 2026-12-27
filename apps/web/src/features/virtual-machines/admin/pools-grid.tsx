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
import { Button } from '@/components/ui/button'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { Section } from '@/components/ui/section'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmpty } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { dataGridFilterChips, DataGridFilterSelect } from '@/shared/ui/data-grid/data-grid-filter-select'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import {
  vmGridPrimaryCell,
  VmNameCell,
  VmOpenMenuItem,
  vmResourceIcons,
  VmRowOpenAction,
  VmStateStatus
} from '../grid/vm-grid-cells'
import { CapacityText } from './capacity-bar'
import {
  allHosts,
  hostNameOf,
  poolAllocationShare,
  poolHref,
  poolStateTone,
  sortInventory,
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
import type { SortingState } from '@tanstack/react-table'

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
  loading = false
}: {
  reads: readonly HostRead<VirtualMachineStoragePoolList>[]
  initialHost?: string
  loading?: boolean
}) => {
  const t = useTranslations('virtualMachines.admin.pools.grid')
  const tActions = useTranslations('virtualMachines.admin.pools.actions')
  const tRemove = useTranslations('virtualMachines.admin.pools.remove')
  const tVolumes = useTranslations('virtualMachines.admin.volumes.actions')
  const router = useRouter()
  const [sorting, setSorting] = useState<SortingState>([{ id: 'name', desc: false }])
  const [searchDraft, setSearchDraft] = useState('')
  const [search, setSearch] = useState('')
  const [host, setHost] = useState(initialHost)
  const pools = useMemo(() => reads.flatMap(read => read.list?.pools ?? []), [reads])
  const filtered = useMemo(
    () => (host === allHosts ? pools : pools.filter(pool => pool.hostId === host)),
    [pools, host]
  )
  const { rows, searchItems, focusRow } = useLocalGridSearch(
    filtered,
    search,
    pool => ({
      key: `${pool.hostId}/${pool.uuid}`,
      title: pool.name,
      detail: hostNameOf(reads, pool.hostId),
      keywords: [pool.name, hostNameOf(reads, pool.hostId), pool.type, pool.path].filter(Boolean).join(' ')
    }),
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
        (pool, id) => {
          if (id === 'host') return hostNameOf(reads, pool.hostId)
          if (id === 'type') return pool.type ?? ''
          if (id === 'path') return pool.path ?? ''
          if (id === 'state') return pool.state
          return pool.name
        },
        new Set(['autostart', 'capacity']),
        (pool, id) => (id === 'capacity' ? (poolAllocationShare(pool) ?? -1) : Number(pool.autostart))
      ),
    [rows, sorting, reads]
  )

  const rowIds = useMemo(() => sorted.map(pool => ({ id: poolKey(pool) })), [sorted])
  const { selectedIds, setSelectedIds, deselect } = useRowSelection(rowIds)
  const selected = useMemo(() => sorted.filter(pool => selectedIds.has(poolKey(pool))), [sorted, selectedIds])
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

  const columns = useMemo<DataGridColumnDef<PoolRow>[]>(
    () => [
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
          skeleton: { kind: 'text', width: 'w-28' }
        },
        cell: ({ row }) => (
          <VmNameCell
            icon={vmResourceIcons.pool}
            href={poolHref(row.original)}
            name={row.original.name}
          />
        )
      },
      {
        id: 'host',
        accessorFn: pool => hostNameOf(reads, pool.hostId),
        header: t('columns.host'),
        size: 110,
        meta: { mobile: 'subtitle', label: t('columns.host'), skeleton: { kind: 'text', width: 'w-20' } },
        cell: ({ row }) => <span className='truncate'>{hostNameOf(reads, row.original.hostId)}</span>
      },
      {
        id: 'type',
        accessorFn: pool => pool.type ?? '',
        header: t('columns.type'),
        size: 100,
        meta: { mobile: 'subtitle', label: t('columns.type'), skeleton: { kind: 'text', width: 'w-12' } },
        cell: ({ row }) => (row.original.type ? t(`type.${row.original.type}`) : <DataGridEmpty />)
      },
      {
        id: 'path',
        accessorFn: pool => pool.path ?? '',
        header: t('columns.path'),
        size: 170,
        meta: { mobile: 'hidden', label: t('columns.path'), skeleton: { kind: 'text', width: 'w-40' } },
        cell: ({ row }) =>
          row.original.path ? (
            <span className='truncate font-mono text-xs'>{row.original.path}</span>
          ) : (
            <DataGridEmpty />
          )
      },
      {
        id: 'state',
        accessorFn: pool => pool.state,
        header: t('columns.state'),
        size: 110,
        meta: {
          kind: 'status',
          compactSlot: 'status',
          mobile: 'trailing',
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
      {
        id: 'autostart',
        accessorFn: pool => pool.autostart,
        header: t('columns.autostart'),
        size: 100,
        meta: { mobile: 'hidden', label: t('columns.autostart'), skeleton: { kind: 'text', width: 'w-8' } },
        cell: ({ row }) => (
          <span className={row.original.autostart ? undefined : 'text-foreground-muted'}>
            {t(row.original.autostart ? 'yes' : 'no')}
          </span>
        )
      },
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
        filter={{
          title: t('filterTitle'),
          content: (
            <DataGridFilterSelect
              label={t('filters.host')}
              value={host}
              onChange={setHost}
              allLabel={t('filters.anyHost')}
              options={reads.map(read => ({ value: read.hostId, label: read.name }))}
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
          actions: (
            <>
              {changes.map(kind => {
                const Icon = changeIcons[kind]
                const count = applicable(selected, kind).length
                const iconOnly = kind.startsWith('autostart')
                return (
                  <Button
                    key={kind}
                    type='button'
                    variant='ghost'
                    size={iconOnly ? 'icon-md' : undefined}
                    aria-label={iconOnly ? tActions(kind) : undefined}
                    title={iconOnly ? tActions(kind) : undefined}
                    disabled={pending || count === 0}
                    onClick={() => run(selected, kind)}
                  >
                    <Icon className='size-4' />
                    {iconOnly ? null : tActions(kind)}
                  </Button>
                )
              })}
            </>
          )
        }}
      >
        <DataGrid
          loading={loading}
          columns={columns}
          data={sorted}
          fillPage
          focusRow={focusRow}
          getRowId={poolKey}
          sorting={sorting}
          onSortingChange={updater =>
            setSorting(current => (typeof updater === 'function' ? updater(current) : updater))
          }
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
          rowContextMenu={({ original: pool }) => {
            const bulk = selectedIds.has(poolKey(pool)) && selected.length > 1
            return (
              <>
                {bulk ? (
                  <>
                    {changes.map(kind => {
                      const Icon = changeIcons[kind]
                      const count = applicable(selected, kind).length
                      return (
                        <ContextMenuItem
                          key={kind}
                          disabled={pending || count === 0}
                          onSelect={() => run(selected, kind)}
                        >
                          <Icon className='size-4' />
                          {tActions(`bulk.${kind}`, { count: String(count) })}
                        </ContextMenuItem>
                      )
                    })}
                    <ContextMenuSeparator />
                  </>
                ) : null}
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
                        disabled={pending}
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
            )
          }}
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
