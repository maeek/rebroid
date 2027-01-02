/** The kind on the labels of a workspace's container, network and volume, and in its firewall policy. */
export const workspaceKind = "container-workspace";

/**
 * The engine's resources of a workspace. Another module names them the way its
 * starts do, such as the restore, and so does the agent of another server.
 */
export const workspaceResourceNames = (resourcePrefix: string, id: string) => ({
  /** Its network and its container. */
  network: `${resourcePrefix}-workspace-${id}`,
  keptHome: `${resourcePrefix}-workspace-home-${id}`,
  /** The name says that it goes with its container, also when no row says so anymore. */
  temporaryHome: `${resourcePrefix}-workspace-temp-${id}`,
});
