import { workspaceSubnetsOf } from '@rebroid/core/container-workspaces/network';

/** The first network of the ranges that no workspace has, or null when none is left. */
export const findFreeSubnet = (
  ranges: readonly string[],
  isTaken: (subnet: string) => boolean,
): string | null => {
  for (const subnet of workspaceSubnetsOf(ranges))
    if (!isTaken(subnet)) return subnet;
  return null;
};
