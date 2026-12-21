'use client'

import { useMemo, useState } from 'react'
import {
  IconAlertTriangle,
  IconDeviceDesktop,
  IconExternalLink,
  IconPlayerPause,
  IconPlayerPlay,
  IconPlayerStop,
  IconPower,
  IconRefresh,
  IconRotate,
  IconTerminal2,
  IconUserCheck,
  IconUserMinus,
  IconUserPlus
} from '@tabler/icons-react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { ContextMenuItem } from '@/components/ui/context-menu'
import { RowActionButton } from '@/components/ui/row-actions'
import { Section } from '@/components/ui/section'
import { formatBytes } from '@/lib/format-bytes'
import { isVirtualMachineHostCurrent } from '@/shared/model/machines/machine-list-item'
import {
  isVirtualMachineOff,
  isVirtualMachineRunning,
  allPowerAbilities,
  virtualMachinePowerActions,
  virtualMachineQuickAction
} from '@/shared/model/machines/virtual-machine-power-actions'
import { virtualMachineState, type VirtualMachineState } from '@/shared/model/machines/virtual-machine-state'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmpty } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { dataGridFilterChips, DataGridFilterSelect } from '@/shared/ui/data-grid/data-grid-filter-select'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { useLocalGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import { MachineIconTile } from '@/shared/ui/machine-icon/machine-icon'
import { MachinePulse } from '@/shared/ui/machine-pulse/machine-pulse'
import { useVirtualMachineStateText } from '@/shared/ui/machine-state/virtual-machine-state-badge'
import { ResourceLink } from '@/shared/ui/resource-link'
import {
  ConfirmVirtualMachineActionDialog,
  needsVirtualMachineConfirmation,
  type ConfirmedVirtualMachineAction
} from '@/shared/ui/virtual-machine-actions/confirm-virtual-machine-action-dialog'
import { vmGridPrimaryCell, VmStateStatus } from '../grid/vm-grid-cells'
import {
  allFilter,
  filterRawMachines,
  hostIsStale,
  hostName,
  machineTitle,
  noRawMachineFilters,
  ownerName,
  rawMachineStateId,
  unownedFilter,
  type RawMachineFilters
} from './raw-machine-model'
import type { useVirtualMachineActionRunner } from '@/hooks/use-virtual-machine-action-runner'
import type {
  HostReadStatus,
  VirtualMachineLifecycleAction,
  VirtualMachineSummary
} from '@/shared/contracts/virtual-machines'
import type { VirtualMachineAccount } from '@/shared/contracts/virtual-machines-admin'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import type { SortingState } from '@tanstack/react-table'

const actionIcons = {
  start: IconPlayerPlay,
  shutdown: IconPower,
  reboot: IconRefresh,
  pause: IconPlayerPause,
  resume: IconPlayerPlay,
  'force-off': IconPlayerStop,
  reset: IconRotate
} as const satisfies Record<VirtualMachineLifecycleAction, unknown>

const unknownStateActions: VirtualMachineLifecycleAction[] = ['start', 'shutdown', 'force-off']

const stateIds = ['running', 'paused', 'stopped', 'crashed', 'suspended', 'shuttingDown', 'unknown'] as const

export type RawMachineMenuHandlers = {
  onAdopt: (machine: VirtualMachineSummary) => void
  onChangeOwner: (machine: VirtualMachineSummary) => void
  onRelease: (machine: VirtualMachineSummary) => void
}

const machineHref = (machine: Pick<VirtualMachineSummary, 'hostId' | 'uuid'>, base: string) =>
  `${base}/${encodeURIComponent(machine.hostId)}/${encodeURIComponent(machine.uuid)}`

export const rawMachinePath = (machine: Pick<VirtualMachineSummary, 'hostId' | 'uuid'>) =>
  machineHref(machine, '/virtual-machines/machines')
export const vmMachinePath = (machine: Pick<VirtualMachineSummary, 'hostId' | 'uuid'>) =>
  machineHref(machine, '/machines/vm')
export const vmConsolePath = (machine: Pick<VirtualMachineSummary, 'hostId' | 'uuid'>) =>
  machineHref(machine, '/viewer/vm')

const sortMachines = (
  machines: VirtualMachineSummary[],
  sorting: SortingState,
  hosts: readonly HostReadStatus[],
  accounts: readonly VirtualMachineAccount[]
) => {
  const active = sorting.length ? sorting : [{ id: 'name', desc: false }]
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
  const text = (machine: VirtualMachineSummary, id: string) => {
    if (id === 'host') return hostName(hosts, machine.hostId)
    if (id === 'owner') return ownerName(accounts, machine.ownerUserId) ?? machine.ownerUserId ?? ''
    if (id === 'displayName') return machine.displayName ?? ''
    if (id === 'state') return rawMachineStateId(machine)
    return machine.name
  }
  const number = (machine: VirtualMachineSummary, id: string) => {
    if (id === 'vcpus') return machine.vcpus ?? -1
    if (id === 'memory') return machine.memoryBytes ?? -1
    if (id === 'autostart') return Number(machine.autostart)
    return Number(machine.persistent)
  }
  const numeric = new Set(['vcpus', 'memory', 'autostart', 'persistent'])
  return machines.toSorted((left, right) => {
    for (const { id, desc } of active) {
      const result = numeric.has(id)
        ? number(left, id) - number(right, id)
        : collator.compare(text(left, id), text(right, id))
      if (result) return desc ? -result : result
    }
    return left.uuid.localeCompare(right.uuid)
  })
}

const MachineStateCell = ({ state }: { state: VirtualMachineState }) => {
  const text = useVirtualMachineStateText()
  return (
    <VmStateStatus
      tone={state.tone}
      label={text(state).text}
    />
  )
}

const YesNo = ({ value }: { value: boolean }) => {
  const t = useTranslations('virtualMachines.admin.machines.grid')
  return <span className={value ? undefined : 'text-foreground-muted'}>{value ? t('yes') : t('no')}</span>
}

/** Every libvirt machine on every host: lifecycle, ownership and the row menu. */
export const RawMachinesGrid = ({
  machines,
  hosts,
  accounts,
  runner,
  handlers,
  loading = false,
  initialHost,
  onOpen
}: {
  machines: VirtualMachineSummary[]
  /** The `?host=` filter the page was opened with. */
  initialHost?: string
  hosts: readonly HostReadStatus[]
  accounts: readonly VirtualMachineAccount[]
  runner: ReturnType<typeof useVirtualMachineActionRunner>
  handlers: RawMachineMenuHandlers
  loading?: boolean
  onOpen: (machine: VirtualMachineSummary) => void
}) => {
  const t = useTranslations('virtualMachines.admin')
  const tGrid = useTranslations('virtualMachines.admin.machines.grid')
  const tState = useTranslations('machines.machineState.state')
  const locale = useLocale()
  const [sorting, setSorting] = useState<SortingState>([{ id: 'name', desc: false }])
  const [searchDraft, setSearchDraft] = useState('')
  const [search, setSearch] = useState('')
  const [filters, setFilters] = useState<RawMachineFilters>(() =>
    initialHost && hosts.some(host => host.hostId === initialHost)
      ? { ...noRawMachineFilters, host: initialHost }
      : noRawMachineFilters
  )
  const [confirming, setConfirming] = useState<{
    machine: VirtualMachineSummary
    action: ConfirmedVirtualMachineAction
  } | null>(null)
  const setFilter = (key: keyof RawMachineFilters) => (value: string) =>
    setFilters(current => ({ ...current, [key]: value }))

  const tags = useMemo(() => [...new Set(machines.flatMap(machine => machine.tags))].toSorted(), [machines])
  const owners = useMemo(
    () => accounts.filter(account => machines.some(machine => machine.ownerUserId === account.id)),
    [accounts, machines]
  )
  const filtered = useMemo(() => filterRawMachines(machines, filters), [machines, filters])
  const { rows, searchItems, focusRow } = useLocalGridSearch(
    filtered,
    search,
    machine => ({
      key: `${machine.hostId}/${machine.uuid}`,
      title: machineTitle(machine),
      detail: machine.name,
      keywords: [
        machine.name,
        machine.displayName,
        ownerName(accounts, machine.ownerUserId),
        hostName(hosts, machine.hostId),
        ...machine.tags,
        machine.note
      ]
        .filter(Boolean)
        .join(' ')
    }),
    () => {
      setSearchDraft('')
      setSearch('')
    }
  )
  const sorted = useMemo(() => sortMachines(rows, sorting, hosts, accounts), [rows, sorting, hosts, accounts])

  // Why a machine's actions cannot run now: its host is not answering, or its state is not known.
  const unavailableReason = (machine: VirtualMachineSummary) => {
    if (!isVirtualMachineHostCurrent(hosts.find(host => host.hostId === machine.hostId)))
      return t('menu.hostUnavailable')
    return machine.state === 'unknown' ? t('menu.stateUnknown') : null
  }

  const rowId = (machine: VirtualMachineSummary) => `${machine.hostId}/${machine.uuid}`
  // Select from the rows on screen: a machine hidden by search or filters leaves the selection.
  const { selectedIds, setSelectedIds, deselect } = useRowSelection(
    useMemo(() => sorted.map(machine => ({ id: rowId(machine) })), [sorted])
  )
  const selected = sorted.filter(machine => selectedIds.has(rowId(machine)))
  const onCurrentHost = (machine: VirtualMachineSummary) =>
    isVirtualMachineHostCurrent(hosts.find(host => host.hostId === machine.hostId))
  const startable = selected.filter(machine => onCurrentHost(machine) && isVirtualMachineOff(machine.state))
  const shutdownable = selected.filter(machine => onCurrentHost(machine) && isVirtualMachineRunning(machine.state))
  const [bulkRunning, setBulkRunning] = useState(false)
  const [confirmingBulk, setConfirmingBulk] = useState<VirtualMachineSummary[] | null>(null)
  const runBulk = async (action: 'start' | 'shutdown', targets: VirtualMachineSummary[]) => {
    if (targets.length === 0 || bulkRunning) return
    setBulkRunning(true)
    try {
      const results = await Promise.allSettled(targets.map(machine => runner.run(machine, action)))
      // The runner toasts each failure; the machines that succeeded leave the selection.
      deselect(
        new Set(
          targets
            .filter((_, index) => {
              const result = results[index]
              return result.status === 'fulfilled' && result.value.ok
            })
            .map(rowId)
        )
      )
    } finally {
      setBulkRunning(false)
    }
  }
  const bulkName = tGrid('bulkName', { count: confirmingBulk?.length ?? 0 })

  const rawActions = (machine: VirtualMachineSummary) => {
    const actions = virtualMachinePowerActions(machine.state, allPowerAbilities, {
      inFlightShutdown: runner.shutdownInFlight(machine)
    })
    // The menu still lists what the machine would offer, disabled, so the reason has something to explain.
    return actions.length || !unavailableReason(machine) ? actions : unknownStateActions
  }

  const runAction = (machine: VirtualMachineSummary, action: VirtualMachineLifecycleAction) => {
    if (needsVirtualMachineConfirmation(action)) setConfirming({ machine, action })
    else void runner.run(machine, action)
  }

  const columns = useMemo<DataGridColumnDef<VirtualMachineSummary>[]>(
    () => [
      {
        id: 'name',
        accessorFn: machine => machine.name,
        header: tGrid('columns.name'),
        size: 220,
        enableHiding: false,
        meta: {
          compactSlot: 'title',
          mobile: 'title',
          label: tGrid('columns.name'),
          cellContentClassName: vmGridPrimaryCell,
          skeleton: { kind: 'text', width: 'w-32' }
        },
        cell: ({ row }) => (
          <span className='flex min-w-0 items-center gap-2'>
            <MachineIconTile
              icon={row.original.icon ?? row.original.osIcon}
              className='size-6 rounded-[0.4rem]'
            />
            <ResourceLink
              href={rawMachinePath(row.original)}
              className='truncate font-medium'
            >
              {row.original.name}
            </ResourceLink>
            {row.original.warning ? (
              <span
                role='img'
                aria-label={tGrid('warningLabel')}
                title={tGrid('warningMessage', { message: row.original.warning.message })}
                className='shrink-0 text-warning'
              >
                <IconAlertTriangle
                  aria-hidden
                  className='size-4'
                />
              </span>
            ) : null}
          </span>
        )
      },
      {
        id: 'displayName',
        accessorFn: machine => machine.displayName ?? '',
        header: tGrid('columns.displayName'),
        size: 180,
        meta: { mobile: 'subtitle', label: tGrid('columns.displayName'), skeleton: { kind: 'text', width: 'w-28' } },
        cell: ({ row }) =>
          row.original.displayName ? <span className='truncate'>{row.original.displayName}</span> : <DataGridEmpty />
      },
      {
        id: 'host',
        accessorFn: machine => hostName(hosts, machine.hostId),
        header: tGrid('columns.host'),
        size: 140,
        meta: { mobile: 'subtitle', label: tGrid('columns.host'), skeleton: { kind: 'text', width: 'w-20' } },
        cell: ({ row }) => <span className='truncate'>{hostName(hosts, row.original.hostId)}</span>
      },
      {
        id: 'state',
        accessorFn: machine => rawMachineStateId(machine),
        header: tGrid('columns.state'),
        size: 200,
        meta: {
          kind: 'status',
          compactSlot: 'status',
          mobile: 'trailing',
          label: tGrid('columns.state'),
          skeleton: { kind: 'badge' }
        },
        cell: ({ row }) => (
          <MachineStateCell
            state={virtualMachineState(row.original, {
              inFlightShutdown: runner.shutdownInFlight(row.original),
              stale: hostIsStale(hosts, row.original.hostId)
            })}
          />
        )
      },
      {
        id: 'cpuUse',
        header: tGrid('columns.cpuUse'),
        size: 150,
        enableSorting: false,
        meta: { mobile: 'hidden', label: tGrid('columns.cpuUse'), skeleton: { kind: 'text', width: 'w-20' } },
        cell: ({ row }) => (
          <MachinePulse
            hostId={row.original.hostId}
            uuid={row.original.uuid}
            running={isVirtualMachineRunning(row.original.state)}
            metric='cpu'
          />
        )
      },
      {
        id: 'memoryUse',
        header: tGrid('columns.memoryUse'),
        size: 170,
        enableSorting: false,
        meta: { mobile: 'hidden', label: tGrid('columns.memoryUse'), skeleton: { kind: 'text', width: 'w-20' } },
        cell: ({ row }) => (
          <MachinePulse
            hostId={row.original.hostId}
            uuid={row.original.uuid}
            running={isVirtualMachineRunning(row.original.state)}
            metric='memory'
          />
        )
      },
      {
        id: 'owner',
        accessorFn: machine => ownerName(accounts, machine.ownerUserId) ?? '',
        header: tGrid('columns.owner'),
        size: 160,
        meta: { mobile: 'subtitle', label: tGrid('columns.owner'), skeleton: { kind: 'text', width: 'w-24' } },
        cell: ({ row }) =>
          row.original.ownerUserId === null ? (
            <DataGridEmpty />
          ) : (
            <span className='truncate'>
              {ownerName(accounts, row.original.ownerUserId) ?? t('owner.unknownAccount')}
            </span>
          )
      },
      {
        id: 'vcpus',
        accessorFn: machine => machine.vcpus ?? 0,
        header: tGrid('columns.vcpus'),
        size: 90,
        meta: { kind: 'number', label: tGrid('columns.vcpus'), skeleton: { kind: 'text', width: 'w-6' } },
        cell: ({ row }) => row.original.vcpus ?? <DataGridEmpty />
      },
      {
        id: 'memory',
        accessorFn: machine => machine.memoryBytes ?? 0,
        header: tGrid('columns.memory'),
        size: 110,
        meta: { kind: 'number', label: tGrid('columns.memory'), skeleton: { kind: 'text', width: 'w-12' } },
        cell: ({ row }) =>
          row.original.memoryBytes === null ? (
            <DataGridEmpty />
          ) : (
            formatBytes(row.original.memoryBytes, { precision: 'compact', locale })
          )
      },
      {
        id: 'autostart',
        accessorFn: machine => machine.autostart,
        header: tGrid('columns.autostart'),
        size: 110,
        meta: { mobile: 'hidden', label: tGrid('columns.autostart'), skeleton: { kind: 'text', width: 'w-8' } },
        cell: ({ row }) => <YesNo value={row.original.autostart} />
      },
      {
        id: 'persistent',
        accessorFn: machine => machine.persistent,
        header: tGrid('columns.persistent'),
        size: 110,
        meta: { mobile: 'hidden', label: tGrid('columns.persistent'), skeleton: { kind: 'text', width: 'w-8' } },
        cell: ({ row }) => <YesNo value={row.original.persistent} />
      }
    ],
    [accounts, hosts, locale, runner, t, tGrid]
  )

  const stateOptions = stateIds.map(id => ({ value: id, label: tState(id) }))
  const ownerOptions = [
    { value: unownedFilter, label: tGrid('filters.unowned') },
    ...owners.map(account => ({ value: account.id, label: account.name }))
  ]

  return (
    <Section
      surface='plain'
      aria-label={tGrid('label')}
    >
      <DataGridWorkspace
        search={{
          value: searchDraft,
          applied: search,
          scope: 'resources',
          placeholder: tGrid('searchPlaceholder'),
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
                size='sm'
                variant='secondary'
                disabled={bulkRunning || startable.length === 0}
                onClick={() => void runBulk('start', startable)}
              >
                <IconPlayerPlay className='size-4' />
                {tGrid('startSelected', { count: startable.length })}
              </Button>
              <Button
                type='button'
                size='sm'
                variant='secondary'
                disabled={bulkRunning || shutdownable.length === 0}
                onClick={() => setConfirmingBulk(shutdownable)}
              >
                <IconPower className='size-4' />
                {tGrid('shutdownSelected', { count: shutdownable.length })}
              </Button>
            </>
          )
        }}
        filter={{
          title: tGrid('filterTitle'),
          content: (
            <>
              <DataGridFilterSelect
                label={tGrid('filters.host')}
                value={filters.host}
                onChange={setFilter('host')}
                allLabel={tGrid('filters.anyHost')}
                options={hosts.map(host => ({ value: host.hostId, label: host.name }))}
              />
              <DataGridFilterSelect
                label={tGrid('filters.state')}
                value={filters.state}
                onChange={setFilter('state')}
                allLabel={tGrid('filters.anyState')}
                options={stateOptions}
              />
              <DataGridFilterSelect
                label={tGrid('filters.owner')}
                value={filters.owner}
                onChange={setFilter('owner')}
                allLabel={tGrid('filters.anyOwner')}
                options={ownerOptions}
              />
              <DataGridFilterSelect
                label={tGrid('filters.tag')}
                value={filters.tag}
                onChange={setFilter('tag')}
                allLabel={tGrid('filters.anyTag')}
                options={tags.map(tag => ({ value: tag, label: tag }))}
              />
            </>
          ),
          active: dataGridFilterChips([
            {
              id: 'host',
              label: tGrid('filters.host'),
              value: filters.host,
              valueLabel: hostName(hosts, filters.host),
              onClear: () => setFilter('host')(allFilter)
            },
            {
              id: 'state',
              label: tGrid('filters.state'),
              value: filters.state,
              valueLabel: stateOptions.find(option => option.value === filters.state)?.label,
              onClear: () => setFilter('state')(allFilter)
            },
            {
              id: 'owner',
              label: tGrid('filters.owner'),
              value: filters.owner,
              valueLabel: ownerOptions.find(option => option.value === filters.owner)?.label,
              onClear: () => setFilter('owner')(allFilter)
            },
            {
              id: 'tag',
              label: tGrid('filters.tag'),
              value: filters.tag,
              onClear: () => setFilter('tag')(allFilter)
            }
          ]),
          onReset: () => setFilters(noRawMachineFilters)
        }}
      >
        <DataGrid
          loading={loading}
          columns={columns}
          data={sorted}
          fillPage
          focusRow={focusRow}
          getRowId={machine => `${machine.hostId}/${machine.uuid}`}
          sorting={sorting}
          onSortingChange={updater =>
            setSorting(current => (typeof updater === 'function' ? updater(current) : updater))
          }
          minWidth='64rem'
          rowActivation={{ getLabel: machine => tGrid('rowOpen', { name: machine.name }), onActivate: onOpen }}
          unfilteredCount={machines.length}
          selection={{
            disabled: loading || bulkRunning,
            selectedIds,
            onSelectedIdsChange: setSelectedIds
          }}
          emptyState={
            <DataGridEmptyState
              artwork='inventory'
              artworkSize='page'
              title={tGrid('emptyTitle')}
              description={tGrid('emptyDescription')}
            />
          }
          rowQuickAction={({ original: machine }) => {
            const action = virtualMachineQuickAction(rawActions(machine))
            if (!action) return null
            const Icon = actionIcons[action]
            return (
              <RowActionButton
                label={t('menu.quickLabel', { action: t(`action.${action}`), name: machine.name })}
                disabled={runner.pending(machine) !== undefined || unavailableReason(machine) !== null}
                onClick={() => runAction(machine, action)}
              >
                <Icon className='size-4' />
              </RowActionButton>
            )
          }}
          rowContextMenu={({ original: machine }) => {
            const reason = unavailableReason(machine)
            const busy = runner.pending(machine) !== undefined || reason !== null
            const actions = rawActions(machine)
            const bulk = selectedIds.has(rowId(machine)) && selected.length > 1
            return (
              <>
                {bulk ? (
                  <>
                    <ContextMenuItem
                      disabled={bulkRunning || startable.length === 0}
                      onSelect={() => void runBulk('start', startable)}
                    >
                      <IconPlayerPlay className='size-4' />
                      {tGrid('startSelected', { count: startable.length })}
                    </ContextMenuItem>
                    <ContextMenuItem
                      disabled={bulkRunning || shutdownable.length === 0}
                      onSelect={() => setConfirmingBulk(shutdownable)}
                    >
                      <IconPower className='size-4' />
                      {tGrid('shutdownSelected', { count: shutdownable.length })}
                    </ContextMenuItem>
                  </>
                ) : null}
                {reason ? (
                  <ContextMenuItem
                    disabled
                    className='whitespace-normal'
                  >
                    {reason}
                  </ContextMenuItem>
                ) : null}
                {actions.map(action => {
                  const Icon = actionIcons[action]
                  return (
                    <ContextMenuItem
                      key={action}
                      disabled={busy}
                      onSelect={() => runAction(machine, action)}
                    >
                      <Icon className='size-4' />
                      {t(`action.${action}`)}
                    </ContextMenuItem>
                  )
                })}
                {machine.ownerUserId === null ? (
                  <ContextMenuItem onSelect={() => handlers.onAdopt(machine)}>
                    <IconUserPlus className='size-4' />
                    {t('menu.adopt')}
                  </ContextMenuItem>
                ) : (
                  <>
                    <ContextMenuItem onSelect={() => handlers.onChangeOwner(machine)}>
                      <IconUserCheck className='size-4' />
                      {t('menu.changeOwner')}
                    </ContextMenuItem>
                    <ContextMenuItem onSelect={() => handlers.onRelease(machine)}>
                      <IconUserMinus className='size-4' />
                      {t('menu.release')}
                    </ContextMenuItem>
                  </>
                )}
                {machine.ownerUserId === null ? null : (
                  <ContextMenuItem asChild>
                    <Link href={vmMachinePath(machine)}>
                      <IconExternalLink className='size-4' />
                      {t('menu.openMachine')}
                    </Link>
                  </ContextMenuItem>
                )}
                <ContextMenuItem asChild>
                  <Link href={vmConsolePath(machine)}>
                    <IconTerminal2 className='size-4' />
                    {t('menu.openConsole')}
                  </Link>
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => onOpen(machine)}>
                  <IconDeviceDesktop className='size-4' />
                  {t('menu.openRaw')}
                </ContextMenuItem>
              </>
            )
          }}
        />
      </DataGridWorkspace>
      <ConfirmVirtualMachineActionDialog
        action={confirmingBulk ? 'shutdown' : null}
        machineName={bulkName}
        pending={bulkRunning}
        onOpenChange={open => {
          if (!open) setConfirmingBulk(null)
        }}
        onConfirm={() => {
          if (confirmingBulk) void runBulk('shutdown', confirmingBulk).then(() => setConfirmingBulk(null))
        }}
      />
      <ConfirmVirtualMachineActionDialog
        action={confirming?.action ?? null}
        machineName={confirming ? machineTitle(confirming.machine) : ''}
        pending={confirming ? runner.pending(confirming.machine) !== undefined : false}
        onOpenChange={open => {
          if (!open) setConfirming(null)
        }}
        onConfirm={action => {
          if (!confirming) return
          const { machine } = confirming
          void runner.run(machine, action).then(() => setConfirming(null))
        }}
      />
    </Section>
  )
}
