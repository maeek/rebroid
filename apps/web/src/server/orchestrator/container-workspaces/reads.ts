import 'server-only'
import { z } from 'zod'
import { parseRouteInput } from '@/server/http/route-input'
import { readWhileOn } from '@/server/orchestrator/features'
import { authorizeContainerWorkspaces, authorizeWorkspaceAccount } from './caller'
import { containerWorkspacesClient as client } from './client'
import type { ContainerWorkspaces } from '@/shared/contracts/container-workspaces'

/** The workspaces the account may see: none while the feature is off. */
export const readContainerWorkspaces = async (): Promise<ContainerWorkspaces> => {
  const { caller } = await authorizeWorkspaceAccount('view')
  return readWhileOn('feature.container-workspaces', () => client.list(caller), { workspaces: [] })
}

export const readContainerWorkspace = async (id: string) => {
  const { caller } = await authorizeContainerWorkspaces('view')
  return client.get(caller, parseRouteInput(z.uuid(), id, 'Invalid container.'))
}

/** The images a workspace can be made from, and the limits of one account. */
export const readContainerWorkspaceCatalog = async () => {
  const { caller } = await authorizeContainerWorkspaces('view')
  return client.getCatalog(caller)
}
