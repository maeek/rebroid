'use client'

import { useCallback, useMemo, useState } from 'react'
import {
  IconPlugConnected,
  IconRefresh,
  IconSettings,
  IconToggleLeft,
  IconToggleRight,
  IconTransfer,
  IconTrash
} from '@tabler/icons-react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { RowActionButton } from '@/components/ui/row-actions'
import { Section } from '@/components/ui/section'
import { pagePath } from '@/shared/navigation/path'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmpty, DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { dataGridFilterChips, DataGridFilterSelect } from '@/shared/ui/data-grid/data-grid-filter-select'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import { HostPulse } from '@/shared/ui/machine-pulse/machine-pulse'
import { ResourceLink } from '@/shared/ui/resource-link'
import { ResourceNameCell } from '@/shared/ui/resource-tile/resource-tile'
import { vmGridPrimaryCell, VmOpenMenuItem, VmStateStatus } from '../grid/vm-grid-cells'
import {
  allHostsFilter,
  filterHosts,
  hostActions,
  hostFiltersFromParams,
  hostFiltersSearch,
  hostIsRetrying,
  hostServes,
  hostKinds,
  hostStates,
  hostStateTone,
  isLocalHost,
  noHostFilters,
  type HostAction,
  type HostFilters
} from './host-model'
import { RemoveHostDialog } from './host-sections'
import { SwitchToAgentDialog } from './switch-to-agent-dialog'
import { useHostActions } from './use-host-actions'
import type { VirtualMachineHost, VirtualMachineSummary } from '@/shared/contracts/virtual-machines'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

const hostHref = (host: VirtualMachineHost) => pagePath('/admin/hosts/[hostId]', { hostId: host.id })

/** Where another host is: the address its agent connects from, or the one Rebroid connects to over SSH. */
const hostEndpoint = ({ agent, ssh }: VirtualMachineHost) =>
  ssh ? `${ssh.username}@${ssh.address}:${ssh.port}` : agent?.address

const rowLabelKey = (host: VirtualMachineHost, action: HostAction) => {
  if (action !== 'reconnect') return `${action}Row` as const
  return hostIsRetrying(host) ? 'tryNowRow' : 'reconnectRow'
}

/** The one action a row offers without its menu; the local host has none. */
const quickAction = (host: VirtualMachineHost, virtualMachines: boolean): HostAction | null => {
  if (isLocalHost(host)) return null
  if (!host.enabled) return 'enable'
  return hostActions(host, virtualMachines).includes('reconnect') ? 'reconnect' : 'disable'
}

export const HostsGrid = ({
  hosts,
  machineCounts,
  machines = [],
  virtualMachinesEnabled = true,
  dockerEnabled = false,
  loading = false,
  onAdd
}: {
  hosts: VirtualMachineHost[]
  /** Machines per host id, known once the live stream has read the host. */
  machineCounts: ReadonlyMap<string, number>
  /** The machines of every host that answers, which removing a host names. */
  machines?: readonly VirtualMachineSummary[]
  /** Whether virtual machines are on. Off, nothing is read from libvirt, so what only it knows is left out. */
  virtualMachinesEnabled?: boolean
  /** Whether Docker is on, so that a new agent can be given the engine of its host. */
  dockerEnabled?: boolean
  loading?: boolean
  onAdd: () => void
}) => {
  const t = useTranslations('virtualMachines.hosts')
  const states = useTranslations('virtualMachines.hostState')
  const tActions = useTranslations('virtualMachines.hosts.actions')
  const tConfirm = useTranslations('virtualMachines.hosts.disableConfirm')
  const searchParams = useSearchParams()
  const urlFilters = hostFiltersFromParams(searchParams)
  const [filters, setFiltersState] = useState<HostFilters>(urlFilters)
  const setFilters = useCallback((next: HostFilters) => {
    setFiltersState(next)
    const query = hostFiltersSearch(window.location.search, next)
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${query ? `?${query}` : ''}`)
  }, [])
  // The host stays while its dialog closes.
  const [dialog, setDialog] = useState<{ kind: 'switch' | 'remove'; host: VirtualMachineHost; open: boolean } | null>(
    null
  )
  const setFilter = (key: keyof HostFilters) => (value: string) => setFilters({ ...filters, [key]: value })

  const endpoint = useCallback(
    (host: VirtualMachineHost) => (isLocalHost(host) ? t('localSocket') : hostEndpoint(host)),
    [t]
  )

  /** What only libvirt knows of a host. */
  const libvirtColumns = useMemo<DataGridColumnDef<VirtualMachineHost>[]>(
    () => [
      {
        id: 'libvirt',
        accessorFn: host => host.state.info?.libvirtVersion ?? '',
        header: t('columns.libvirt'),
        size: 100,
        meta: { mobile: 'hidden', label: t('columns.libvirt'), skeleton: { kind: 'text', width: 'w-14' } },
        cell: ({ row }) => row.original.state.info?.libvirtVersion ?? <DataGridEmpty />
      },
      {
        id: 'qemu',
        accessorFn: host => host.state.info?.qemuVersion ?? '',
        header: t('columns.qemu'),
        size: 100,
        meta: { mobile: 'hidden', label: t('columns.qemu'), skeleton: { kind: 'text', width: 'w-14' } },
        cell: ({ row }) => row.original.state.info?.qemuVersion ?? <DataGridEmpty />
      },
      {
        id: 'kvm',
        accessorFn: host => host.state.info?.kvm,
        header: t('columns.kvm'),
        size: 90,
        meta: { mobile: 'hidden', label: t('columns.kvm'), skeleton: { kind: 'text', width: 'w-8' } },
        cell: ({ row }) => {
          const { info } = row.original.state
          return info ? t(info.kvm ? 'kvm.yes' : 'kvm.no') : <DataGridEmpty />
        }
      },
      {
        id: 'cpuUse',
        header: t('columns.cpuUse'),
        size: 150,
        enableSorting: false,
        meta: { mobile: 'hidden', label: t('columns.cpuUse'), skeleton: { kind: 'text', width: 'w-20' } },
        cell: ({ row }) => (
          <HostPulse
            hostId={row.original.id}
            connected={row.original.state.state === 'connected'}
            metric='cpu'
          />
        )
      },
      {
        id: 'memoryUse',
        header: t('columns.memoryUse'),
        size: 170,
        enableSorting: false,
        meta: { mobile: 'hidden', label: t('columns.memoryUse'), skeleton: { kind: 'text', width: 'w-20' } },
        cell: ({ row }) => (
          <HostPulse
            hostId={row.original.id}
            connected={row.original.state.state === 'connected'}
            metric='memory'
          />
        )
      },
      {
        id: 'machines',
        accessorFn: host => machineCounts.get(host.id) ?? -1,
        header: t('columns.machines'),
        size: 110,
        meta: {
          kind: 'number',
          mobile: 'subtitle',
          showCompactLabel: true,
          label: t('columns.machines'),
          skeleton: { kind: 'text', width: 'w-8' }
        },
        cell: ({ row }) => {
          const count = machineCounts.get(row.original.id)
          return count === undefined ? <DataGridEmpty /> : count
        }
      }
    ],
    [machineCounts, t]
  )

  const columns = useMemo<DataGridColumnDef<VirtualMachineHost>[]>(
    () => [
      {
        id: 'name',
        accessorFn: host => host.name,
        header: t('columns.name'),
        size: 220,
        enableHiding: false,
        meta: {
          compactSlot: 'title',
          mobile: 'title',
          label: t('columns.name'),
          cellContentClassName: vmGridPrimaryCell,
          skeleton: { kind: 'stacked', tile: true }
        },
        cell: ({ row }) => (
          <ResourceNameCell type='host'>
            <div className='grid min-w-0 content-center'>
              <ResourceLink
                href={hostHref(row.original)}
                className='block truncate font-medium'
              >
                {row.original.name}
              </ResourceLink>
              {endpoint(row.original) ? (
                <span className='truncate text-xs text-foreground-muted'>{endpoint(row.original)}</span>
              ) : null}
            </div>
          </ResourceNameCell>
        )
      },
      {
        id: 'kind',
        accessorFn: host => host.kind,
        header: t('columns.kind'),
        size: 90,
        meta: { mobile: 'subtitle', label: t('columns.kind'), skeleton: { kind: 'text', width: 'w-12' } },
        cell: ({ row }) => <span className='text-sm'>{t(`kind.${row.original.kind}`)}</span>
      },
      {
        id: 'state',
        accessorFn: host => states(host.state.state),
        header: t('columns.state'),
        size: 180,
        meta: {
          kind: 'status',
          compactSlot: 'status',
          mobile: 'trailing',
          label: t('columns.state'),
          skeleton: { kind: 'badge' }
        },
        cell: ({ row }) => (
          <div className='grid min-w-0 gap-0.5'>
            <VmStateStatus
              tone={hostStateTone(row.original.state.state)}
              label={states(row.original.state.state)}
            />
            {row.original.state.since ? (
              <DataGridTime
                value={row.original.state.since}
                className='text-xs'
              />
            ) : null}
          </div>
        )
      },
      {
        id: 'serves',
        accessorFn: host => {
          const serves = hostServes(host, dockerEnabled)
          return [serves?.libvirt && t('serves.libvirt'), serves?.docker && t('serves.docker')]
            .filter(Boolean)
            .join(', ')
        },
        header: t('columns.serves'),
        size: 200,
        meta: {
          mobile: 'subtitle',
          label: t('columns.serves'),
          skeleton: { kind: 'text', width: 'w-28' }
        },
        cell: ({ getValue }) => <span className='truncate text-sm'>{getValue<string>() || <DataGridEmpty />}</span>
      },
      ...(virtualMachinesEnabled ? libvirtColumns : [])
    ],
    [dockerEnabled, endpoint, libvirtColumns, states, t, virtualMachinesEnabled]
  )

  const filtered = useMemo(() => filterHosts(hosts, filters), [filters, hosts])
  const { rows, search } = useLocalGridSearch(filtered, host => ({
    key: host.id,
    title: host.name,
    detail: endpoint(host) ?? t(`kind.${host.kind}`),
    keywords: `${host.name} ${host.id} ${endpoint(host) ?? ''}`,
    href: hostHref(host)
  }))

  const selection = useRowSelection(rows)
  const selected = useMemo(() => rows.filter(host => selection.selectedIds.has(host.id)), [rows, selection.selectedIds])
  const actions = useHostActions({ selected, deselect: selection.deselect })

  const actionLabel = (host: VirtualMachineHost, action: HostAction) => {
    if (action === 'reconnect') return hostIsRetrying(host) ? tActions('tryNow') : tActions('reconnect')
    return tActions(action)
  }
  const blockedReason = (host: VirtualMachineHost, action: HostAction) => {
    const block = actions.block(host, action)
    return block ? tActions(`blocked.${block}`) : null
  }
  const actionIcons = { enable: IconToggleRight, disable: IconToggleLeft, reconnect: IconRefresh } as const
  const runOrAsk = (action: HostAction, targets: readonly VirtualMachineHost[]) =>
    action === 'disable' ? actions.askDisable(targets) : void actions.run(action, targets)
  const selectedTargets = {
    enable: actions.enableable,
    disable: actions.disableable,
    reconnect: actions.reconnectable
  } as const
  const selectedActions = (['reconnect', 'enable', 'disable'] as const).filter(action =>
    selected.some(host => hostActions(host, virtualMachinesEnabled).includes(action))
  )

  const kindOptions = hostKinds.map(kind => ({ value: kind, label: t(`kind.${kind}`) }))
  const stateOptions = hostStates.map(state => ({ value: state, label: states(state) }))

  const menuItem = (host: VirtualMachineHost, action: HostAction) => {
    const Icon = actionIcons[action]
    return (
      <ContextMenuItem
        key={action}
        disabled={actions.busy}
        disabledReason={blockedReason(host, action)}
        onSelect={() => runOrAsk(action, [host])}
      >
        <Icon className='size-4' />
        {actionLabel(host, action)}
      </ContextMenuItem>
    )
  }
  // The one of Enable and Disable that changes the host.
  const rowActions = (host: VirtualMachineHost) =>
    hostActions(host, virtualMachinesEnabled).filter(action => action !== (host.enabled ? 'enable' : 'disable'))

  return (
    <Section
      surface='plain'
      aria-label={t('gridLabel')}
    >
      <DataGridWorkspace
        cards='hosts'
        search={{
          ...search,
          scope: 'hosts',
          placeholder: t('search')
        }}
        disabled={loading}
        filter={{
          title: t('filters.title'),
          content: (
            <>
              <DataGridFilterSelect
                label={t('filters.kind')}
                value={filters.kind}
                onChange={setFilter('kind')}
                allLabel={t('filters.anyKind')}
                options={kindOptions}
              />
              <DataGridFilterSelect
                label={t('filters.state')}
                value={filters.state}
                onChange={setFilter('state')}
                allLabel={t('filters.anyState')}
                options={stateOptions}
              />
            </>
          ),
          active: dataGridFilterChips([
            {
              id: 'kind',
              label: t('filters.kind'),
              value: filters.kind,
              valueLabel: kindOptions.find(option => option.value === filters.kind)?.label,
              onClear: () => setFilter('kind')(allHostsFilter)
            },
            {
              id: 'state',
              label: t('filters.state'),
              value: filters.state,
              valueLabel: stateOptions.find(option => option.value === filters.state)?.label,
              onClear: () => setFilter('state')(allHostsFilter)
            }
          ]),
          onReset: () => setFilters(noHostFilters)
        }}
        selection={{
          count: selected.length,
          bulkActions: selectedActions.map(action => {
            const targets = selectedTargets[action]
            const counted = tActions(`${action}Selected`, { count: targets.length })
            return {
              id: action,
              icon: actionIcons[action],
              label: tActions(action),
              menuLabel: counted,
              hint: targets.length < selected.length ? counted : undefined,
              disabled: actions.busy || targets.length === 0,
              onSelect: () => runOrAsk(action, targets)
            }
          })
        }}
      >
        <DataGrid
          columns={columns}
          data={rows}
          virtualized={{
            fillPage: true,
            label: t('gridLabel'),
            resetKey: `${search.applied}|${filters.kind}|${filters.state}`
          }}
          getRowId={host => host.id}
          selection={{
            disabled: loading,
            selectedIds: selection.selectedIds,
            onSelectedIdsChange: selection.setSelectedIds
          }}
          unfilteredCount={hosts.length}
          minWidth='58rem'
          loading={loading ? { rowCount: 3 } : false}
          emptyState={
            <DataGridEmptyState
              artwork='inventory'
              artworkSize='page'
              title={t('emptyTitle')}
              description={t('emptyDescription')}
              actions={[{ label: t('add'), onClick: onAdd }]}
            />
          }
          rowQuickAction={({ original: host }) => {
            const action = quickAction(host, virtualMachinesEnabled)
            if (!action) return null
            const Icon = actionIcons[action]
            return (
              <RowActionButton
                label={tActions(rowLabelKey(host, action), { name: host.name })}
                disabled={actions.busy}
                title={actionLabel(host, action)}
                onClick={() => runOrAsk(action, [host])}
              >
                {actions.isBusy(host.id) ? (
                  <IconPlugConnected className='size-4 animate-pulse motion-reduce:animate-none' />
                ) : (
                  <Icon className='size-4' />
                )}
              </RowActionButton>
            )
          }}
          rowContextMenu={({ original: host }) => (
            <>
              <VmOpenMenuItem
                label={t('open', { name: host.name })}
                href={hostHref(host)}
              />
              {rowActions(host).map(action => menuItem(host, action))}
              <ContextMenuItem asChild>
                <Link href={pagePath('/admin/hosts/[hostId]/settings', { hostId: host.id })}>
                  <IconSettings className='size-4' />
                  {t('views.settings')}
                </Link>
              </ContextMenuItem>
              {isLocalHost(host) ? null : (
                <>
                  {host.kind === 'ssh' && virtualMachinesEnabled ? (
                    <ContextMenuItem onSelect={() => setDialog({ kind: 'switch', host, open: true })}>
                      <IconTransfer className='size-4' />
                      {t('ssh.switch')}
                    </ContextMenuItem>
                  ) : null}
                  <ContextMenuSeparator />
                  <ContextMenuItem
                    variant='danger'
                    onSelect={() => setDialog({ kind: 'remove', host, open: true })}
                  >
                    <IconTrash className='size-4' />
                    {t('remove.action')}
                  </ContextMenuItem>
                </>
              )}
            </>
          )}
        />
      </DataGridWorkspace>
      {dialog?.kind === 'switch' ? (
        <SwitchToAgentDialog
          key={dialog.host.id}
          host={hosts.find(host => host.id === dialog.host.id) ?? dialog.host}
          dockerEnabled={dockerEnabled}
          open={dialog.open}
          onOpenChange={open => setDialog({ ...dialog, open })}
        />
      ) : null}
      {dialog?.kind === 'remove' ? (
        <RemoveHostDialog
          key={dialog.host.id}
          host={dialog.host}
          virtualMachinesEnabled={virtualMachinesEnabled}
          machines={
            machineCounts.has(dialog.host.id)
              ? machines.filter(machine => machine.hostId === dialog.host.id)
              : undefined
          }
          open={dialog.open}
          onOpenChange={open => setDialog({ ...dialog, open })}
        />
      ) : null}
      <ConfirmMutationDialog
        open={actions.confirming !== null}
        tone='warning'
        title={
          actions.confirming && actions.confirming.length > 1
            ? tConfirm('titleMany', { count: actions.confirming.length })
            : tConfirm('title', { name: actions.confirming?.[0]?.name ?? '' })
        }
        description={
          actions.confirming && actions.confirming.length > 1 ? tConfirm('descriptionMany') : tConfirm('description')
        }
        confirmLabel={tConfirm('confirm')}
        pendingLabel={tConfirm('pending')}
        onConfirm={actions.confirmDisable}
        onOpenChange={next => {
          if (!next) actions.cancelDisable()
        }}
      >
        {actions.confirming && actions.confirming.length > 1 ? (
          <ul
            aria-label={tConfirm('listLabel')}
            className='scrollbar-thin grid max-h-48 gap-1 overflow-y-auto rounded-control border border-surface-border/60 p-2 text-sm'
          >
            {actions.confirming.map(host => (
              <li
                key={host.id}
                className='truncate px-1'
              >
                {host.name}
              </li>
            ))}
          </ul>
        ) : null}
      </ConfirmMutationDialog>
    </Section>
  )
}
