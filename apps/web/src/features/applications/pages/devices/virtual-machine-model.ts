import { virtualMachineSearchArtwork } from '@/shared/contracts/workspace-search'
import { virtualMachineSearchText, type VirtualMachineListItem } from '@/shared/model/machines/machine-list-item'
import { isVirtualMachineRunning } from '@/shared/model/machines/virtual-machine-power-actions'

/** What the list asks of a virtual machine. */
export const virtualMachineModel = {
  href: (item: VirtualMachineListItem) => item.href,
  running: (item: VirtualMachineListItem) => isVirtualMachineRunning(item.machine.state),
  matchesStatus: ({ machine: { state } }: VirtualMachineListItem, status: string) => {
    if (status === 'running') return isVirtualMachineRunning(state)
    if (status === 'paused') return state === 'paused' || state === 'suspended'
    if (status === 'stopped') return state === 'shutoff'
    if (status === 'working') return state === 'shutting-down'
    if (status === 'error') return state === 'crashed'
    return false
  },
  matchesSearch: (item: VirtualMachineListItem, search: string) =>
    virtualMachineSearchText(item).includes(search) || !!item.ownerDisplayName?.toLocaleLowerCase().includes(search),
  hostId: (item: VirtualMachineListItem) => item.machine.hostId,
  tags: (item: VirtualMachineListItem) => item.machine.tags,
  artwork: (item: VirtualMachineListItem) => virtualMachineSearchArtwork(item.machine.icon ?? item.machine.osIcon),
  keywords: ({ machine, ownerDisplayName }: VirtualMachineListItem) => [
    machine.name,
    machine.note,
    ...machine.tags,
    ownerDisplayName
  ]
}
