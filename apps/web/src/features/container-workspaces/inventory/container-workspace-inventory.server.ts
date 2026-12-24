import { unstable_rethrow } from 'next/navigation'
import 'server-only'
import { containerWorkspacesClient } from '@/server/orchestrator/container-workspaces/client'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { loadFeatureFlags } from '@/server/orchestrator/features'
import { getVisibleOwnerDisplayNames } from '@/server/users/owner-display-names'
import { isFeatureEffective } from '@/shared/model/features/feature-availability'
import { containerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'
import type { ContainerWorkspaceInventory } from './container-workspace-inventory'

/**
 * Reads the container workspaces the Machines list shows. Nothing here throws: an account without access or a feature
 * that is off yields `hidden`, and any read failure yields `unavailable`.
 */
export async function loadContainerWorkspaceInventory(
  user: Awaited<ReturnType<typeof getCurrentUserContext>>
): Promise<ContainerWorkspaceInventory> {
  const abilities = containerWorkspaceAbilities(user.permissions, user.isPlatformAdmin)
  if (!abilities.view) return { status: 'hidden' }
  const flags = await loadFeatureFlags()
  if (!flags) return { status: 'unavailable', abilities }
  if (!isFeatureEffective(flags, 'feature.container-workspaces')) return { status: 'hidden' }
  try {
    const list = await containerWorkspacesClient.list({
      userId: user.ownerUserId,
      scope: user.isPlatformAdmin ? 'all' : 'owner'
    })
    const owners = new Set(list.workspaces.flatMap(({ ownerUserId }) => ownerUserId ?? []))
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
