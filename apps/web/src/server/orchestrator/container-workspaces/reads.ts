import 'server-only'
import { z } from 'zod'
import { parseRouteInput } from '@/server/http/route-input'
import { readWhileOn } from '@/server/orchestrator/features'
import { authorizeContainerWorkspaces, authorizeWorkspaceAccount, authorizeWorkspaceTemplates } from './caller'
import { containerWorkspacesClient as client } from './client'
import type { ContainerWorkspaces, WorkspaceTemplates } from '@/shared/contracts/container-workspaces'

/** The workspaces the account may see: none while the feature is off. */
export const readContainerWorkspaces = async (): Promise<ContainerWorkspaces> => {
  const { caller } = await authorizeWorkspaceAccount('view')
  return readWhileOn('feature.container-workspaces', () => client.list(caller), { workspaces: [] })
}

export const readContainerWorkspace = async (id: string) => {
  const { caller } = await authorizeContainerWorkspaces('view')
  return client.get(caller, parseRouteInput(z.uuid(), id, 'Invalid container.'))
}

/** A small picture of the screen, for an account that may open it. */
export const readContainerWorkspaceScreenshot = async (id: string, signal?: AbortSignal) => {
  const { caller } = await authorizeContainerWorkspaces('open')
  return client.screenshot(caller, parseRouteInput(z.uuid(), id, 'Invalid container.'), signal)
}

/** The images a workspace can be made from, and the limits of one account. */
export const readContainerWorkspaceCatalog = async () => {
  const { caller } = await authorizeContainerWorkspaces('view')
  return client.getCatalog(caller)
}

/** The templates the account may start containers from, or every one for an administrator. */
export const readWorkspaceTemplates = async (): Promise<WorkspaceTemplates> => {
  const { caller } = await authorizeContainerWorkspaces('view')
  return client.listTemplates(caller)
}

/** One template with its settings, for its editor. */
export const readWorkspaceTemplate = async (id: string) => {
  const { caller } = await authorizeWorkspaceTemplates()
  return client.getTemplate(caller, parseRouteInput(z.uuid(), id, 'Invalid workspace.'))
}

/** The servers that containers can run on and how each is, for administrators. */
export const readWorkspaceServers = async () => {
  const { caller } = await authorizeWorkspaceTemplates()
  return (await client.listServers(caller)).servers
}

/** The added registries, for administrators. */
export const readWorkspaceRegistries = async () => {
  const { caller } = await authorizeWorkspaceTemplates()
  return client.listRegistries(caller)
}
