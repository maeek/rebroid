import { useEffect, useEffectEvent, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useVirtualMachineActionRunner } from '@/hooks/use-virtual-machine-action-runner'
import { useStreamLive } from '@/shared/model/live/live-events-provider'
import { matchesInventory } from '@/shared/model/machines/machine-inventory'
import {
  isVirtualMachineHostCurrent,
  toVirtualMachineListItems,
  type VirtualMachineListItem
} from '@/shared/model/machines/machine-list-item'
import { isVirtualMachineOff, isVirtualMachineRunning } from '@/shared/model/machines/virtual-machine-power-actions'
import { virtualMachineState } from '@/shared/model/machines/virtual-machine-state'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import { readVirtualMachines } from '@/shared/model/virtual-machines/virtual-machine-cache'
import { HostReadStatusNotices } from '@/shared/ui/machine-state/host-read-status-notices'
import { useVirtualMachineStateText } from '@/shared/ui/machine-state/virtual-machine-state-badge'
import {
  ConfirmVirtualMachineActionDialog,
  needsVirtualMachineConfirmation,
  type ConfirmedVirtualMachineAction
} from '@/shared/ui/virtual-machine-actions/confirm-virtual-machine-action-dialog'
import { virtualMachineModel } from './virtual-machine-model'
import { VirtualMachineInventoryRow } from './virtual-machine-row'
import { VirtualMachineInventoryTile, virtualMachineTileRatio } from './virtual-machine-tile'
import type { VirtualMachineLifecycleAction, VirtualMachineList } from '@/shared/contracts/virtual-machines'
import type {
  InventoryFilterDefinition,
  InventoryFilters,
  InventoryKind,
  InventorySelection,
  MachineSelectionActions
} from '@/shared/model/machines/machine-inventory'
import type { VirtualMachineInventory } from '@/shared/model/machines/virtual-machine-inventory'

const noItems: VirtualMachineListItem[] = []
const targetOf = ({ machine }: VirtualMachineListItem) => ({ hostId: machine.hostId, uuid: machine.uuid })

/** Virtual machines, as the machine list shows them, with their part of the shared selection. */
export function useVirtualMachineInventory({
  inventory,
  filters,
  userId,
  showOwner,
  selection
}: {
  inventory: VirtualMachineInventory
  filters: InventoryFilters
  userId: string
  showOwner: boolean
  selection: InventorySelection
}) {
  const t = useTranslations('machines')
  const stateText = useVirtualMachineStateText()
  const queryClient = useQueryClient()
  const runner = useVirtualMachineActionRunner()
  const [confirming, setConfirming] = useState<{
    item: VirtualMachineListItem
    action: ConfirmedVirtualMachineAction
  } | null>(null)
  const [working, setWorking] = useState(false)
  const ready = inventory.status === 'ready' ? inventory : null
  const { data } = useQuery<VirtualMachineList>({
    queryKey: virtualMachineListQueryKey,
    queryFn: readVirtualMachines,
    // The live stream and the actions keep the cache current; the server's read seeds it.
    enabled: false,
    initialData: ready?.list,
    initialDataUpdatedAt: ready?.loadedAt
  })
  const live = useStreamLive()
  const seed = useEffectEvent(() => {
    if (!ready) return
    const cached = queryClient.getQueryState(virtualMachineListQueryKey)
    // Nothing is newer than the live list. Its time is this clock's and the read's is the server's, which may be ahead.
    if (cached?.data && live) return
    if (!cached?.dataUpdatedAt || cached.dataUpdatedAt < ready.loadedAt)
      queryClient.setQueryData(virtualMachineListQueryKey, ready.list, { updatedAt: ready.loadedAt })
  })
  useEffect(() => seed(), [ready])
  const shown = inventory.status !== 'hidden'
  const abilities = shown ? inventory.abilities : null
  const list = shown ? data : undefined
  const ownerNames = ready?.ownerNames
  const all = useMemo(
    () => (list ? toVirtualMachineListItems(list.machines, list.hosts, ownerNames) : noItems),
    [list, ownerNames]
  )
  const rows = useMemo(
    () => all.filter(item => matchesInventory(item, virtualMachineModel, filters, userId)),
    [all, filters, userId]
  )

  const selected = rows.filter(item => selection.machineIds.has(item.id))
  const reachable = selected.filter(item => isVirtualMachineHostCurrent(item.host))
  const startable = abilities?.start ? reachable.filter(item => isVirtualMachineOff(item.machine.state)) : []
  const shutdownable = abilities?.stop ? reachable.filter(item => isVirtualMachineRunning(item.machine.state)) : []
  const runBulk = async (action: 'start' | 'shutdown', items: VirtualMachineListItem[]) => {
    if (items.length === 0 || working) return
    setWorking(true)
    try {
      const done = await runner.runMany(
        items.map(item => ({ id: item.id, ...targetOf(item) })),
        action
      )
      const doneIds = new Set(done.map(({ id }) => id))
      const failed = items.filter(item => !doneIds.has(item.id))
      selection.setMachineIds(new Set(failed.map(item => item.id)))
      if (failed.length === 0 && selection.deviceCount === 0) selection.end()
    } finally {
      setWorking(false)
    }
  }
  const selectionActions: MachineSelectionActions | undefined =
    abilities && rows.length > 0
      ? {
          canStart: abilities.start,
          canShutdown: abilities.stop,
          startableCount: startable.length,
          shutdownableCount: shutdownable.length,
          selectionCount: selected.length,
          allSelected: selected.length === rows.length,
          working,
          onStart: () => void runBulk('start', startable),
          onShutdown: () => void runBulk('shutdown', shutdownable),
          onSelectAll: () => selection.setMachineIds(new Set(rows.map(item => item.id))),
          onClear: () => selection.setMachineIds(new Set())
        }
      : undefined

  const cardProps = (item: VirtualMachineListItem) => ({
    item,
    isBlocked: (action: VirtualMachineLifecycleAction) =>
      runner.blocks(targetOf(item), action) || (working && action !== 'force-off'),
    shuttingDown: runner.shutdownInFlight(targetOf(item)),
    selection: selection.active
      ? { selected: selection.machineIds.has(item.id), onToggle: () => selection.toggleMachine(item.id) }
      : undefined,
    onAction: (action: VirtualMachineLifecycleAction) => {
      if (needsVirtualMachineConfirmation(action)) setConfirming({ item, action })
      else void runner.run(targetOf(item), action)
    }
  })
  const hosts = Object.fromEntries((list?.hosts ?? []).map(host => [host.hostId, host.name]))
  const tags = Object.fromEntries([...new Set(all.flatMap(item => item.machine.tags))].sort().map(tag => [tag, tag]))
  const filterDefinition = (param: 'host' | 'tag', choices: Record<string, string>): InventoryFilterDefinition => ({
    label: t(`filters.${param}.label`),
    param,
    value: filters[param],
    choices: { all: t(`filters.${param}.all`), ...choices }
  })
  const filterDefinitions = [
    ...(all.length > 0 ? [filterDefinition('host', hosts)] : []),
    ...(Object.keys(tags).length > 0 ? [filterDefinition('tag', tags)] : [])
  ]
  const kind: InventoryKind<VirtualMachineListItem> = {
    id: 'vm',
    model: virtualMachineModel,
    pageParam: 'vmPage',
    shown,
    all,
    rows,
    failed: inventory.status === 'unavailable' && !list,
    selectable: rows.length > 0 && !!abilities && (abilities.start || abilities.stop),
    filterDefinitions,
    statusChoices: ['paused'],
    detail: item =>
      [
        stateText(virtualMachineState(item.machine, { stale: item.host?.stale })).text,
        item.host?.name ?? item.machine.hostId
      ].join(' · '),
    ratio: () => virtualMachineTileRatio,
    row: item =>
      abilities && (
        <VirtualMachineInventoryRow
          key={item.id}
          abilities={abilities}
          showOwner={showOwner}
          {...cardProps(item)}
        />
      ),
    tile: (item, identifier) =>
      abilities && (
        <VirtualMachineInventoryTile
          key={item.id}
          abilities={abilities}
          // As with devices, a list shows nobody the screens of other accounts.
          showScreen={
            abilities.openConsole &&
            isVirtualMachineHostCurrent(item.host) &&
            (!item.machine.ownerUserId || item.machine.ownerUserId === userId)
          }
          showHost={(list?.hosts.length ?? 0) > 1}
          identifier={identifier}
          onSelect={abilities.start || abilities.stop ? () => selection.start(item.id) : undefined}
          {...cardProps(item)}
        />
      ),
    notices: shown && <HostReadStatusNotices hosts={list?.hosts ?? []} />,
    dialogs: (
      <ConfirmVirtualMachineActionDialog
        action={confirming?.action ?? null}
        machineName={confirming?.item.name ?? ''}
        onOpenChange={open => {
          if (!open) setConfirming(null)
        }}
        onConfirm={action => {
          if (confirming) void runner.run(targetOf(confirming.item), action)
        }}
      />
    )
  }
  return { kind, selectionActions, selectedCount: selected.length, working }
}
