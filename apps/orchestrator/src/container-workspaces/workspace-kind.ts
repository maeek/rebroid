import { workspaceKind } from '@rebroid/core/container-workspaces/naming';
import type { ManagedOwner } from '../docker/contracts/resource-labels';
import type { FeatureFlagKey } from '../feature-flags/feature-flag.registry';

export const CONTAINER_WORKSPACES_FEATURE =
  'feature.container-workspaces' satisfies FeatureFlagKey;

/** Who the engine's resources of a workspace belong to. */
export const workspaceOwner = (id: string): ManagedOwner => ({
  kind: workspaceKind,
  id,
});
