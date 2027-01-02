import { containerWorkspaceSearchArtwork } from '@/shared/contracts/workspace-search'
import { containerWorkspaceHref } from '@/shared/model/machines/container-workspace'
import { containerWorkspaceOrigin, type ContainerWorkspaceListItem } from './container-workspace-inventory'
import type { InventoryModel } from '@/shared/model/machines/machine-inventory'

/** What the list asks of a container workspace. */
export const containerWorkspaceModel: InventoryModel<ContainerWorkspaceListItem> = {
  href: item => containerWorkspaceHref(item.id),
  hostId: item => item.workspace.server.id,
  running: item => item.workspace.state === 'running',
  matchesStatus: ({ workspace: { state, problem } }, status) => {
    if (status === 'running' || status === 'stopped') return state === status
    if (status === 'working') return state === 'starting' || state === 'stopping' || state === 'removing'
    if (status === 'error') return problem !== null || state === 'unknown'
    return false
  },
  matchesSearch: ({ name, ownerDisplayName, workspace }, search) =>
    [name, containerWorkspaceOrigin(workspace), workspace.image.name, workspace.server.name, ownerDisplayName].some(
      text => text?.toLocaleLowerCase().includes(search)
    ),
  artwork: ({ workspace }) => containerWorkspaceSearchArtwork(workspace.image.id, workspace.color),
  keywords: ({ workspace, ownerDisplayName }) => [
    containerWorkspaceOrigin(workspace),
    workspace.image.name,
    ownerDisplayName
  ]
}
