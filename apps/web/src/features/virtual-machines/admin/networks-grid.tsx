'use client'

import { useMemo, useState } from 'react'
import { useTranslations } from 'next-intl'
import { Section } from '@/components/ui/section'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmpty } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { dataGridFilterChips, DataGridFilterSelect } from '@/shared/ui/data-grid/data-grid-filter-select'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { vmGridPrimaryCell, VmStateStatus } from '../grid/vm-grid-cells'
import { allHosts, hostNameOf, sortInventory, type HostRead } from './inventory-model'
import type { VirtualMachineNetworkList } from '@/shared/contracts/virtual-machines'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import type { SortingState } from '@tanstack/react-table'

export type NetworkRow = VirtualMachineNetworkList['networks'][number]

const addressOf = (range: NetworkRow['ipRanges'][number]) =>
  range.prefix === null ? range.address : `${range.address}/${range.prefix}`

const dhcpOf = (network: NetworkRow) =>
  network.ipRanges.flatMap(range => range.dhcpRanges.map(dhcp => `${dhcp.start} – ${dhcp.end}`))

const lines = (values: string[]) =>
  values.length === 0 ? (
    <DataGridEmpty />
  ) : (
    <span
      className='grid min-w-0'
      title={values.join('\n')}
    >
      {values.map(value => (
        <span
          key={value}
          className='truncate'
        >
          {value}
        </span>
      ))}
    </span>
  )

/** Every libvirt network on every host that answered. Read-only. */
export const NetworksGrid = ({
  reads,
  initialHost = allHosts,
  loading = false
}: {
  reads: readonly HostRead<VirtualMachineNetworkList>[]
  initialHost?: string
  loading?: boolean
}) => {
  const t = useTranslations('virtualMachines.admin.networks.grid')
  const [sorting, setSorting] = useState<SortingState>([{ id: 'name', desc: false }])
  const [searchDraft, setSearchDraft] = useState('')
  const [search, setSearch] = useState('')
  const [host, setHost] = useState(initialHost)
  const networks = useMemo(() => reads.flatMap(read => read.list?.networks ?? []), [reads])
  const filtered = useMemo(
    () => (host === allHosts ? networks : networks.filter(network => network.hostId === host)),
    [networks, host]
  )
  const { rows, searchItems, focusRow } = useLocalGridSearch(
    filtered,
    search,
    network => ({
      key: `${network.hostId}/${network.uuid}`,
      title: network.name,
      detail: hostNameOf(reads, network.hostId),
      keywords: [
        network.name,
        hostNameOf(reads, network.hostId),
        network.bridge,
        network.forward,
        ...network.ipRanges.map(addressOf)
      ]
        .filter(Boolean)
        .join(' ')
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
        (network, id) => {
          if (id === 'host') return hostNameOf(reads, network.hostId)
          if (id === 'forward') return network.forward ?? ''
          if (id === 'bridge') return network.bridge ?? ''
          if (id === 'state') return network.state
          return network.name
        },
        new Set(['autostart']),
        network => Number(network.autostart)
      ),
    [rows, sorting, reads]
  )

  const columns = useMemo<DataGridColumnDef<NetworkRow>[]>(
    () => [
      {
        id: 'name',
        accessorFn: network => network.name,
        header: t('columns.name'),
        size: 170,
        enableHiding: false,
        meta: {
          compactSlot: 'title',
          mobile: 'title',
          label: t('columns.name'),
          cellContentClassName: vmGridPrimaryCell,
          skeleton: { kind: 'text', width: 'w-28' }
        },
        cell: ({ row }) => <span className='truncate font-medium'>{row.original.name}</span>
      },
      {
        id: 'host',
        accessorFn: network => hostNameOf(reads, network.hostId),
        header: t('columns.host'),
        size: 130,
        meta: { mobile: 'subtitle', label: t('columns.host'), skeleton: { kind: 'text', width: 'w-20' } },
        cell: ({ row }) => <span className='truncate'>{hostNameOf(reads, row.original.hostId)}</span>
      },
      {
        id: 'forward',
        accessorFn: network => network.forward ?? '',
        header: t('columns.forward'),
        size: 110,
        meta: { mobile: 'subtitle', label: t('columns.forward'), skeleton: { kind: 'text', width: 'w-16' } },
        cell: ({ row }) => (row.original.forward ? t(`forward.${row.original.forward}`) : <DataGridEmpty />)
      },
      {
        id: 'bridge',
        accessorFn: network => network.bridge ?? '',
        header: t('columns.bridge'),
        size: 100,
        meta: { mobile: 'hidden', label: t('columns.bridge'), skeleton: { kind: 'text', width: 'w-16' } },
        cell: ({ row }) => row.original.bridge ?? <DataGridEmpty />
      },
      {
        id: 'ranges',
        accessorFn: network => network.ipRanges.map(addressOf).join(' '),
        header: t('columns.ranges'),
        size: 160,
        enableSorting: false,
        meta: { mobile: 'hidden', label: t('columns.ranges'), skeleton: { kind: 'text', width: 'w-28' } },
        cell: ({ row }) => lines(row.original.ipRanges.map(addressOf))
      },
      {
        id: 'dhcp',
        accessorFn: network => dhcpOf(network).join(' '),
        header: t('columns.dhcp'),
        size: 210,
        enableSorting: false,
        meta: { mobile: 'hidden', label: t('columns.dhcp'), skeleton: { kind: 'text', width: 'w-32' } },
        cell: ({ row }) => lines(dhcpOf(row.original))
      },
      {
        id: 'state',
        accessorFn: network => network.state,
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
            tone={row.original.state === 'active' ? 'success' : 'neutral'}
            label={t(`state.${row.original.state}`)}
          />
        )
      },
      {
        id: 'autostart',
        accessorFn: network => network.autostart,
        header: t('columns.autostart'),
        size: 120,
        meta: { mobile: 'hidden', label: t('columns.autostart'), skeleton: { kind: 'text', width: 'w-8' } },
        cell: ({ row }) => (
          <span className={row.original.autostart ? undefined : 'text-foreground-muted'}>
            {t(row.original.autostart ? 'yes' : 'no')}
          </span>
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
          getRowId={network => `${network.hostId}/${network.uuid}`}
          sorting={sorting}
          onSortingChange={updater =>
            setSorting(current => (typeof updater === 'function' ? updater(current) : updater))
          }
          minWidth='62rem'
          unfilteredCount={networks.length}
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
