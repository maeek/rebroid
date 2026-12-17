import type { VirtualMachineList } from '@/shared/contracts/virtual-machines'
import type { VirtualMachineAbilities } from '@/shared/permissions/virtual-machines'

/**
 * What the server read of virtual machines for the Machines list. A failure never fails the page: it becomes
 * `unavailable`, and the list shows a notice in place of the machines while devices render as usual.
 */
export type VirtualMachineInventory =
  /** The account may not see machines, or the feature is off: the list says nothing about them. */
  | { status: 'hidden' }
  | { status: 'unavailable'; abilities: VirtualMachineAbilities }
  | {
      status: 'ready'
      abilities: VirtualMachineAbilities
      list: VirtualMachineList
      /** Owner names by user id, read for administrators only. */
      ownerNames: Record<string, string>
      /** When the server read the list, in epoch milliseconds. */
      loadedAt: number
    }
