import { workspaceServerRemoved } from '../lifecycle/workspace-errors';
import type { RemoteWorkspaceHost } from './workspace-host';

const nothing = async () => undefined;
const gone = async (): Promise<never> => {
  throw workspaceServerRemoved();
};

/**
 * A host whose agent was deleted. Nothing there can be reached ever again, so
 * its workspaces count as stopped and can be deleted, and none starts there.
 */
export const removedWorkspaceHost: RemoteWorkspaceHost = {
  memory: gone,
  list: async () => [],
  inspect: async () => null,
  ensureImage: gone,
  examineOwnImage: gone,
  createNetwork: gone,
  create: gone,
  start: gone,
  stop: nothing,
  clear: nothing,
  removeHome: nothing,
  connect: gone,
};
