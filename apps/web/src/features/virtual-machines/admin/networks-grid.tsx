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
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { RowActionButton } from '@/components/ui/row-actions'
import { Section } from '@/components/ui/section'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmpty, DataGridTags } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { dataGridFilterChips, DataGridFilterSelect } from '@/shared/ui/data-grid/data-grid-filter-select'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { hostColumn } from '@/shared/ui/data-grid/host-column'
import { useGridDetails } from '@/shared/ui/data-grid/use-grid-details'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import { HostName } from '@/shared/ui/host-name'
import { ResourceDetail, ResourceNameCell } from '@/shared/ui/resource-tile/resource-tile'
import { vmGridPrimaryCell, VmOpenMenuItem, VmStateStatus } from '../grid/vm-grid-cells'
import { AutostartContext, autostartColumn } from './autostart-cell'
import { allHosts, hostIsAway, hostNameOf, type HostRead } from './inventory-model'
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
  loading = false,
  outdated = false
}: {
  reads: readonly HostRead<VirtualMachineNetworkList>[]
  initialHost?: string
  loading?: boolean
  /** The rows are from an earlier visit: they show, and their actions wait. */
  outdated?: boolean
}) => {
  const t = useTranslations('virtualMachines.admin.networks.grid')
  const details = useGridDetails()
  const tDelete = useTranslations('virtualMachines.admin.networks.delete')
  const [chosenHost, setHost] = useState<string>()
  // Which host the address means is known once the hosts are read.
  const host = chosenHost ?? initialHost
  const router = useRouter()
  const actions = useNetworkActions()
  const [pendingStop, setPendingStop] = useState<readonly NetworkRow[] | null>(null)
  const [pendingDelete, setPendingDelete] = useState<readonly NetworkRow[] | null>(null)
  const networks = useMemo(() => reads.flatMap(read => read.list?.networks ?? []), [reads])
  const filtered = useMemo(
    () => (host === allHosts ? networks : networks.filter(network => network.hostId === host)),
    [networks, host]
  )
  const { rows, focusRow, search } = useLocalGridSearch(filtered, network => ({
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
  }))
  const selection = useRowSelection(useMemo(() => rows.map(network => ({ id: networkKey(network) })), [rows]))
  const selected = useMemo(
    () => rows.filter(network => selection.selectedIds.has(networkKey(network))),
    [rows, selection.selectedIds]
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

  const setAutostart = async (target: Pick<NetworkRow, 'hostId' | 'uuid'>, enabled: boolean) => {
    const network = networks.find(item => networkKey(item) === networkKey(target))
    if (network) await actions.setAutostart(network, enabled)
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
      ...(reads.length > 1
        ? [
            hostColumn<NetworkRow>({
              label: t('columns.host'),
              hostOf: ({ hostId }) => ({ hostId, name: hostNameOf(reads, hostId) })
            })
          ]
        : []),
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
          skeleton: { kind: 'stacked', tile: true }
        },
        cell: ({ row }) => (
          <ResourceNameCell
            type='network'
            href={networkHref(row.original)}
            name={row.original.name}
            detail={row.original.bridge ? <ResourceDetail code>{row.original.bridge}</ResourceDetail> : undefined}
          />
        )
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
          mobile: 'subtitle',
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
      autostartColumn(t('columns.autostart'))
    ],
    [reads, t]
  )

  return (
    <>
      <Section
        surface='plain'
        aria-label={t('label')}
      >
        <AutostartContext value={{ working, isAway: hostId => hostIsAway(reads, hostId), onChange: setAutostart }}>
          <DataGridWorkspace
            cards='vm-networks'
            search={{
              ...search,
              scope: 'resources',
              placeholder: t('searchPlaceholder')
            }}
            selection={{
              count: selected.length,
              bulkActions: [
                {
                  id: 'start',
                  icon: IconPlayerPlayFilled,
                  label: t('startSelected'),
                  menuLabel: t('startSelectedCount', { count: bulk.start.length }),
                  disabled: working || bulk.start.length === 0,
                  onSelect: () => start(bulk.start)
                },
                {
                  id: 'stop',
                  icon: IconPlayerStopFilled,
                  label: t('stopSelected'),
                  menuLabel: t('stopSelectedCount', { count: bulk.stop.length }),
                  disabled: working || bulk.stop.length === 0,
                  onSelect: () => setPendingStop(bulk.stop)
                },
                {
                  id: 'delete',
                  icon: IconTrash,
                  label: t('deleteSelected'),
                  menuLabel: t('deleteSelectedCount', { count: bulk.delete.length }),
                  tone: 'danger',
                  disabled: working || bulk.delete.length === 0,
                  onSelect: () => setPendingDelete(bulk.delete)
                }
              ]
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
          >
            <DataGrid
              loading={loading}
              outdated={outdated}
              columns={columns}
              data={rows}
              fillPage
              focusRow={focusRow}
              getRowId={network => `${network.hostId}/${network.uuid}`}
              rowDetails={{ state: details, getLabel: network => network.name, getHref: networkHref }}
              sorting={[{ id: 'name', desc: false }]}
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
                    {stopping ? (
                      <IconPlayerStopFilled className='size-4' />
                    ) : (
                      <IconPlayerPlayFilled className='size-4' />
                    )}
                  </RowActionButton>
                )
              }}
              rowContextMenu={({ original: network }) => {
                const stopping = networkPowerAction(network) === 'stop'
                return (
                  <>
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
                      disabled={working || hostIsAway(reads, network.hostId)}
                      onSelect={() => void actions.setAutostart(network, !network.autostart)}
                    >
                      {network.autostart ? (
                        <IconToggleLeft className='size-4' />
                      ) : (
                        <IconToggleRight className='size-4' />
                      )}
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
        </AutostartContext>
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
