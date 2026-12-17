'use client'

import { useMemo, useState } from 'react'
import { IconChevronRight } from '@tabler/icons-react'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { RowActionButton } from '@/components/ui/row-actions'
import { Section } from '@/components/ui/section'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { dataGridFilterChips, DataGridFilterSelect } from '@/shared/ui/data-grid/data-grid-filter-select'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { MachineStateBadge } from '@/shared/ui/machine-state/machine-state-badge'
import { CapacityBar } from './capacity-bar'
import {
  allHosts,
  hostNameOf,
  poolAllocationShare,
  poolHref,
  poolStateTone,
  sortInventory,
  type HostRead
} from './inventory-model'
import type { VirtualMachineStoragePoolList } from '@/shared/contracts/virtual-machines'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import type { SortingState } from '@tanstack/react-table'

export type PoolRow = VirtualMachineStoragePoolList['pools'][number]

const Dash = () => <span className='text-foreground-subtle'>{'—'}</span>

/** Every storage pool on every host that answered. A row opens the pool's volumes. Read-only. */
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

  const columns = useMemo<DataGridColumnDef<PoolRow>[]>(
    () => [
      {
        id: 'name',
        accessorFn: pool => pool.name,
        header: t('columns.name'),
        size: 170,
        enableHiding: false,
        meta: {
          compactSlot: 'title',
          mobile: 'title',
          label: t('columns.name'),
          skeleton: { kind: 'text', width: 'w-28' }
        },
        cell: ({ row }) => <span className='truncate font-medium'>{row.original.name}</span>
      },
      {
        id: 'host',
        accessorFn: pool => hostNameOf(reads, pool.hostId),
        header: t('columns.host'),
        size: 120,
        meta: { mobile: 'subtitle', label: t('columns.host'), skeleton: { kind: 'text', width: 'w-20' } },
        cell: ({ row }) => <span className='truncate'>{hostNameOf(reads, row.original.hostId)}</span>
      },
      {
        id: 'type',
        accessorFn: pool => pool.type ?? '',
        header: t('columns.type'),
        size: 110,
        meta: { mobile: 'subtitle', label: t('columns.type'), skeleton: { kind: 'text', width: 'w-12' } },
        cell: ({ row }) => (row.original.type ? t(`type.${row.original.type}`) : <Dash />)
      },
      {
        id: 'path',
        accessorFn: pool => pool.path ?? '',
        header: t('columns.path'),
        size: 200,
        meta: { mobile: 'hidden', label: t('columns.path'), skeleton: { kind: 'text', width: 'w-40' } },
        cell: ({ row }) =>
          row.original.path ? (
            <span
              className='truncate font-mono text-xs'
              title={row.original.path}
            >
              {row.original.path}
            </span>
          ) : (
            <Dash />
          )
      },
      {
        id: 'state',
        accessorFn: pool => pool.state,
        header: t('columns.state'),
        size: 120,
        meta: {
          kind: 'status',
          compactSlot: 'status',
          mobile: 'trailing',
          label: t('columns.state'),
          skeleton: { kind: 'badge' }
        },
        cell: ({ row }) => (
          <MachineStateBadge
            tone={poolStateTone(row.original.state)}
            label={t(`state.${row.original.state}`)}
          />
        )
      },
      {
        id: 'autostart',
        accessorFn: pool => pool.autostart,
        header: t('columns.autostart'),
        size: 120,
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
        size: 220,
        meta: { mobile: 'subtitle', label: t('columns.capacity'), skeleton: { kind: 'text', width: 'w-32' } },
        cell: ({ row }) => (
          <CapacityBar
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
      >
        <DataGrid
          loading={loading}
          columns={columns}
          data={sorted}
          fillPage
          focusRow={focusRow}
          getRowId={pool => `${pool.hostId}/${pool.uuid}`}
          sorting={sorting}
          onSortingChange={updater =>
            setSorting(current => (typeof updater === 'function' ? updater(current) : updater))
          }
          minWidth='62rem'
          rowActivation={{
            getLabel: pool => t('rowOpen', { name: pool.name }),
            onActivate: pool => router.push(poolHref(pool))
          }}
          rowQuickAction={({ original: pool }) => (
            <RowActionButton
              label={t('rowOpen', { name: pool.name })}
              onClick={() => router.push(poolHref(pool))}
            >
              <IconChevronRight className='size-4' />
            </RowActionButton>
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
    </Section>
  )
}
