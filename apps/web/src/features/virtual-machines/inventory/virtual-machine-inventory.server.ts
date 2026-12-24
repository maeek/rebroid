import { unstable_rethrow } from 'next/navigation'
import 'server-only'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { orchestratorVirtualMachinesClient } from '@/server/orchestrator/virtual-machines/client'
import { getVisibleOwnerDisplayNames } from '@/server/users/owner-display-names'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { virtualMachineAbilities } from '@/shared/permissions/virtual-machines'
import type { VirtualMachineInventory } from '@/shared/model/machines/virtual-machine-inventory'

/**
 * Reads the virtual machines the Machines list shows, next to the device reads. Nothing here throws: an account
 * without access or a feature that is off yields `hidden`, and any read failure yields `unavailable`.
 */
export async function loadVirtualMachineInventory(
  user: Awaited<ReturnType<typeof getCurrentUserContext>>
): Promise<VirtualMachineInventory> {
  const abilities = virtualMachineAbilities(user.permissions, user.isPlatformAdmin)
  if (!abilities.view) return { status: 'hidden' }
  const flags = await loadFeatureFlags()
  if (!flags) return { status: 'unavailable', abilities }
  if (!isFeatureEffective(flags, 'feature.virtual-machines')) return { status: 'hidden' }
  try {
    const list = await orchestratorVirtualMachinesClient.listMachines({
      userId: user.ownerUserId,
      scope: user.isPlatformAdmin ? 'all' : 'owner'
    })
    const foreignOwners = new Set<string>()
    for (const machine of list.machines) {
      if (machine.ownerUserId && machine.ownerUserId !== user.ownerUserId) foreignOwners.add(machine.ownerUserId)
    }
    const names = getVisibleOwnerDisplayNames(user, [...foreignOwners])
    return { status: 'ready', abilities, list, ownerNames: Object.fromEntries(names), loadedAt: Date.now() }
  } catch (error) {
    unstable_rethrow(error)
    return { status: 'unavailable', abilities }
  }
}
