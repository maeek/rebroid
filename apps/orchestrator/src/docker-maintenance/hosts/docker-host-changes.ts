import type { DockerOrdinaryResourcesPort } from '../../docker/contracts/docker-ordinary-resources.port';
import type { DockerHostResources } from './docker-host-resources';

/** The part of a host's Docker resources that changes something. */
export interface DockerHostChanges {
  containers: Pick<
    DockerHostResources['containers'],
    | 'start'
    | 'stop'
    | 'change'
    | 'rename'
    | 'remove'
    | 'copy'
    | 'startEdit'
    | 'startUpdate'
  >;
  images: Pick<DockerHostResources['images'], 'remove'>;
  networks: Pick<
    DockerHostResources['networks'],
    'connect' | 'detach' | 'remove'
  >;
  volumes: Pick<DockerHostResources['volumes'], 'remove'>;
}

/**
 * The changes that an API token can make: of everything but what is Rebroid's.
 * Each one goes on with the id of what was checked, never with the name that
 * the token sent, which could be another container's by then.
 */
export const changesByApiToken = (
  { containers, images, networks, volumes }: DockerHostChanges,
  ordinary: DockerOrdinaryResourcesPort,
  hostId: string,
): DockerHostChanges => {
  const ref = (id: string) => ({ hostId, id });
  const container = (id: string) => ordinary.container(ref(id));
  const withMounts = async (
    id: string,
    { changes }: { changes: Parameters<typeof containers.copy>[1]['changes'] },
  ) => {
    const checked = await container(id);
    if (changes.mounts)
      await ordinary.assertMounts(ref(checked), changes.mounts);
    return checked;
  };
  return {
    containers: {
      start: async (id) => containers.start(await container(id)),
      stop: async (id) => containers.stop(await container(id)),
      change: async (id, action) =>
        containers.change(await container(id), action),
      rename: async (id, name) => containers.rename(await container(id), name),
      remove: async (id, force) =>
        containers.remove(await container(id), force),
      copy: async (id, copy) =>
        containers.copy(await withMounts(id, copy), copy),
      startEdit: async (id, edit) =>
        containers.startEdit(await withMounts(id, edit), edit),
      startUpdate: async (id) => containers.startUpdate(await container(id)),
    },
    images: {
      remove: async (id, force) =>
        images.remove(await ordinary.unusedImage(ref(id)), force),
    },
    networks: {
      connect: async (id, containerId, connection) =>
        networks.connect(
          await ordinary.network(ref(id)),
          await container(containerId),
          connection,
        ),
      detach: async (id, containerId) =>
        networks.detach(
          await ordinary.network(ref(id)),
          await container(containerId),
        ),
      remove: async (id) =>
        networks.remove(await ordinary.unusedNetwork(ref(id))),
    },
    volumes: {
      remove: async (name) =>
        volumes.remove(await ordinary.unusedVolume(ref(name))),
    },
  };
};
