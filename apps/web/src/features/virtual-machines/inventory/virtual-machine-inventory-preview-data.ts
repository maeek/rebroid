import { inventoryPreviewVirtualMachines } from '@/shared/model/machines/virtual-machine-preview-data'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import type { VirtualMachineInventory } from '@/shared/model/machines/virtual-machine-inventory'

export const inventoryPreviewVirtualMachineInventory = (
  overrides: { admin?: boolean } = {}
): Extract<VirtualMachineInventory, { status: 'ready' }> => ({
  status: 'ready',
  abilities: virtualMachineAbilities({}, overrides.admin ?? true),
  list: inventoryPreviewVirtualMachines,
  ownerNames: { 'another-owner': 'Alex Kim' },
  loadedAt: 1
})
