/**
 * Pure naming rules other modules need to name a container's Docker resources
 * the way its starts do, such as the restore.
 */
export const workspaceResourceNames = (resourcePrefix: string, id: string) => ({
  /** Its network and its container. */
  network: `${resourcePrefix}-workspace-${id}`,
  keptHome: `${resourcePrefix}-workspace-home-${id}`,
  /** The name says that it goes with its container, also when no row says so anymore. */
  temporaryHome: `${resourcePrefix}-workspace-temp-${id}`,
});
