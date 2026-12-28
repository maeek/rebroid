import 'server-only'
import { containerWorkspacesClient } from '@/server/orchestrator/container-workspaces/client'
import { loadMachineInventory } from '@/server/orchestrator/machine-inventory'
import { containerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'
import type { ContainerWorkspaceInventory } from './container-workspace-inventory'
import type { getCurrentUserContext } from '@/server/orchestrator/current-user'

/** Reads the container workspaces the Machines list shows. Never throws. */
export const loadContainerWorkspaceInventory = (
  user: Awaited<ReturnType<typeof getCurrentUserContext>>
): Promise<ContainerWorkspaceInventory> =>
  loadMachineInventory(user, {
    abilities: containerWorkspaceAbilities(user.permissions, user.isPlatformAdmin),
    feature: 'feature.container-workspaces',
    read: caller => containerWorkspacesClient.list(caller),
    ownersOf: ({ workspaces }) => workspaces.map(({ ownerUserId }) => ownerUserId)
  })
