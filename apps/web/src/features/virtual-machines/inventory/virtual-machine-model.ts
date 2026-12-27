import { virtualMachineSearchArtwork } from '@/shared/contracts/workspace-search'
import { virtualMachineSearchText, type VirtualMachineListItem } from '@/shared/model/machines/machine-list-item'
import { isVirtualMachineRunning } from '@/shared/model/machines/virtual-machine-power-actions'
import type { InventoryModel } from '@/shared/model/machines/machine-inventory'

/** What the list asks of a virtual machine. */
export const virtualMachineModel: InventoryModel<VirtualMachineListItem> = {
  href: item => item.href,
  running: item => isVirtualMachineRunning(item.machine.state),
  matchesStatus: ({ machine: { state } }, status) => {
    if (status === 'running') return isVirtualMachineRunning(state)
    if (status === 'paused') return state === 'paused' || state === 'suspended'
    if (status === 'stopped') return state === 'shutoff'
    if (status === 'working') return state === 'shutting-down'
    if (status === 'error') return state === 'crashed'
    return false
  },
  matchesSearch: (item, search) =>
    virtualMachineSearchText(item).includes(search) || !!item.ownerDisplayName?.toLocaleLowerCase().includes(search),
  hostId: item => item.machine.hostId,
  tags: item => item.machine.tags,
  artwork: ({ machine }) => virtualMachineSearchArtwork(machine.icon ?? machine.osIcon, machine.color),
  keywords: ({ machine, ownerDisplayName }) => [machine.name, machine.note, ...machine.tags, ownerDisplayName]
}
