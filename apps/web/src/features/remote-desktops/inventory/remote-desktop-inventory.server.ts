import { unstable_rethrow } from 'next/navigation'
import 'server-only'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { remoteDesktopsClient } from '@/server/orchestrator/remote-desktops/client'
import { getVisibleOwnerDisplayNames } from '@/server/users/owner-display-names'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { remoteDesktopAbilities } from '@/shared/permissions/remote-desktops'
import type { RemoteDesktopInventory } from './remote-desktop-inventory'

/**
 * Reads the remote desktops the Machines list shows. Nothing here throws: an account without access or a feature that
 * is off yields `hidden`, and any read failure yields `unavailable`.
 */
export async function loadRemoteDesktopInventory(
  user: Awaited<ReturnType<typeof getCurrentUserContext>>
): Promise<RemoteDesktopInventory> {
  const abilities = remoteDesktopAbilities(user.permissions, user.isPlatformAdmin)
  if (!abilities.view) return { status: 'hidden' }
  const flags = await loadFeatureFlags()
  if (!flags) return { status: 'unavailable', abilities }
  if (!isFeatureEffective(flags, 'feature.remote-desktops')) return { status: 'hidden' }
  try {
    const list = await remoteDesktopsClient.list({
      userId: user.ownerUserId,
      scope: user.isPlatformAdmin ? 'all' : 'owner'
    })
    const owners = new Set(list.remoteDesktops.map(({ ownerUserId }) => ownerUserId))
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
