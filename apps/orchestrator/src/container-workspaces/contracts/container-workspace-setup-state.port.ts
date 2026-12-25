export const CONTAINER_WORKSPACE_SETUP_STATE = Symbol(
  'CONTAINER_WORKSPACE_SETUP_STATE',
);

/** What people have set up for container workspaces, for the setup-screen restore check. */
export interface ContainerWorkspaceSetupStatePort {
  count(): Promise<{ workspaces: number; templates: number }>;
}
