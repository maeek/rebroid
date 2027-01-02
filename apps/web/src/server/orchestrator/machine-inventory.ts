import { unstable_rethrow } from 'next/navigation'
import 'server-only'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { getVisibleOwnerDisplayNames } from '@/server/users/owner-display-names'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import type { getCurrentUserContext } from '@/server/orchestrator/current-user'
import type { MachineInventoryRead } from '@/shared/model/machines/machine-inventory-read'

/**
 * Reads one kind of machine for the Machines list. Nothing here throws: an account without access or a feature that is
 * off yields `hidden`, and any read failure yields `unavailable`.
 */
export const loadMachineInventory = async <Abilities extends { view: boolean }, List>(
  user: Awaited<ReturnType<typeof getCurrentUserContext>>,
  {
    abilities,
    feature,
    read,
    ownersOf
  }: {
    abilities: Abilities
    feature: Parameters<typeof isFeatureEffective>[1]
    read: (caller: { userId: string; scope: 'all' | 'owner'; groupIds: readonly string[] }) => Promise<List>
    ownersOf: (list: List) => (string | null)[]
  }
): Promise<MachineInventoryRead<Abilities, List>> => {
  if (!abilities.view) return { status: 'hidden' }
  const flags = await loadFeatureFlags()
  if (!flags) return { status: 'unavailable', abilities }
  if (!isFeatureEffective(flags, feature)) return { status: 'hidden' }
  try {
    const list = await read({
      userId: user.ownerUserId,
      scope: user.isPlatformAdmin ? 'all' : 'owner',
      groupIds: user.groupIds
    })
    const owners = new Set(ownersOf(list).flatMap(owner => owner ?? []))
    owners.delete(user.ownerUserId)
    return {
      status: 'ready',
      abilities,
      list,
      ownerNames: Object.fromEntries(getVisibleOwnerDisplayNames(user, [...owners]))
    }
  } catch (error) {
    unstable_rethrow(error)
    return { status: 'unavailable', abilities }
  }
}
