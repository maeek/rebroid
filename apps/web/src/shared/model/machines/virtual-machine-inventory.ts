import type { MachineInventoryRead } from './machine-inventory-read'
import type { VirtualMachineList } from '@/shared/contracts/virtual-machines'
import type { VirtualMachineAbilities } from '@/shared/permissions/virtual-machines'

type InventoryRead = MachineInventoryRead<VirtualMachineAbilities, VirtualMachineList>

/** The list shows a notice in place of machines it could not read, while devices render as usual. */
export type VirtualMachineInventory =
  | Exclude<InventoryRead, { status: 'ready' }>
  /** `loadedAt` is when the server read the list, in epoch milliseconds. */
  | (Extract<InventoryRead, { status: 'ready' }> & { loadedAt: number })
