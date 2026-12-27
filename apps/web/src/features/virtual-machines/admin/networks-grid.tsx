'use client'

import { useMemo, useState } from 'react'
import {
  IconPencil,
  IconPlayerPlayFilled,
  IconPlayerStopFilled,
  IconToggleLeft,
  IconToggleRight,
  IconTrash
} from '@tabler/icons-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { RowActionButton } from '@/components/ui/row-actions'
import { Section } from '@/components/ui/section'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmpty, DataGridTags } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { dataGridFilterChips, DataGridFilterSelect } from '@/shared/ui/data-grid/data-grid-filter-select'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import { vmGridPrimaryCell, VmNameCell, VmOpenMenuItem, vmResourceIcons, VmStateStatus } from '../grid/vm-grid-cells'
import { allHosts, hostNameOf, sortInventory, type HostRead } from './inventory-model'
import { DeleteNetworksDialog } from './network-delete-dialog'
import {
  networkBulkTargets,
  networkDhcpRanges,
  networkHref,
  networkKey,
  networkPowerAction,
  networkRangeAddress,
  networkStateTone,
  networkViewHref
} from './network-model'
import { StopNetworksDialog } from './network-stop-dialog'
import { useNetworkActions } from './use-network-actions'
import type { VirtualMachineNetworkList } from '@/shared/contracts/virtual-machines'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import type { SortingState } from '@tanstack/react-table'

export type NetworkRow = VirtualMachineNetworkList['networks'][number]

/** The first address, and how many more there are. */
const addresses = (values: string[]) => (
  <DataGridTags
    max={1}
    items={values.map(value => ({
      key: value,
      label: value,
      node: <span className='truncate'>{value}</span>
    }))}
  />
)

/** Every libvirt network on every host that answered. A row opens the network; networks start and stop here. */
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
  const tDelete = useTranslations('virtualMachines.admin.networks.delete')
  const [sorting, setSorting] = useState<SortingState>([{ id: 'name', desc: false }])
  const [searchDraft, setSearchDraft] = useState('')
  const [search, setSearch] = useState('')
  const [host, setHost] = useState(initialHost)
  const router = useRouter()
  const actions = useNetworkActions()
  const [pendingStop, setPendingStop] = useState<readonly NetworkRow[] | null>(null)
  const [pendingDelete, setPendingDelete] = useState<readonly NetworkRow[] | null>(null)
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
        ...network.ipRanges.map(networkRangeAddress)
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

  const selection = useRowSelection(useMemo(() => sorted.map(network => ({ id: networkKey(network) })), [sorted]))
  const selected = useMemo(
    () => sorted.filter(network => selection.selectedIds.has(networkKey(network))),
    [sorted, selection.selectedIds]
  )
  const bulk = networkBulkTargets(selected)
  const working = actions.busy.size > 0
  const deselectChanged = (changed: readonly NetworkRow[]) => selection.deselect(new Set(changed.map(networkKey)))
  const start = (targets: readonly NetworkRow[]) => void actions.run(targets, 'start').then(deselectChanged)
  const confirmStop = () => {
    if (!pendingStop) return
    void actions.run(pendingStop, 'stop').then(stopped => {
      deselectChanged(stopped)
      setPendingStop(null)
    })
  }

  const confirmDelete = () => {
    if (!pendingDelete) return
    void actions.remove(pendingDelete).then(removed => {
      deselectChanged(removed)
      setPendingDelete(null)
    })
  }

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
        cell: ({ row }) => (
          <VmNameCell
            icon={vmResourceIcons.network}
            href={networkHref(row.original)}
            name={row.original.name}
          />
        )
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
        accessorFn: network => network.ipRanges.map(networkRangeAddress).join(' '),
        header: t('columns.ranges'),
        size: 160,
        enableSorting: false,
        meta: { mobile: 'hidden', label: t('columns.ranges'), skeleton: { kind: 'text', width: 'w-28' } },
        cell: ({ row }) => addresses(row.original.ipRanges.map(networkRangeAddress))
      },
      {
        id: 'dhcp',
        accessorFn: network => networkDhcpRanges(network).join(' '),
        header: t('columns.dhcp'),
        size: 210,
        enableSorting: false,
        meta: { mobile: 'hidden', label: t('columns.dhcp'), skeleton: { kind: 'text', width: 'w-32' } },
        cell: ({ row }) => addresses(networkDhcpRanges(row.original))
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
            tone={networkStateTone(row.original.state)}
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
    <>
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
          selection={{
            count: selected.length,
            actions: (
              <>
                <Button
                  type='button'
                  variant='ghost'
                  disabled={working || bulk.start.length === 0}
                  onClick={() => start(bulk.start)}
                >
                  {t('startSelected')}
                </Button>
                <Button
                  type='button'
                  variant='ghost'
                  disabled={working || bulk.stop.length === 0}
                  onClick={() => setPendingStop(bulk.stop)}
                >
                  {t('stopSelected')}
                </Button>
                <Button
                  type='button'
                  variant='danger-ghost'
                  disabled={working || bulk.delete.length === 0}
                  onClick={() => setPendingDelete(bulk.delete)}
                >
                  {t('deleteSelected')}
                </Button>
              </>
            )
          }}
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
            selection={{
              selectAllLimit: 100,
              selectedIds: selection.selectedIds,
              onSelectedIdsChange: selection.setSelectedIds
            }}
            rowActivation={{
              getLabel: network => t('rowOpen', { name: network.name }),
              onActivate: network => router.push(networkHref(network))
            }}
            rowQuickAction={({ original: network }) => {
              const stopping = networkPowerAction(network) === 'stop'
              return (
                <RowActionButton
                  label={t(stopping ? 'stopNetwork' : 'startNetwork', { name: network.name })}
                  disabled={working}
                  onClick={() => (stopping ? setPendingStop([network]) : start([network]))}
                >
                  {stopping ? <IconPlayerStopFilled className='size-4' /> : <IconPlayerPlayFilled className='size-4' />}
                </RowActionButton>
              )
            }}
            rowContextMenu={({ original: network }) => {
              const inBulk = selection.selectedIds.has(networkKey(network)) && selected.length > 1
              const stopping = networkPowerAction(network) === 'stop'
              return (
                <>
                  {inBulk ? (
                    <>
                      <ContextMenuItem
                        disabled={working || bulk.start.length === 0}
                        onSelect={() => start(bulk.start)}
                      >
                        <IconPlayerPlayFilled className='size-4' />
                        {t('startSelectedCount', { count: bulk.start.length })}
                      </ContextMenuItem>
                      <ContextMenuItem
                        disabled={working || bulk.stop.length === 0}
                        onSelect={() => setPendingStop(bulk.stop)}
                      >
                        <IconPlayerStopFilled className='size-4' />
                        {t('stopSelectedCount', { count: bulk.stop.length })}
                      </ContextMenuItem>
                      <ContextMenuItem
                        variant='danger'
                        disabled={working || bulk.delete.length === 0}
                        onSelect={() => setPendingDelete(bulk.delete)}
                      >
                        <IconTrash className='size-4' />
                        {t('deleteSelectedCount', { count: bulk.delete.length })}
                      </ContextMenuItem>
                      <ContextMenuSeparator />
                    </>
                  ) : null}
                  <VmOpenMenuItem
                    label={t('rowOpen', { name: network.name })}
                    href={networkHref(network)}
                  />
                  <ContextMenuItem
                    disabled={working}
                    onSelect={() => (stopping ? setPendingStop([network]) : start([network]))}
                  >
                    {stopping ? (
                      <IconPlayerStopFilled className='size-4' />
                    ) : (
                      <IconPlayerPlayFilled className='size-4' />
                    )}
                    {t(stopping ? 'stop' : 'start')}
                  </ContextMenuItem>
                  <ContextMenuItem
                    disabled={working}
                    onSelect={() => void actions.setAutostart(network, !network.autostart)}
                  >
                    {network.autostart ? <IconToggleLeft className='size-4' /> : <IconToggleRight className='size-4' />}
                    {t(network.autostart ? 'autostartOff' : 'autostartOn')}
                  </ContextMenuItem>
                  <ContextMenuItem asChild>
                    <Link href={networkViewHref(network, 'configuration')}>
                      <IconPencil className='size-4' />
                      {t('edit')}
                    </Link>
                  </ContextMenuItem>
                  <ContextMenuSeparator />
                  <ContextMenuItem
                    variant='danger'
                    disabled={working}
                    disabledReason={network.state === 'inactive' ? null : tDelete('stopFirst')}
                    onSelect={() => setPendingDelete([network])}
                  >
                    <IconTrash className='size-4' />
                    {t('delete')}
                  </ContextMenuItem>
                </>
              )
            }}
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
      <StopNetworksDialog
        networks={pendingStop}
        pending={working}
        onConfirm={confirmStop}
        onOpenChange={open => {
          if (!open) setPendingStop(null)
        }}
      />
      <DeleteNetworksDialog
        networks={pendingDelete}
        pending={working}
        onConfirm={confirmDelete}
        onOpenChange={open => {
          if (!open) setPendingDelete(null)
        }}
      />
    </>
  )
}
