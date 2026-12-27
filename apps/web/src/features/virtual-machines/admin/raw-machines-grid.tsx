'use client'

import { useMemo, useState } from 'react'
import {
  IconAlertTriangle,
  IconEdit,
  IconTerminal2,
  IconTrash,
  IconUserCheck,
  IconUserMinus,
  IconUserPlus
} from '@tabler/icons-react'
import Link from 'next/link'
import { useLocale, useTranslations } from 'next-intl'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { RowActionButton } from '@/components/ui/row-actions'
import { Section } from '@/components/ui/section'
import { useAction } from '@/hooks/use-action'
import { formatMemorySize } from '@/lib/format-bytes'
import { isVirtualMachineHostCurrent, virtualMachineName } from '@/shared/model/machines/machine-list-item'
import { virtualMachineFullPageHref, virtualMachineHref } from '@/shared/model/machines/virtual-machine-links'
import { ownerName } from '@/shared/model/machines/virtual-machine-owners'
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
import {
  useVirtualMachineActionLabels,
  virtualMachineActionIcons
} from '@/shared/ui/virtual-machine-actions/virtual-machine-actions'
import { vmGridPrimaryCell, VmOpenMenuItem, VmStateStatus } from '../grid/vm-grid-cells'
import {
  allFilter,
  filterRawMachines,
  hostIsStale,
  hostName,
  machineTitle,
  noRawMachineFilters,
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

const unknownStateActions: VirtualMachineLifecycleAction[] = ['start', 'shutdown', 'force-off']

const stateIds = ['running', 'paused', 'stopped', 'crashed', 'suspended', 'shuttingDown', 'unknown'] as const

export type RawMachineMenuHandlers = {
  onAdopt: (machine: VirtualMachineSummary) => void
  onChangeOwner: (machine: VirtualMachineSummary) => void
  onRelease: (machine: VirtualMachineSummary) => void
  onEditDetails: (machine: VirtualMachineSummary) => void
  onDelete: (machine: VirtualMachineSummary) => void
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
  const tOverview = useTranslations('virtualMachines.machine.overview')
  const tDelete = useTranslations('virtualMachines.delete')
  const actionLabel = useVirtualMachineActionLabels()
  const locale = useLocale()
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
  const { rows, focusRow, search } = useLocalGridSearch(filtered, machine => ({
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
  }))
  // Rows with an equal value keep this order, so a live update of the list does not move them.
  const ordered = useMemo(() => rows.toSorted((left, right) => left.uuid.localeCompare(right.uuid)), [rows])

  // Why a machine's actions cannot run now: its host is not answering, or its state is not known.
  const unavailableReason = (machine: VirtualMachineSummary) => {
    if (!isVirtualMachineHostCurrent(hosts.find(host => host.hostId === machine.hostId)))
      return t('menu.hostUnavailable')
    return machine.state === 'unknown' ? t('menu.stateUnknown') : null
  }

  const rowId = (machine: VirtualMachineSummary) => `${machine.hostId}/${machine.uuid}`
  // Select from the rows on screen: a machine hidden by search or filters leaves the selection.
  const { selectedIds, setSelectedIds, deselect } = useRowSelection(
    useMemo(() => ordered.map(machine => ({ id: rowId(machine) })), [ordered])
  )
  const selected = ordered.filter(machine => selectedIds.has(rowId(machine)))
  const onCurrentHost = (machine: VirtualMachineSummary) =>
    isVirtualMachineHostCurrent(hosts.find(host => host.hostId === machine.hostId))
  const startable = selected.filter(machine => onCurrentHost(machine) && isVirtualMachineOff(machine.state))
  const shutdownable = selected.filter(machine => onCurrentHost(machine) && isVirtualMachineRunning(machine.state))
  const { run, pending: bulkRunning } = useAction()
  const [confirmingBulk, setConfirmingBulk] = useState<VirtualMachineSummary[] | null>(null)
  const runBulk = async (action: 'start' | 'shutdown', targets: VirtualMachineSummary[]) => {
    if (targets.length === 0) return
    await run(async () => {
      const done = await runner.runMany(targets, action)
      deselect(new Set(done.map(rowId)))
    })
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
              name={virtualMachineName(row.original)}
              color={row.original.color}
              className='size-6 rounded-[0.4rem]'
            />
            <ResourceLink
              href={virtualMachineHref(row.original.hostId, row.original.uuid)}
              className='truncate font-medium'
            >
              {row.original.name}
            </ResourceLink>
            {row.original.warning ? (
              <span
                role='img'
                aria-label={tGrid('warningLabel')}
                data-grid-hint={tGrid('warningMessage', { message: row.original.warning.message })}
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
        accessorFn: machine => ownerName(accounts, machine.ownerUserId) ?? machine.ownerUserId ?? '',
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
        accessorFn: machine => machine.vcpus ?? -1,
        header: tGrid('columns.vcpus'),
        size: 90,
        meta: { kind: 'number', label: tGrid('columns.vcpus'), skeleton: { kind: 'text', width: 'w-6' } },
        cell: ({ row }) => row.original.vcpus ?? <DataGridEmpty />
      },
      {
        id: 'memory',
        accessorFn: machine => machine.memoryBytes ?? -1,
        header: tGrid('columns.memory'),
        size: 110,
        meta: { kind: 'number', label: tGrid('columns.memory'), skeleton: { kind: 'text', width: 'w-12' } },
        cell: ({ row }) =>
          row.original.memoryBytes === null ? <DataGridEmpty /> : formatMemorySize(row.original.memoryBytes, locale)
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
          ...search,
          scope: 'resources',
          placeholder: tGrid('searchPlaceholder')
        }}
        disabled={loading}
        selection={{
          count: selected.length,
          bulkActions: [
            {
              id: 'start',
              icon: virtualMachineActionIcons.start,
              label: tGrid('startSelected', { count: startable.length }),
              menuLabel: tGrid('startSelected', { count: startable.length }),
              disabled: bulkRunning || startable.length === 0,
              onSelect: () => void runBulk('start', startable)
            },
            {
              id: 'shutdown',
              icon: virtualMachineActionIcons.shutdown,
              label: tGrid('shutdownSelected', { count: shutdownable.length }),
              menuLabel: tGrid('shutdownSelected', { count: shutdownable.length }),
              disabled: bulkRunning || shutdownable.length === 0,
              onSelect: () => setConfirmingBulk(shutdownable)
            }
          ]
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
          data={ordered}
          fillPage
          focusRow={focusRow}
          getRowId={machine => `${machine.hostId}/${machine.uuid}`}
          sorting={[{ id: 'name', desc: false }]}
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
            const Icon = virtualMachineActionIcons[action]
            return (
              <RowActionButton
                label={t('menu.quickLabel', { action: actionLabel(action), name: machine.name })}
                disabled={runner.blocks(machine, action) || unavailableReason(machine) !== null}
                onClick={() => runAction(machine, action)}
              >
                <Icon className='size-4' />
              </RowActionButton>
            )
          }}
          rowContextMenu={({ original: machine }) => {
            const reason = unavailableReason(machine)
            const actions = rawActions(machine)
            return (
              <>
                <VmOpenMenuItem
                  label={t('menu.openMachine')}
                  href={virtualMachineHref(machine.hostId, machine.uuid)}
                />
                <ContextMenuItem asChild>
                  <Link href={virtualMachineFullPageHref(machine.hostId, machine.uuid)}>
                    <IconTerminal2 className='size-4' />
                    {t('menu.openConsole')}
                  </Link>
                </ContextMenuItem>
                {reason ? (
                  <ContextMenuItem
                    disabled
                    className='max-w-72 whitespace-normal'
                  >
                    {reason}
                  </ContextMenuItem>
                ) : null}
                {actions.map(action => {
                  const Icon = virtualMachineActionIcons[action]
                  return (
                    <ContextMenuItem
                      key={action}
                      disabled={reason !== null || runner.blocks(machine, action)}
                      onSelect={() => runAction(machine, action)}
                    >
                      <Icon className='size-4' />
                      {actionLabel(action)}
                    </ContextMenuItem>
                  )
                })}
                <ContextMenuItem onSelect={() => handlers.onEditDetails(machine)}>
                  <IconEdit className='size-4' />
                  {tOverview('edit')}
                </ContextMenuItem>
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
                <ContextMenuSeparator />
                <ContextMenuItem
                  variant='danger'
                  disabled={!onCurrentHost(machine)}
                  onSelect={() => handlers.onDelete(machine)}
                >
                  <IconTrash className='size-4' />
                  {tDelete('action')}
                </ContextMenuItem>
              </>
            )
          }}
        />
      </DataGridWorkspace>
      <ConfirmVirtualMachineActionDialog
        action={confirmingBulk ? 'shutdown' : null}
        machineName={bulkName}
        onOpenChange={open => {
          if (!open) setConfirmingBulk(null)
        }}
        onConfirm={() => {
          if (confirmingBulk) void runBulk('shutdown', confirmingBulk)
        }}
      />
      <ConfirmVirtualMachineActionDialog
        action={confirming?.action ?? null}
        machineName={confirming ? machineTitle(confirming.machine) : ''}
        onOpenChange={open => {
          if (!open) setConfirming(null)
        }}
        onConfirm={action => {
          if (confirming) void runner.run(confirming.machine, action)
        }}
      />
    </Section>
  )
}
