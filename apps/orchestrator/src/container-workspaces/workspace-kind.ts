import type { ManagedOwner } from '../docker/contracts/resource-labels';
import type { FeatureFlagKey } from '../feature-flags/feature-flag.registry';

export const CONTAINER_WORKSPACES_FEATURE =
  'feature.container-workspaces' satisfies FeatureFlagKey;

/** The kind on the labels of a workspace's container, network and volume, and in its firewall policy. */
export const workspaceKind = 'container-workspace';

/** Who the engine's resources of a workspace belong to. */
export const workspaceOwner = (id: string): ManagedOwner => ({
  kind: workspaceKind,
  id,
});
