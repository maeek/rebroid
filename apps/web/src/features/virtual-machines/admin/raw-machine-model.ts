import { virtualMachineState } from '@/shared/model/machines/virtual-machine-state'
import type {
  HostReadStatus,
  VirtualMachineLifecycleAction,
  VirtualMachineSummary,
  VirtualMachineXml
} from '@/shared/contracts/virtual-machines'
import type { VirtualMachineAccount } from '@/shared/contracts/virtual-machines-admin'

/** The XML the server read for a machine page, or why there is none. */
export type RawMachineXml = { xml: VirtualMachineXml } | { failed: true } | { restricted: true }

export const allFilter = 'all'
export const unownedFilter = 'unowned'

/** The name Rebroid shows for a machine: its display name, else the libvirt name. */
export const machineTitle = (machine: Pick<VirtualMachineSummary, 'name' | 'displayName'>) =>
  machine.displayName ?? machine.name

/** The lifecycle actions libvirt accepts in a state, in menu order. Nothing is offered while the state is unknown. */
export const lifecycleActionsFor = (
  state: VirtualMachineSummary['state'],
  shutdownInFlight = false
): VirtualMachineLifecycleAction[] => {
  switch (state) {
    case 'running':
    case 'blocked':
      return shutdownInFlight
        ? ['reboot', 'pause', 'force-off', 'reset']
        : ['shutdown', 'reboot', 'pause', 'force-off', 'reset']
    case 'paused':
      return ['resume', 'force-off']
    case 'suspended':
    case 'shutting-down':
      return ['force-off']
    case 'shutoff':
    case 'crashed':
      return ['start']
    case 'unknown':
      return []
  }
}

/** The one action a row offers inline: Start when stopped, Shut down when running. */
export const quickActionFor = (
  state: VirtualMachineSummary['state'],
  shutdownInFlight = false
): VirtualMachineLifecycleAction | null => {
  const actions = lifecycleActionsFor(state, shutdownInFlight)
  if (actions.includes('start')) return 'start'
  return actions.includes('shutdown') ? 'shutdown' : null
}

export const ownerName = (accounts: readonly VirtualMachineAccount[], ownerUserId: string | null) =>
  ownerUserId === null ? null : (accounts.find(account => account.id === ownerUserId)?.name ?? null)

export type RawMachineFilters = { host: string; state: string; owner: string; tag: string }

export const noRawMachineFilters: RawMachineFilters = {
  host: allFilter,
  state: allFilter,
  owner: allFilter,
  tag: allFilter
}

export const rawMachineStateId = (machine: Pick<VirtualMachineSummary, 'state' | 'stateReason'>) =>
  virtualMachineState(machine).labelKey

export const filterRawMachines = (machines: readonly VirtualMachineSummary[], filters: RawMachineFilters) =>
  machines.filter(machine => {
    if (filters.host !== allFilter && machine.hostId !== filters.host) return false
    if (filters.state !== allFilter && rawMachineStateId(machine) !== filters.state) return false
    if (filters.owner === unownedFilter && machine.ownerUserId !== null) return false
    if (filters.owner !== allFilter && filters.owner !== unownedFilter && machine.ownerUserId !== filters.owner)
      return false
    return filters.tag === allFilter || machine.tags.includes(filters.tag)
  })

export const hostName = (hosts: readonly HostReadStatus[], hostId: string) =>
  hosts.find(host => host.hostId === hostId)?.name ?? hostId

/** A machine is stale when the host that reported it stopped answering. */
export const hostIsStale = (hosts: readonly HostReadStatus[], hostId: string) =>
  hosts.find(host => host.hostId === hostId)?.stale ?? false
