'use client'

import { useCallback, useMemo, useState } from 'react'
import { IconPlayerPause, IconPlayerPlay, IconPlugConnected, IconRefresh } from '@tabler/icons-react'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ConfirmMutationDialog } from '@/components/ui/confirm-mutation-dialog'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { RowActionButton } from '@/components/ui/row-actions'
import { Section } from '@/components/ui/section'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmpty, DataGridTime } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { dataGridFilterChips, DataGridFilterSelect } from '@/shared/ui/data-grid/data-grid-filter-select'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import { HostPulse } from '@/shared/ui/machine-pulse/machine-pulse'
import { ResourceLink } from '@/shared/ui/resource-link'
import { vmGridPrimaryCell, VmOpenMenuItem, VmStateStatus } from '../grid/vm-grid-cells'
import {
  allHostsFilter,
  filterHosts,
  hostConsoleSession,
  hostConsoleSessions,
  hostFiltersFromParams,
  hostFiltersSearch,
  hostIsRetrying,
  hostKinds,
  hostStates,
  hostStateTone,
  noHostFilters,
  type HostAction,
  type HostFilters
} from './host-model'
import { useHostActions } from './use-host-actions'
import type { HostConsoleStates } from '@/shared/contracts/virtual-machine-host-console'
import type { VirtualMachineHost } from '@/shared/contracts/virtual-machines'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'

const rowLabelKey = (host: VirtualMachineHost, action: HostAction) => {
  if (action !== 'reconnect') return `${action}Row` as const
  return hostIsRetrying(host) ? 'tryNowRow' : 'reconnectRow'
}

const hostHref = (host: VirtualMachineHost) => `/virtual-machines/hosts/${encodeURIComponent(host.id)}`

export const HostsGrid = ({
  hosts,
  machineCounts,
  consoles = {},
  loading = false,
  onAdd
}: {
  hosts: VirtualMachineHost[]
  /** Machines per host id, known once the live stream has read the host. */
  machineCounts: ReadonlyMap<string, number>
  /** The console channel state per host id, from the diagnostics. */
  consoles?: HostConsoleStates
  loading?: boolean
  onAdd: () => void
}) => {
  const t = useTranslations('virtualMachines.hosts')
  const states = useTranslations('virtualMachines.hostState')
  const tActions = useTranslations('virtualMachines.hosts.actions')
  const tConfirm = useTranslations('virtualMachines.hosts.disableConfirm')
  const [searchDraft, setSearchDraft] = useState('')
  const [search, setSearch] = useState('')
  const searchParams = useSearchParams()
  const urlFilters = hostFiltersFromParams(searchParams)
  const [filters, setFiltersState] = useState<HostFilters>(urlFilters)
  const setFilters = useCallback((next: HostFilters) => {
    setFiltersState(next)
    const query = hostFiltersSearch(window.location.search, next)
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${query ? `?${query}` : ''}`)
  }, [])
  const setFilter = (key: keyof HostFilters) => (value: string) => setFilters({ ...filters, [key]: value })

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
          skeleton: { kind: 'stacked' }
        },
        cell: ({ row }) => (
          <div className='grid min-w-0 content-center'>
            <ResourceLink
              href={hostHref(row.original)}
              className='block truncate font-medium'
            >
              {row.original.name}
            </ResourceLink>
            {row.original.remote ? (
              <span className='truncate text-xs text-foreground-muted'>
                {`${row.original.remote.username}@${row.original.remote.address}:${row.original.remote.port}`}
              </span>
            ) : null}
          </div>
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
        id: 'libvirt',
        accessorFn: host => host.state.info?.libvirtVersion ?? '',
        header: t('columns.libvirt'),
        size: 100,
        meta: {
          compactSlot: 'details',
          showCompactLabel: true,
          label: t('columns.libvirt'),
          skeleton: { kind: 'text', width: 'w-14' }
        },
        cell: ({ row }) => row.original.state.info?.libvirtVersion ?? <DataGridEmpty />
      },
      {
        id: 'qemu',
        accessorFn: host => host.state.info?.qemuVersion ?? '',
        header: t('columns.qemu'),
        size: 100,
        meta: {
          compactSlot: 'details',
          showCompactLabel: true,
          label: t('columns.qemu'),
          skeleton: { kind: 'text', width: 'w-14' }
        },
        cell: ({ row }) => row.original.state.info?.qemuVersion ?? <DataGridEmpty />
      },
      {
        id: 'kvm',
        accessorFn: host => host.state.info?.kvm,
        header: t('columns.kvm'),
        size: 90,
        meta: {
          compactSlot: 'details',
          showCompactLabel: true,
          label: t('columns.kvm'),
          skeleton: { kind: 'text', width: 'w-8' }
        },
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
          compactSlot: 'details',
          showCompactLabel: true,
          label: t('columns.machines'),
          skeleton: { kind: 'text', width: 'w-8' }
        },
        cell: ({ row }) => {
          const count = machineCounts.get(row.original.id)
          return count === undefined ? <DataGridEmpty /> : count
        }
      },
      {
        id: 'console',
        accessorFn: host => hostConsoleSession(consoles[host.id]),
        header: t('columns.console'),
        size: 180,
        meta: {
          compactSlot: 'details',
          showCompactLabel: true,
          label: t('columns.console'),
          skeleton: { kind: 'stacked' }
        },
        cell: ({ row }) => {
          const status = consoles[row.original.id]
          return (
            <div className='grid min-w-0'>
              <span className='text-sm'>{t(`console.${hostConsoleSession(status)}`)}</span>
              {status?.failure ? (
                <span
                  className='truncate text-xs text-foreground-muted'
                  title={t(`console.failure.${status.failure.reason}`)}
                >
                  {t(`console.failure.${status.failure.reason}`)}
                </span>
              ) : null}
            </div>
          )
        }
      }
    ],
    [consoles, machineCounts, states, t]
  )

  const filtered = useMemo(() => filterHosts(hosts, filters, consoles), [consoles, filters, hosts])
  const { rows, searchItems } = useLocalGridSearch(filtered, search, host => ({
    key: host.id,
    title: host.name,
    detail: host.remote?.address ?? t('kind.local'),
    keywords: `${host.name} ${host.id} ${host.remote?.address ?? ''} ${host.remote?.username ?? ''}`,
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
  const actionIcons = { enable: IconPlayerPlay, disable: IconPlayerPause, reconnect: IconRefresh } as const
  const runOrAsk = (action: HostAction, targets: readonly VirtualMachineHost[]) =>
    action === 'disable' ? actions.askDisable(targets) : void actions.run(action, targets)
  const selectedTargets = {
    enable: actions.enableable,
    disable: actions.disableable,
    reconnect: actions.reconnectable
  } as const

  const kindOptions = hostKinds.map(kind => ({ value: kind, label: t(`kind.${kind}`) }))
  const stateOptions = hostStates.map(state => ({ value: state, label: states(state) }))
  const consoleOptions = hostConsoleSessions.map(session => ({ value: session, label: t(`console.${session}`) }))

  const menuItem = (host: VirtualMachineHost, action: HostAction, targets: readonly VirtualMachineHost[]) => {
    const Icon = actionIcons[action]
    const reason = targets.length === 1 ? blockedReason(host, action) : null
    return (
      <ContextMenuItem
        key={action}
        variant={action === 'disable' ? 'danger' : undefined}
        disabled={actions.busy || reason !== null || targets.length === 0}
        title={reason ?? undefined}
        onSelect={() => runOrAsk(action, targets)}
      >
        <Icon className='size-4' />
        <span className='grid min-w-0'>
          <span>
            {targets.length > 1 ? tActions(`${action}Selected`, { count: targets.length }) : actionLabel(host, action)}
          </span>
          {reason ? <span className='text-xs text-foreground-muted'>{reason}</span> : null}
        </span>
      </ContextMenuItem>
    )
  }

  const quickAction = (host: VirtualMachineHost): HostAction =>
    host.state.state === 'disabled' && actions.block(host, 'enable') === null ? 'enable' : 'reconnect'

  return (
    <Section
      surface='plain'
      aria-label={t('gridLabel')}
    >
      <DataGridWorkspace
        search={{
          value: searchDraft,
          applied: search,
          scope: 'hosts',
          placeholder: t('search'),
          items: searchItems,
          onChange: setSearchDraft,
          onSubmit: setSearch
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
              <DataGridFilterSelect
                label={t('filters.console')}
                value={filters.console}
                onChange={setFilter('console')}
                allLabel={t('filters.anyConsole')}
                options={consoleOptions}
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
            },
            {
              id: 'console',
              label: t('filters.console'),
              value: filters.console,
              valueLabel: consoleOptions.find(option => option.value === filters.console)?.label,
              onClear: () => setFilter('console')(allHostsFilter)
            }
          ]),
          onReset: () => setFilters(noHostFilters)
        }}
        selection={{
          count: selected.length,
          actions: (
            <>
              {(['reconnect', 'enable', 'disable'] as const).map(action => {
                const Icon = actionIcons[action]
                return (
                  <Button
                    key={action}
                    type='button'
                    size='sm'
                    variant={action === 'disable' ? 'danger-ghost' : 'ghost'}
                    disabled={actions.busy || selectedTargets[action].length === 0}
                    title={
                      selectedTargets[action].length < selected.length
                        ? tActions(`${action}Selected`, { count: selectedTargets[action].length })
                        : undefined
                    }
                    onClick={() => runOrAsk(action, selectedTargets[action])}
                  >
                    <Icon className='size-4' />
                    {tActions(action)}
                  </Button>
                )
              })}
            </>
          )
        }}
      >
        <DataGrid
          columns={columns}
          data={rows}
          virtualized={{
            fillPage: true,
            label: t('gridLabel'),
            resetKey: `${search}|${filters.kind}|${filters.state}|${filters.console}`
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
            const action = quickAction(host)
            const Icon = actionIcons[action]
            const reason = blockedReason(host, action)
            const label = actionLabel(host, action)
            return (
              <RowActionButton
                label={tActions(rowLabelKey(host, action), { name: host.name })}
                disabled={actions.busy || reason !== null}
                title={reason ?? label}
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
          rowContextMenu={({ original: host }) => {
            const bulk = selection.selectedIds.has(host.id) && selected.length > 1
            return (
              <>
                <VmOpenMenuItem
                  label={t('open', { name: host.name })}
                  href={hostHref(host)}
                />
                {(['reconnect', 'enable', 'disable'] as const).map(action =>
                  menuItem(host, action, bulk ? selectedTargets[action] : [host])
                )}
              </>
            )
          }}
        />
      </DataGridWorkspace>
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
