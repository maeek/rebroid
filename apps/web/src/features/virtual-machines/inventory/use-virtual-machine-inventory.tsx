import { useEffect, useEffectEvent, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { useVirtualMachineActionRunner } from '@/hooks/use-virtual-machine-action-runner'
import { useVirtualMachineActions } from '@/shared/machine-actions/virtual-machine/use-virtual-machine-actions'
import { useStreamLive } from '@/shared/model/live/live-events-provider'
import {
  machineSelectionPart,
  machineSelectionState,
  matchesInventory
} from '@/shared/model/machines/machine-inventory'
import {
  isVirtualMachineHostCurrent,
  toVirtualMachineListItems,
  type VirtualMachineListItem
} from '@/shared/model/machines/machine-list-item'
import { isVirtualMachineOff, isVirtualMachineRunning } from '@/shared/model/machines/virtual-machine-power-actions'
import { virtualMachineState } from '@/shared/model/machines/virtual-machine-state'
import { virtualMachineListQueryKey } from '@/shared/model/virtual-machines/query-keys'
import { readVirtualMachines } from '@/shared/model/virtual-machines/virtual-machine-cache'
import { virtualMachineRef } from '@/shared/model/workflows/machine-refs'
import { HostReadStatusNotices } from '@/shared/ui/machine-state/host-read-status-notices'
import { useVirtualMachineStateText } from '@/shared/ui/machine-state/virtual-machine-state-badge'
import { machineTileRatio } from '@/shared/ui/machine-tile/machine-tile'
import { virtualMachineModel } from './virtual-machine-model'
import { VirtualMachineInventoryRow } from './virtual-machine-row'
import { VirtualMachineInventoryTile } from './virtual-machine-tile'
import type { VirtualMachineList } from '@/shared/contracts/virtual-machines'
import type {
  InventoryFilterDefinition,
  InventoryFilters,
  InventoryKind,
  InventorySelection
} from '@/shared/model/machines/machine-inventory'
import type { VirtualMachineInventory } from '@/shared/model/machines/virtual-machine-inventory'
import type { VirtualMachineAbilities } from '@/shared/permissions/virtual-machines'

const noItems: VirtualMachineListItem[] = []
const targetOf = ({ machine }: VirtualMachineListItem) => ({ hostId: machine.hostId, uuid: machine.uuid })

/** Virtual machines, as the machine list shows them, with their part of the shared selection. */
export function useVirtualMachineInventory({
  inventory,
  filters,
  userId,
  showOwner,
  isAdmin = false,
  selection
}: {
  /** Undefined until it is read. */
  inventory: VirtualMachineInventory | undefined
  filters: InventoryFilters
  userId: string
  showOwner: boolean
  /** Administrators change who owns a machine. */
  isAdmin?: boolean
  selection: InventorySelection
}): InventoryKind<VirtualMachineListItem> {
  const t = useTranslations('machines')
  const tMachine = useTranslations('virtualMachines')
  const stateText = useVirtualMachineStateText()
  const queryClient = useQueryClient()
  const runner = useVirtualMachineActionRunner()
  const [working, setWorking] = useState(false)
  const ready = inventory?.status === 'ready' ? inventory : null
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
  const abilities = inventory && inventory.status !== 'hidden' ? inventory.abilities : null
  const shown = abilities !== null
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

  const actions = useVirtualMachineActions({ runner, isAdmin, busy: working })
  const reachable = rows.filter(item => selection.ids.has(item.id) && isVirtualMachineHostCurrent(item.host))
  const bulkAction = (action: 'start' | 'shutdown', targets: VirtualMachineListItem[]) => ({
    targets,
    machines: targets.map(({ machine }) => virtualMachineRef(machine)),
    run: async () => {
      setWorking(true)
      try {
        const done = await runner.runMany(
          targets.map(item => ({ id: item.id, ...targetOf(item) })),
          action
        )
        return new Set(done.map(({ id }) => id))
      } finally {
        setWorking(false)
      }
    }
  })
  // Each machine's own page asks what becomes of its disks, so several are not deleted at once.
  const part = machineSelectionPart({
    working,
    actions: {
      start: abilities?.start
        ? bulkAction(
            'start',
            reachable.filter(({ machine }) => isVirtualMachineOff(machine.state))
          )
        : undefined,
      shutdown: abilities?.stop
        ? {
            ...bulkAction(
              'shutdown',
              reachable.filter(({ machine }) => isVirtualMachineRunning(machine.state))
            ),
            consequence: tMachine('confirm.shutdown.description')
          }
        : undefined
    }
  })

  const cardProps = (item: VirtualMachineListItem, allowed: VirtualMachineAbilities) => ({
    item,
    shuttingDown: runner.shutdownInFlight(targetOf(item)),
    groups: actions.groupsFor(item, allowed),
    quickAction: actions.primaryFor(item, allowed),
    selection: machineSelectionState(selection, part, item.id)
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
  return {
    id: 'vm',
    model: virtualMachineModel,
    pageParam: 'vmPage',
    shown,
    pending: !inventory || (ready !== null && !list),
    all,
    rows,
    failed: inventory?.status === 'unavailable' && !list,
    selection: part,
    filterDefinitions,
    statusChoices: ['paused'],
    detail: item =>
      [
        stateText(virtualMachineState(item.machine, { stale: item.host?.stale })).text,
        item.host?.name ?? item.machine.hostId
      ].join(' · '),
    ratio: () => machineTileRatio,
    row: item =>
      abilities && (
        <VirtualMachineInventoryRow
          key={item.id}
          showOwner={showOwner}
          {...cardProps(item, abilities)}
        />
      ),
    tile: (item, identifier) =>
      abilities && (
        <VirtualMachineInventoryTile
          key={item.id}
          // As with devices, a list shows nobody the screens of other accounts.
          showScreen={
            abilities.openConsole &&
            isVirtualMachineHostCurrent(item.host) &&
            (!item.machine.ownerUserId || item.machine.ownerUserId === userId)
          }
          showHost={(list?.hosts.length ?? 0) > 1}
          identifier={identifier}
          onSelect={part && (() => selection.start([item.id]))}
          {...cardProps(item, abilities)}
        />
      ),
    notices: shown && <HostReadStatusNotices hosts={list?.hosts ?? []} />,
    dialogs: actions.dialogs
  }
}
