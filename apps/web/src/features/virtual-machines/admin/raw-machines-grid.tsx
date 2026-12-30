'use client'

import { Fragment, useMemo, useState } from 'react'
import { IconAlertTriangle, IconTerminal2 } from '@tabler/icons-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useLocale, useTranslations } from 'next-intl'
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu'
import { RowActionButton } from '@/components/ui/row-actions'
import { Section } from '@/components/ui/section'
import { Skeleton } from '@/components/ui/skeleton'
import { useAction } from '@/hooks/use-action'
import { useVirtualMachineActionRunner } from '@/hooks/use-virtual-machine-action-runner'
import { formatMemorySize } from '@/lib/format-bytes'
import { useVirtualMachineActions } from '@/shared/machine-actions/virtual-machine/use-virtual-machine-actions'
import { isVirtualMachineHostCurrent, virtualMachineName } from '@/shared/model/machines/machine-list-item'
import { virtualMachineFullPageHref, virtualMachineHref } from '@/shared/model/machines/virtual-machine-links'
import { ownerName } from '@/shared/model/machines/virtual-machine-owners'
import { isVirtualMachineOff, isVirtualMachineRunning } from '@/shared/model/machines/virtual-machine-power-actions'
import { virtualMachineState, type VirtualMachineState } from '@/shared/model/machines/virtual-machine-state'
import { hostResourceKey } from '@/shared/model/virtual-machines/host-resource-key'
import { virtualMachineRef } from '@/shared/model/workflows/machine-refs'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import { DataGrid } from '@/shared/ui/data-grid/data-grid'
import { DataGridEmpty } from '@/shared/ui/data-grid/data-grid-cells'
import { DataGridEmptyState } from '@/shared/ui/data-grid/data-grid-empty-state'
import { dataGridFilterChips, DataGridFilterSelect } from '@/shared/ui/data-grid/data-grid-filter-select'
import { DataGridWorkspace } from '@/shared/ui/data-grid/data-grid-workspace'
import { hostColumn } from '@/shared/ui/data-grid/host-column'
import { useAddressFilters } from '@/shared/ui/data-grid/use-address-filters'
import { useGridDetails } from '@/shared/ui/data-grid/use-grid-details'
import { useAddressGridSearch } from '@/shared/ui/data-grid/use-local-grid-search'
import { useRowSelection } from '@/shared/ui/data-grid/use-row-selection'
import { HostName } from '@/shared/ui/host-name'
import { MachineIconTile } from '@/shared/ui/machine-icon/machine-icon'
import { MachinePulse } from '@/shared/ui/machine-pulse/machine-pulse'
import { MachineRunMark } from '@/shared/ui/machine-state/machine-run-mark'
import { RestartNeeded } from '@/shared/ui/machine-state/restart-needed'
import { useVirtualMachineStateText } from '@/shared/ui/machine-state/virtual-machine-state-badge'
import { ResourceLink } from '@/shared/ui/resource-link'
import { ConfirmVirtualMachineActionDialog } from '@/shared/ui/virtual-machine-actions/confirm-virtual-machine-action-dialog'
import { virtualMachineActionIcons } from '@/shared/ui/virtual-machine-actions/virtual-machine-actions'
import { vmGridPrimaryCell, VmOpenMenuItem, VmStateStatus } from '../grid/vm-grid-cells'
import {
  allFilter,
  filterRawMachines,
  hostIsStale,
  hostName,
  machineTitle,
  noRawMachineFilters,
  rawMachineStateId,
  restartNeededFilter,
  unownedFilter,
  type RawMachineFilters
} from './raw-machine-model'
import type { HostReadStatus, VirtualMachineSummary } from '@/shared/contracts/virtual-machines'
import type { VirtualMachineAccount } from '@/shared/contracts/virtual-machines-admin'
import type { DataGridColumnDef } from '@/shared/ui/data-grid/data-grid-features'
import styles from '@/shared/ui/data-grid/data-grid-table.module.css'

// Only administrators open this page, and they may do everything.
const abilities = virtualMachineAbilities({}, true)

const stateIds = ['running', 'paused', 'stopped', 'crashed', 'suspended', 'shuttingDown', 'unknown'] as const

/** The state, and below it what else there is to know: why the machine is paused, how old this is, or what it waits for. */
const MachineStateCell = ({
  state,
  machine
}: {
  state: VirtualMachineState
  machine: Pick<VirtualMachineSummary, 'hostId' | 'uuid' | 'restartNeeded'>
}) => {
  const t = useTranslations('machines.machineState')
  const { label, reason } = useVirtualMachineStateText()(state)
  const notes = [reason, state.stale ? t('stale') : null].filter(Boolean).join(' · ')
  return (
    <div className='grid min-w-0 gap-1'>
      <VmStateStatus
        tone={state.tone}
        label={label}
      />
      {notes ? <span className='truncate ps-4 text-xs text-foreground-muted'>{notes}</span> : null}
      <MachineRunMark
        machine={virtualMachineRef(machine)}
        linked
        className='ms-4 w-fit'
      />
      {machine.restartNeeded ? <RestartNeeded /> : null}
    </div>
  )
}

const YesNo = ({ value }: { value: boolean }) => {
  const t = useTranslations('virtualMachines.admin.machines.grid')
  return <span className={value ? undefined : 'text-foreground-muted'}>{value ? t('yes') : t('no')}</span>
}

const noAccounts: readonly VirtualMachineAccount[] = []

const filterChoices = { host: null, state: [...stateIds, restartNeededFilter], owner: null, tag: null }

/** Every libvirt machine on every host, with what an administrator can do with each. */
export const RawMachinesGrid = ({
  machines,
  hosts,
  accounts: knownAccounts,
  loading = false
}: {
  machines: VirtualMachineSummary[]
  hosts: readonly HostReadStatus[]
  /** Undefined while they are read. */
  accounts?: readonly VirtualMachineAccount[]
  loading?: boolean
}) => {
  const t = useTranslations('virtualMachines.admin')
  const details = useGridDetails()
  const tGrid = useTranslations('virtualMachines.admin.machines.grid')
  const tState = useTranslations('machines.machineState')
  const locale = useLocale()
  const router = useRouter()
  const runner = useVirtualMachineActionRunner()
  const accounts = knownAccounts ?? noAccounts
  const accountsRead = knownAccounts !== undefined
  const machineActions = useVirtualMachineActions({ runner, accounts, isAdmin: true })
  const { filters: chosenFilters, setFilters, resetFilters } = useAddressFilters(filterChoices)
  // An address may name a host that is gone, which is known once the hosts are read.
  const filters = useMemo(
    () =>
      chosenFilters.host === noRawMachineFilters.host || hosts.some(host => host.hostId === chosenFilters.host)
        ? chosenFilters
        : { ...chosenFilters, host: noRawMachineFilters.host },
    [chosenFilters, hosts]
  )
  const setFilter = (key: keyof RawMachineFilters) => (value: string) => setFilters({ [key]: value })

  const tags = useMemo(() => [...new Set(machines.flatMap(machine => machine.tags))].toSorted(), [machines])
  const owners = useMemo(
    () => accounts.filter(account => machines.some(machine => machine.ownerUserId === account.id)),
    [accounts, machines]
  )
  const filtered = useMemo(() => filterRawMachines(machines, filters), [machines, filters])
  const { rows, focusRow, search } = useAddressGridSearch(filtered, machine => ({
    key: hostResourceKey(machine),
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

  const targetOf = (machine: VirtualMachineSummary) => ({
    machine,
    host: hosts.find(host => host.hostId === machine.hostId)
  })
  const onCurrentHost = (machine: VirtualMachineSummary) => isVirtualMachineHostCurrent(targetOf(machine).host)
  // Why the power actions of a machine cannot run now: its host is not answering, or its state is not known.
  const unavailableReason = (machine: VirtualMachineSummary) => {
    if (!onCurrentHost(machine)) return t('menu.hostUnavailable')
    return machine.state === 'unknown' ? t('menu.stateUnknown') : null
  }

  // Select from the rows on screen: a machine hidden by search or filters leaves the selection.
  const { selectedIds, selected, setSelectedIds, deselect } = useRowSelection(ordered, hostResourceKey)
  const startable = selected.filter(machine => onCurrentHost(machine) && isVirtualMachineOff(machine.state))
  const shutdownable = selected.filter(machine => onCurrentHost(machine) && isVirtualMachineRunning(machine.state))
  const { run, pending: bulkRunning } = useAction()
  const [confirmingBulk, setConfirmingBulk] = useState<VirtualMachineSummary[] | null>(null)
  const runBulk = async (action: 'start' | 'shutdown', targets: VirtualMachineSummary[]) => {
    if (targets.length === 0) return
    await run(async () => {
      const done = await runner.runMany(targets, action)
      deselect(new Set(done.map(hostResourceKey)))
    })
  }
  const bulkName = tGrid('bulkName', { count: confirmingBulk?.length ?? 0 })

  const columns = useMemo<DataGridColumnDef<VirtualMachineSummary>[]>(
    () => [
      ...(hosts.length > 1
        ? [
            hostColumn<VirtualMachineSummary>({
              label: tGrid('columns.host'),
              hostOf: ({ hostId }) => ({ hostId, name: hostName(hosts, hostId) })
            })
          ]
        : []),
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
          skeleton: { kind: 'text', width: 'w-32', tile: true }
        },
        cell: ({ row }) => (
          <span className='flex min-w-0 items-center gap-3'>
            <MachineIconTile
              icon={row.original.icon ?? row.original.osIcon}
              name={virtualMachineName(row.original)}
              color={row.original.color}
              className={styles.rowIcon}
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
            machine={row.original}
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
        cell: ({ row }) => {
          if (row.original.ownerUserId === null) return <DataGridEmpty />
          if (!accountsRead) return <Skeleton className='h-4 w-24' />
          return (
            <span className='truncate'>
              {ownerName(accounts, row.original.ownerUserId) ?? t('owner.unknownAccount')}
            </span>
          )
        }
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
    [accounts, accountsRead, hosts, locale, runner, t, tGrid]
  )

  const stateOptions = [
    ...stateIds.map(id => ({ value: id, label: tState(`state.${id}`) })),
    { value: restartNeededFilter, label: tState('restartNeeded') }
  ]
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
                options={hosts.map(host => ({
                  value: host.hostId,
                  label: (
                    <HostName
                      hostId={host.hostId}
                      name={host.name}
                    />
                  )
                }))}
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
              valueLabel:
                ownerOptions.find(option => option.value === filters.owner)?.label ??
                (accountsRead ? t('owner.unknownAccount') : '…'),
              onClear: () => setFilter('owner')(allFilter)
            },
            {
              id: 'tag',
              label: tGrid('filters.tag'),
              value: filters.tag,
              onClear: () => setFilter('tag')(allFilter)
            }
          ]),
          onReset: resetFilters
        }}
      >
        <DataGrid
          loading={loading}
          columns={columns}
          data={ordered}
          fillPage
          focusRow={focusRow}
          getRowId={hostResourceKey}
          rowDetails={{
            state: details,
            getLabel: machine => machine.name,
            getHref: machine => virtualMachineHref(machine.hostId, machine.uuid)
          }}
          sorting={[{ id: 'name', desc: false }]}
          minWidth='64rem'
          rowActivation={{
            getLabel: machine => tGrid('rowOpen', { name: machine.name }),
            onActivate: machine => router.push(virtualMachineHref(machine.hostId, machine.uuid))
          }}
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
            const action = machineActions.primaryFor(targetOf(machine), abilities, { showUnavailable: true })
            if (!action) return null
            return (
              <RowActionButton
                label={t('menu.quickLabel', { action: action.label, name: machine.name })}
                disabled={action.disabled}
                onClick={action.onSelect}
              >
                <action.icon className='size-4' />
              </RowActionButton>
            )
          }}
          rowContextMenu={({ original: machine }) => {
            const reason = unavailableReason(machine)
            // The two links above the others have names of their own here, and the console opens in any state.
            const groups = machineActions
              .groupsFor(targetOf(machine), abilities, { showUnavailable: true })
              .filter(({ id }) => id !== 'open')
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
                {groups.map(({ id, actions }) => (
                  <Fragment key={id}>
                    {id === 'danger' ? <ContextMenuSeparator /> : null}
                    {actions.map(action => (
                      <ContextMenuItem
                        key={action.id}
                        variant={id === 'danger' ? 'danger' : 'default'}
                        disabled={action.disabled}
                        onSelect={action.onSelect}
                      >
                        <action.icon className='size-4' />
                        {action.label}
                      </ContextMenuItem>
                    ))}
                  </Fragment>
                ))}
              </>
            )
          }}
        />
      </DataGridWorkspace>
      <ConfirmVirtualMachineActionDialog
        action={confirmingBulk ? 'shutdown' : null}
        machineName={bulkName}
        machines={confirmingBulk ?? []}
        onOpenChange={open => {
          if (!open) setConfirmingBulk(null)
        }}
        onConfirm={() => {
          if (confirmingBulk) void runBulk('shutdown', confirmingBulk)
        }}
      />
      {machineActions.dialogs}
    </Section>
  )
}
