import 'server-only'
import { loadMachineInventory } from '@/server/orchestrator/machine-inventory'
import { orchestratorVirtualMachinesClient } from '@/server/orchestrator/virtual-machines/client'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import type { getCurrentUserContext } from '@/server/orchestrator/current-user'
import type { VirtualMachineInventory } from '@/shared/model/machines/virtual-machine-inventory'

/** Reads the virtual machines the Machines list shows, next to the device reads. Never throws. */
export async function loadVirtualMachineInventory(
  user: Awaited<ReturnType<typeof getCurrentUserContext>>
): Promise<VirtualMachineInventory> {
  const inventory = await loadMachineInventory(user, {
    abilities: virtualMachineAbilities(user.permissions, user.isPlatformAdmin),
    feature: 'feature.virtual-machines',
    read: caller => orchestratorVirtualMachinesClient.listMachines(caller),
    ownersOf: ({ machines }) => machines.map(({ ownerUserId }) => ownerUserId)
  })
  return inventory.status === 'ready' ? { ...inventory, loadedAt: Date.now() } : inventory
}
