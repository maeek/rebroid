import 'server-only'
import { containerWorkspacesClient } from '@/server/orchestrator/container-workspaces/client'
import { getCurrentUserContext } from '@/server/orchestrator/current-user'
import { readWhileOn } from '@/server/orchestrator/features'
import { getOwnerDisplayName, getVisibleOwnerDisplayNames } from '@/server/users/owner-display-names'
import {
  containerWorkspaceCondition,
  containerWorkspaceHref,
  parseContainerWorkspaceRecentId,
  type ContainerWorkspaceCondition
} from '@/shared/model/machines/container-workspace'
import { virtualMachineTileSize } from '@/shared/model/machines/virtual-machine-links'
import { containerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'
import type { ContainerWorkspaces } from '@/shared/contracts/container-workspaces'
import type { RecentApp } from '@/shared/contracts/recent-app'

const noWorkspaces: ContainerWorkspaces = { workspaces: [] }

/** The status of the Android set that sorts and tints the entry. Its own condition is what the console shows. */
const statusOf: Record<ContainerWorkspaceCondition, RecentApp['status']> = {
  running: 'running',
  stoppingSoon: 'running',
  starting: 'provisioning',
  downloading: 'provisioning',
  stopping: 'running',
  removing: 'removing',
  stopped: 'stopped',
  failed: 'error',
  unknown: undefined
}

/**
 * The container workspaces among a user's recent visits. One the user can no longer see, a feature that is off and a
 * read that fails all leave the entries out.
 */
export const listRecentContainerWorkspaces = async (
  user: Awaited<ReturnType<typeof getCurrentUserContext>>,
  visits: ReadonlyArray<{ id: string; openedAt: number }>
): Promise<RecentApp[]> => {
  const targets = visits.flatMap(({ id, openedAt }) => {
    const workspaceId = parseContainerWorkspaceRecentId(id)
    return workspaceId ? [{ id, openedAt, workspaceId }] : []
  })
  const abilities = containerWorkspaceAbilities(user.permissions, user.isPlatformAdmin)
  if (targets.length === 0 || !abilities.view) return []
  try {
    const { workspaces } = await readWhileOn(
      'feature.container-workspaces',
      () => containerWorkspacesClient.list({ userId: user.ownerUserId, scope: user.isPlatformAdmin ? 'all' : 'owner' }),
      noWorkspaces
    )
    const visited = targets.flatMap(target => {
      const workspace = workspaces.find(candidate => candidate.id === target.workspaceId)
      return workspace ? [{ ...target, workspace }] : []
    })
    const foreignOwner = ({ ownerUserId }: { ownerUserId?: string | null }) =>
      user.isPlatformAdmin && ownerUserId && ownerUserId !== user.ownerUserId ? ownerUserId : null
    const owners = getVisibleOwnerDisplayNames(user, [
      ...new Set(visited.flatMap(({ workspace }) => foreignOwner(workspace) ?? []))
    ])
    return visited.map(({ id, openedAt, workspaceId, workspace }): RecentApp => {
      const condition = containerWorkspaceCondition(workspace)
      const owner = foreignOwner(workspace)
      return {
        id,
        name: workspace.name,
        openedAt,
        href: containerWorkspaceHref(workspaceId),
        status: statusOf[condition],
        // The state that tints a stopping device as busy.
        statusKey: condition === 'stopping' ? 'stopping' : null,
        displaySize: virtualMachineTileSize,
        ownerDisplayName: owner ? getOwnerDisplayName(owners, owner) : null,
        workspace: {
          imageId: workspace.image.id,
          color: workspace.color,
          condition,
          canViewScreen: abilities.open && workspace.ownerUserId === user.ownerUserId
        },
        machine: { kind: 'container', target: workspace, abilities }
      }
    })
  } catch {
    return []
  }
}
