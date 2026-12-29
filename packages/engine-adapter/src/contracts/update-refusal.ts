import { isPinnedReference } from './image-reference';

export const swarmLabel = 'com.docker.swarm.service.id';

export const pinnedImageRefusal =
  'This container uses one exact image, so there is nothing newer for it.';

/** What the engine says about a container that decides whether it can ever be updated. */
export interface UpdatableContainer {
  Config: { Image: string; Labels?: Record<string, string> | null };
  HostConfig: { AutoRemove?: boolean };
}

/** Why a container cannot be updated, whatever state it is in, or null. */
export const lastingUpdateRefusal = ({
  Config,
  HostConfig,
}: UpdatableContainer): string | null => {
  if (Config.Labels?.[swarmLabel])
    return 'Docker Swarm runs this container. Update its service instead.';
  if (HostConfig.AutoRemove)
    return 'This container is removed when it stops, so it cannot be updated.';
  return isPinnedReference(Config.Image) ? pinnedImageRefusal : null;
};
