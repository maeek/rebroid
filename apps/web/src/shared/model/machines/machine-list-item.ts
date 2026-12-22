import { virtualMachineHref, virtualMachineRecentId } from './virtual-machine-links'
import type { AppGalleryItem } from '@/shared/contracts/application-gallery'
import type { ExternalDevice } from '@/shared/contracts/external-device'
import type { HostReadStatus, VirtualMachineSummary } from '@/shared/contracts/virtual-machines'
import type { Route } from 'next'

/** A virtual machine as the Machines list holds it. It wraps the orchestrator's summary, so no device type widens. */
export type VirtualMachineListItem = {
  kind: 'vm'
  /** The machine's id in the recent machines list; unique across hosts. */
  id: string
  /** The display name, else the libvirt name. */
  name: string
  ownerUserId: string | null
  /** The owner's name, known to administrators only. */
  ownerDisplayName: string | null
  machine: VirtualMachineSummary
  host: HostReadStatus | undefined
  href: Route
}

/**
 * One row of the Machines list. Each kind keeps its own DTO underneath: Android devices keep the `managed` tag the
 * device code uses, external devices their own, and virtual machines wrap the orchestrator's summary.
 */
export type MachineListItem = AppGalleryItem | ExternalDevice | VirtualMachineListItem

/** The name a machine shows: what its owner chose in Rebroid, else the libvirt name. */
export const virtualMachineName = (machine: Pick<VirtualMachineSummary, 'displayName' | 'name'>) =>
  machine.displayName?.trim() || machine.name

/** The VMs that belong in Machines: those that have an owner. The raw list under Administration shows the rest. */
export const toVirtualMachineListItems = (
  machines: readonly VirtualMachineSummary[],
  hosts: readonly HostReadStatus[],
  ownerNames: Readonly<Record<string, string>> = {}
): VirtualMachineListItem[] => {
  const hostById = new Map(hosts.map(host => [host.hostId, host]))
  return machines
    .filter(machine => machine.ownerUserId !== null)
    .map(machine => ({
      kind: 'vm',
      id: virtualMachineRecentId(machine.hostId, machine.uuid),
      name: virtualMachineName(machine),
      ownerUserId: machine.ownerUserId,
      ownerDisplayName: machine.ownerUserId ? (ownerNames[machine.ownerUserId] ?? null) : null,
      machine,
      host: hostById.get(machine.hostId),
      href: virtualMachineHref(machine.hostId, machine.uuid)
    }))
}

/** Whether a host's reads can be trusted for its machines' actions: connected and not showing last-known data. */
export const isVirtualMachineHostCurrent = (host: HostReadStatus | undefined) =>
  host !== undefined && host.available && !host.stale

/** Text a search for a machine matches: names, the libvirt name, tags and the note. */
export const virtualMachineSearchText = (item: VirtualMachineListItem) =>
  [item.name, item.machine.name, item.machine.displayName, item.machine.note, ...item.machine.tags, item.host?.name]
    .filter((value): value is string => !!value)
    .join('\n')
    .toLocaleLowerCase()
