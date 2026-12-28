import type { ContainerWorkspace, ContainerWorkspaces } from '@/shared/contracts/container-workspaces'
import type { MachineInventoryRead } from '@/shared/model/machines/machine-inventory-read'
import type { ContainerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'

export type ContainerWorkspaceInventory = MachineInventoryRead<ContainerWorkspaceAbilities, ContainerWorkspaces>

/** A container workspace as the Machines list holds it. */
export type ContainerWorkspaceListItem = {
  kind: 'container'
  id: string
  name: string
  ownerUserId: string | null
  ownerDisplayName: string | null
  workspace: ContainerWorkspace
}

/** What a container was made from, in the words of the account: its template, or its image once that is deleted. */
export const containerWorkspaceOrigin = ({ template, image }: Pick<ContainerWorkspace, 'template' | 'image'>) =>
  template?.name ?? image.name

export const toContainerWorkspaceListItems = (
  workspaces: readonly ContainerWorkspace[],
  ownerNames: Readonly<Record<string, string>> = {}
): ContainerWorkspaceListItem[] =>
  workspaces.map(workspace => ({
    kind: 'container',
    id: workspace.id,
    name: workspace.name,
    ownerUserId: workspace.ownerUserId,
    ownerDisplayName: workspace.ownerUserId ? (ownerNames[workspace.ownerUserId] ?? null) : null,
    workspace
  }))
