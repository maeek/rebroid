import { virtualMachineState } from '@/shared/model/machines/virtual-machine-state'
import type { HostReadStatus, VirtualMachineSummary, VirtualMachineXml } from '@/shared/contracts/virtual-machines'

/** The XML the server read for a machine page, or why there is none. */
export type RawMachineXml = { xml: VirtualMachineXml } | { failed: true } | { restricted: true }

export const allFilter = 'all'
export const unownedFilter = 'unowned'

/** The name Rebroid shows for a machine: its display name, else the libvirt name. */
export const machineTitle = (machine: Pick<VirtualMachineSummary, 'name' | 'displayName'>) =>
  machine.displayName ?? machine.name

export type RawMachineFilters = { host: string; state: string; owner: string; tag: string }

export const noRawMachineFilters: RawMachineFilters = {
  host: allFilter,
  state: allFilter,
  owner: allFilter,
  tag: allFilter
}

/** The choice among the states that finds the machines whose saved settings wait for a restart. */
export const restartNeededFilter = 'restartNeeded'

export const rawMachineStateId = (machine: Pick<VirtualMachineSummary, 'state' | 'stateReason'>) =>
  virtualMachineState(machine).labelKey

export const filterRawMachines = (machines: readonly VirtualMachineSummary[], filters: RawMachineFilters) =>
  machines.filter(machine => {
    if (filters.host !== allFilter && machine.hostId !== filters.host) return false
    if (filters.state === restartNeededFilter && !machine.restartNeeded) return false
    if (
      filters.state !== allFilter &&
      filters.state !== restartNeededFilter &&
      rawMachineStateId(machine) !== filters.state
    )
      return false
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
