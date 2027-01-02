import type { DockerContainerSummary } from '@rebroid/core/contracts/docker';
import {
  EngineError,
  namesNetwork,
  type EnginePorts,
} from '@rebroid/engine-adapter/contracts';
import { RequestRejectedError } from '../../common/errors/request-rejected.error';
import type { DockerHostsPort } from '../../docker/contracts/docker-hosts.port';
import {
  volumeBeingMeasured,
  type HostVolumeSizesPort,
} from '../../docker/contracts/docker-volume-sizes.port';
import type { DockerHostResources } from './docker-host-resources';
import { remoteChange, remoteRead } from './remote-answers';
import {
  remoteContainer,
  remoteImage,
  remoteInventoryImage,
  remoteListedContainer,
  remoteVolume,
} from './remote-rows';

// The same as for Rebroid's own host.
const defaultLogLines = 500;
const maxLogLines = 1_000;
const maxLogBytes = 2 * 1024 * 1024;
const fallbackLogLines = 20;

/**
 * The Docker resources of a host behind an agent. Related rows come from the
 * lists of the same host. The machines behind its containers are not this
 * installation's, so nothing here asks for one: the agent refuses what a
 * Rebroid manages. A change is sent once, whatever comes back.
 */
export const agentDockerHost = (
  hosts: DockerHostsPort,
  hostId: string,
  sizes: HostVolumeSizesPort,
): DockerHostResources => {
  // Looked up for each call, because an agent comes and goes.
  const remote = () => hosts.remote(hostId);
  const ref = (id: string) => ({ hostId, id });
  const change = async <T>(send: (ports: EnginePorts) => Promise<T>) =>
    remoteChange(send(remote().ports));

  const containers: DockerHostResources['containers'] = {
    list: async () => {
      const rows = await remoteRead(remote().inventory.listContainers());
      return rows.map(remoteListedContainer);
    },
    get: async (id) => {
      const { ports, inventory } = remote();
      const [{ container: live, inspect }, containers, images, networks] =
        await remoteRead(
          Promise.all([
            ports.containers.inspect({ hostId, id }),
            inventory.listContainers(),
            inventory.listImages(),
            inventory.listNetworks(),
          ]),
        );
      const listItem = containers.find((item) => item.id === live.id);
      const image =
        images.find((item) => item.id === live.imageId) ??
        images.find(({ repoTags }) => repoTags.includes(live.image));
      return {
        container: {
          ...remoteContainer(listItem ?? live),
          state: live.state,
          status:
            listItem?.state === live.state ? listItem.status : live.status,
          networks: live.networks,
        },
        inspect,
        relatedImage: image ? remoteImage(image) : null,
        relatedNetworks: networks.filter((network) =>
          namesNetwork(inspect, network),
        ),
        access: null,
      };
    },
    summary: async (id): Promise<DockerContainerSummary> => {
      const { ports } = remote();
      const { container, startedAt } = await remoteRead(
        ports.containers.summary({ hostId, id }),
      );
      const { shortId, names, state, managed, orphaned, applicationId } =
        remoteContainer(container);
      return {
        container: {
          id: container.id,
          shortId,
          names,
          state,
          managed,
          orphaned,
          applicationId,
          component: container.component,
          labels: container.labels,
        },
        startedAt,
      };
    },
    /** Reads the newest log lines, and only a few of them when more would be too large. */
    logs: async (id, tail = defaultLogLines, sinceSeconds) => {
      const read = (lines: number) =>
        hosts.readRemoteLogs(
          { hostId, id },
          { tail: lines, sinceSeconds: sinceSeconds ?? null },
          maxLogBytes,
        );
      const lineLimit = Math.min(tail, maxLogLines);
      const entries = await remoteRead(
        read(lineLimit).catch((error: unknown) => {
          const isTooLarge =
            error instanceof EngineError && error.kind === 'too-large';
          if (!isTooLarge || lineLimit <= fallbackLogLines) throw error;
          return read(fallbackLogLines);
        }),
      );
      return {
        source: 'container',
        collectedAt: new Date().toISOString(),
        entries,
      };
    },
    stats: async (id) => remoteRead(remote().ports.containers.stats(ref(id))),
    processes: async (id) =>
      remoteRead(remote().ports.containers.processes(ref(id))),
    start: async (id) => {
      await change((ports) => ports.containers.start(ref(id)));
      return { id, started: true };
    },
    stop: async (id) => {
      await change((ports) => ports.containers.stop(ref(id)));
      return { id, stopped: true };
    },
    change: async (id, action) => {
      await change((ports) => ports.containers[action](ref(id)));
      return { id, changed: true };
    },
    rename: async (id, name) => {
      await change((ports) => ports.containers.rename(ref(id), name));
      return { id, changed: true };
    },
    remove: async (id, force) => {
      await change((ports) => ports.containers.remove(ref(id), { force }));
      return { id, removed: true };
    },
    settings: async (id) =>
      remoteRead(remote().ports.containers.settings(ref(id))),
    copy: (id, copy) => change((ports) => ports.containers.copy(ref(id), copy)),
    startEdit: (id, edit) =>
      change((ports) => ports.containers.startEdit(ref(id), edit)),
    startUpdate: (id) =>
      change((ports) => ports.containers.startUpdate(ref(id))),
    updateProgress: async (updateId) =>
      remoteRead(remote().ports.containers.updateProgress(ref(updateId))),
  };

  const images: DockerHostResources['images'] = {
    list: async () => {
      const rows = await remoteRead(remote().inventory.listImages());
      return rows.map(remoteInventoryImage);
    },
    get: async (id) => {
      const { ports, inventory } = remote();
      const [{ image: live, inspect }, images, related] = await remoteRead(
        Promise.all([
          ports.images.inspect({ hostId, id }),
          inventory.listImages(),
          inventory.listContainers(),
        ]),
      );
      const image = images.find((item) => item.id === live.id) ?? live;
      return {
        image: remoteInventoryImage(image),
        inspect,
        relatedContainers: related
          .filter(
            (container) =>
              container.imageId === image.id ||
              image.repoTags.includes(container.image),
          )
          .map(remoteListedContainer),
      };
    },
    remove: async (id, force) => {
      await change((ports) => ports.images.remove(ref(id), { force }));
      return { id, removed: true };
    },
  };

  const networks: DockerHostResources['networks'] = {
    list: async () => remoteRead(remote().inventory.listNetworks()),
    get: async (id) => {
      const { ports, inventory } = remote();
      const [{ network, inspect }, related] = await remoteRead(
        Promise.all([
          ports.networks.inspect({ hostId, id }),
          inventory.listContainers(),
        ]),
      );
      const memberIds = inspect.Containers ? new Set(network.containers) : null;
      return {
        network,
        inspect,
        relatedContainers: related
          .filter((container) =>
            memberIds
              ? memberIds.has(container.id)
              : container.networks.includes(network.name),
          )
          .map(remoteListedContainer),
      };
    },
    connect: async (id, containerId, connection) => {
      const joined = await change((ports) =>
        ports.networks.connect(ref(id), containerId, connection),
      );
      return { ...joined, connected: true };
    },
    detach: async (id, containerId) => {
      const detached = await change((ports) =>
        ports.networks.detach(ref(id), containerId),
      );
      return { ...detached, detached: true };
    },
    remove: async (id) => {
      await change((ports) => ports.networks.remove(ref(id)));
      return { id, removed: true };
    },
  };

  const volumes: DockerHostResources['volumes'] = {
    list: async () => {
      const rows = await remoteRead(remote().inventory.listVolumes());
      const measured = await sizes.getCachedVolumeSizes(
        rows.map(({ name }) => name),
      );
      return rows.map((row, index) => remoteVolume(row, measured[index]));
    },
    get: async (name) => {
      const { ports, inventory } = remote();
      const [{ volume, inspect }, related] = await remoteRead(
        Promise.all([
          ports.volumes.inspect({ hostId, id: name }),
          inventory.listContainers(),
        ]),
      );
      const mountedBy = new Set(volume.containers.map(({ id }) => id));
      const [size] = await sizes.getCachedVolumeSizes([volume.name]);
      return {
        volume: remoteVolume(volume, size),
        inspect,
        relatedContainers: related
          .filter(({ id }) => mountedBy.has(id))
          .map(remoteListedContainer),
      };
    },
    remove: async (name) => {
      // Its host would only say that a container uses it, which nobody finds.
      if (sizes.isMeasuring(name))
        throw new RequestRejectedError('conflict', volumeBeingMeasured);
      await change((ports) => ports.volumes.remove(ref(name)));
      await sizes.forgetVolume(name);
      return { id: name, removed: true };
    },
  };

  return { containers, images, networks, volumes };
};
