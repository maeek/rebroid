import type { WorkspaceStream, WorkspaceStreamRights } from '@rebroid/core/contracts/container-workspace-streams'

export type {
  ContainerWorkspace,
  ContainerWorkspaceEvent,
  ContainerWorkspaces,
  CreateContainerWorkspace as CreateContainerWorkspaceInput,
  DeleteContainerWorkspace as DeleteContainerWorkspaceInput,
  SaveWorkspaceTemplate as SaveWorkspaceTemplateInput,
  SetWorkspaceIdleLimit as SetWorkspaceIdleLimitInput,
  StartContainerWorkspace as StartContainerWorkspaceInput,
  WorkspaceScreenshot,
  WorkspaceCatalog as ContainerWorkspaceCatalog,
  WorkspaceCatalogImage as ContainerWorkspaceCatalogImage,
  WorkspaceTemplate,
  WorkspaceTemplates,
  WorkspaceTemplateSettings,
  WorkspaceVariable
} from '@rebroid/core/contracts/container-workspaces'

export type {
  SaveWorkspaceRegistry as SaveWorkspaceRegistryInput,
  WorkspaceRegistries,
  WorkspaceRegistry
} from '@rebroid/core/contracts/workspace-registries'

/** What a browser needs to show the screen of a workspace once: the page to frame, and the ticket to post to it. */
export type ContainerWorkspaceStream = {
  /** A page on the console's address. The ticket is never part of it. */
  framePath: WorkspaceStream['path']
  ticket: WorkspaceStream['ticket']
  rights: WorkspaceStreamRights
  /** What the workspace allows, whatever the rights of the account. */
  offers: WorkspaceStream['offers']
  /** The ticket opens the stream until this time. */
  expiresAt: WorkspaceStream['expiresAt']
}
