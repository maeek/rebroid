import type { ContainerWorkspace, ContainerWorkspaces } from '@/shared/contracts/container-workspaces'
import type { ContainerWorkspaceAbilities } from '@/shared/permissions/container-workspaces'

/** What the server read of container workspaces for the Machines list. A failure never fails the page. */
export type ContainerWorkspaceInventory =
  /** The account may not see them, or the feature is off: the list says nothing about them. */
  | { status: 'hidden' }
  | { status: 'unavailable'; abilities: ContainerWorkspaceAbilities }
  | {
      status: 'ready'
      abilities: ContainerWorkspaceAbilities
      list: ContainerWorkspaces
      /** Owner names by user id, read for administrators only. */
      ownerNames: Record<string, string>
    }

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
