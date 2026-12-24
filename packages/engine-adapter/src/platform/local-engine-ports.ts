import type Dockerode from 'dockerode';
import { setTimeout as delay } from 'node:timers/promises';
import { EngineError } from '../contracts/engine-error';
import type {
  EngineInspect,
  EnginePorts,
  EngineRef,
} from '../contracts/engine-ports';
import { managedOwnerOf } from '../contracts/resource-labels';
import { dockerResource } from '../engine/docker-mutation-queue';
import type { LocalEngine } from '../engine/local-engine';
import type { EngineInventory } from '../inventory/engine-inventory';
import { localEngineSource } from '../inventory/local-engine-source';
import { openEngineLogs } from '../logs/engine-logs';
import {
  calculateContainerCpuUsagePercent,
  calculateContainerMemoryUsageBytes,
  calculateContainerNetworkUsageBytes,
} from '../mapping/container-usage';
import { platformContainerFromInspect } from '../mapping/platform-container';
import { platformImageFromInspect } from '../mapping/platform-image';
import { platformNetworkFromInspect } from '../mapping/platform-network';
import { inventoryVolumesFromSummary } from '../mapping/platform-volume';
import { logDuplex } from './container-log';
import { engineFailure } from './engine-failure';
import type { EngineGuard } from './engine-guard';
import { ImagePulls } from './image-pulls';

const removalAttempts = 5;
const removalRetryMs = 1_000;

const missingContainer = 'This container no longer exists.';
const missingImage = 'This image no longer exists.';
const missingNetwork = 'This network no longer exists.';
const missingVolume = 'This volume no longer exists.';
const missingHost = 'This host does not exist.';

export interface LocalEnginePortsOptions {
  /** The only host these ports answer for. */
  hostId: string;
  engine: LocalEngine;
  guard: EngineGuard;
  /** Serves the lists from memory. Without it every list is read from the engine. */
  inventory?: Pick<
    EngineInventory,
    'listContainers' | 'listImages' | 'listNetworks' | 'listVolumes'
  >;
  /** Sends a forced removal again while the engine still works on an earlier one. */
  retryRemoval?: boolean;
}

const asInspect = (inspect: object) => inspect as EngineInspect;

const textOrNull = (value: unknown) =>
  typeof value === 'string' && value ? value : null;
const numberOrNull = (value: unknown) =>
  typeof value === 'number' ? value : null;

const containerNameOf = (inspect: Dockerode.ContainerInspectInfo) =>
  inspect.Name?.replace(/^\//, '') || inspect.Id;

const isAttached = (
  network: Dockerode.NetworkInspectInfo,
  container: Dockerode.ContainerInspectInfo,
) =>
  Object.hasOwn(network.Containers ?? {}, container.Id) ||
  Object.entries(container.NetworkSettings?.Networks ?? {}).some(
    ([name, endpoint]) =>
      endpoint?.NetworkID === network.Id ||
      (!endpoint?.NetworkID && name === network.Name),
  );

const refuse = (refusal: string | null) => {
  if (refusal !== null) throw new EngineError('refused', refusal);
};

/** The ports of the engine this process reaches itself. */
export const localEnginePorts = ({
  hostId: ownHostId,
  engine,
  guard,
  inventory,
  retryRemoval = false,
}: LocalEnginePortsOptions): EnginePorts => {
  // The engine's changes are not followed here, so nothing may be kept.
  const source = localEngineSource(engine, { version: () => null });
  const lists = inventory ?? {
    listContainers: () => source.containers(),
    listImages: () => source.images(),
    listNetworks: () => source.networks(),
    listVolumes: () => source.volumes(),
  };
  const pulls = new ImagePulls(engine);

  const own = (hostId: string) => {
    if (hostId !== ownHostId) throw new EngineError('not-found', missingHost);
  };

  const read = async <T>(
    hostId: string,
    missing: string,
    signal: AbortSignal | undefined,
    operation: () => Promise<T>,
  ): Promise<T> => {
    own(hostId);
    signal?.throwIfAborted();
    try {
      return await operation();
    } catch (error) {
      throw engineFailure(error, { changes: false, missing, signal });
    }
  };

  const list = async <T>(
    hostId: string,
    signal: AbortSignal | undefined,
    load: () => Promise<T[]>,
  ) => {
    const rows = await read(hostId, missingHost, signal, load);
    signal?.throwIfAborted();
    return rows;
  };

  /** Sends one change. The signal withdraws it only while it waits for its turn. */
  const change = async (
    operation: () => Promise<unknown>,
    description: string,
    options: {
      resources: string[];
      missing: string;
      refused: string;
      signal: AbortSignal | undefined;
    },
  ): Promise<void> => {
    const { resources, missing, refused, signal } = options;
    try {
      await engine.mutate(operation, description, { resources, signal });
    } catch (error) {
      throw engineFailure(error, { changes: true, missing, refused, signal });
    }
  };

  const inspectContainer = (
    { hostId, id }: EngineRef,
    signal: AbortSignal | undefined,
  ) =>
    read(hostId, missingContainer, signal, () =>
      engine.read(
        (abortSignal) =>
          engine.docker.getContainer(id).inspect({ abortSignal }),
        `Inspect container ${id}`,
        { signal },
      ),
    );

  const inspectImage = (
    { hostId, id }: EngineRef,
    signal: AbortSignal | undefined,
  ) =>
    read(hostId, missingImage, signal, () =>
      engine.read(
        () => engine.docker.getImage(id).inspect(),
        `Inspect image ${id}`,
        { signal },
      ),
    );

  const inspectNetwork = (
    { hostId, id }: EngineRef,
    signal: AbortSignal | undefined,
  ): Promise<Dockerode.NetworkInspectInfo> =>
    read(hostId, missingNetwork, signal, () =>
      engine.read(
        () => engine.docker.getNetwork(id).inspect(),
        `Inspect network ${id}`,
        { signal },
      ),
    );

  const inspectVolume = (
    { hostId, id }: EngineRef,
    signal: AbortSignal | undefined,
  ) =>
    read(hostId, missingVolume, signal, () =>
      engine.read(
        (abortSignal) => engine.docker.getVolume(id).inspect({ abortSignal }),
        `Inspect volume ${id}`,
        { signal },
      ),
    );

  const containerRefusal = (inspect: Dockerode.ContainerInspectInfo) =>
    guard.container(inspect) ?? guard.labelled(inspect.Config?.Labels ?? {});

  /** The full id of a container that may be changed. */
  const changeableContainer = async (
    ref: EngineRef,
    signal: AbortSignal | undefined,
  ) => {
    const inspect = await inspectContainer(ref, signal);
    refuse(containerRefusal(inspect));
    return inspect.Id;
  };

  const changeContainer = (
    id: string,
    description: string,
    refused: string,
    signal: AbortSignal | undefined,
    operation: (container: Dockerode.Container) => Promise<unknown>,
    /** The engine says that there is nothing left to do. */
    isDone: (error: unknown) => boolean,
  ) =>
    change(
      async () => {
        try {
          await operation(engine.docker.getContainer(id));
        } catch (error) {
          if (!isDone(error)) throw error;
        }
      },
      `${description} container ${id}`,
      {
        resources: [dockerResource.container(id)],
        missing: missingContainer,
        refused,
        signal,
      },
    );

  return {
    containers: {
      list: (hostId, signal) =>
        list(hostId, signal, () => lists.listContainers()),

      async inspect(ref, signal) {
        const inspect = await inspectContainer(ref, signal);
        return {
          container: platformContainerFromInspect(inspect),
          inspect: asInspect(inspect),
        };
      },

      async summary(ref, signal) {
        const inspect = await inspectContainer(ref, signal);
        return {
          container: platformContainerFromInspect(inspect),
          startedAt: inspect.State?.StartedAt || null,
        };
      },

      async changeTarget(ref, signal) {
        const inspect = await inspectContainer(ref, signal);
        const owner = managedOwnerOf(inspect.Config?.Labels);
        return {
          id: inspect.Id,
          kind: owner?.kind ?? null,
          applicationId: owner?.id ?? null,
          refusal: containerRefusal(inspect),
        };
      },

      stats: ({ hostId, id }, signal) =>
        read(hostId, missingContainer, signal, async () => {
          const stats = await engine.readStats((abortSignal) => {
            // Dockerode forwards abortSignal but its published stats overload omits it.
            const options = { stream: false as const, abortSignal };
            return engine.docker.getContainer(id).stats(options);
          });
          signal?.throwIfAborted();
          const network = calculateContainerNetworkUsageBytes(stats);
          return {
            cpuUsagePercent: calculateContainerCpuUsagePercent(stats),
            memoryUsageBytes: calculateContainerMemoryUsageBytes(stats),
            memoryLimitBytes: stats.memory_stats?.limit ?? null,
            networkRxBytes: network.rxBytes,
            networkTxBytes: network.txBytes,
            collectedAt: new Date().toISOString(),
          };
        }),

      openLogs: ({ hostId, id }, { tail, sinceSeconds }, signal) =>
        read(hostId, missingContainer, signal, async () => {
          const since =
            sinceSeconds === null
              ? undefined
              : Math.floor(Date.now() / 1000) - sinceSeconds;
          const stream = await engine.read(
            (readSignal) =>
              openEngineLogs(
                engine,
                id,
                { tail, since, timestamps: true },
                // The read's own signal ends only the opening.
                AbortSignal.any(
                  [readSignal, signal].filter((one) => one !== undefined),
                ),
              ),
            `Read logs for container ${id}`,
            { signal },
          );
          return {
            stream: logDuplex(stream, (error) =>
              engineFailure(error, {
                changes: false,
                missing: missingContainer,
                signal,
              }),
            ),
            transport: 'local',
          };
        }),

      async start(ref, signal) {
        await changeContainer(
          await changeableContainer(ref, signal),
          'Start',
          'The container engine refused to start this container.',
          signal,
          (container) => container.start(),
          (error) => engine.isDockerNotModified(error),
        );
      },

      async stop(ref, signal) {
        await changeContainer(
          await changeableContainer(ref, signal),
          'Stop',
          'The container engine refused to stop this container.',
          signal,
          (container) => container.stop({ t: 0 }),
          (error) =>
            engine.isDockerNotModified(error) || engine.isDockerNotFound(error),
        );
      },

      async remove(ref, { force }, signal) {
        const id = await changeableContainer(ref, signal);
        const attempts = force && retryRemoval ? removalAttempts : 1;
        for (let attempt = 1; ; attempt += 1) {
          try {
            await changeContainer(
              id,
              'Remove',
              'The container engine refused to remove this container. It may still be running.',
              signal,
              (container) => container.remove({ force, v: false }),
              (error) => engine.isDockerNotFound(error),
            );
            return;
          } catch (error) {
            if (
              attempt === attempts ||
              !(error instanceof EngineError) ||
              !engine.isContainerRemovalInProgress(error.cause)
            )
              throw error;
            await delay(removalRetryMs);
          }
        }
      },
    },

    images: {
      list: (hostId, signal) => list(hostId, signal, () => lists.listImages()),

      async inspect(ref, signal) {
        const inspect = await inspectImage(ref, signal);
        return {
          image: platformImageFromInspect(inspect),
          inspect: asInspect(inspect),
        };
      },

      async remove(ref, { force }, signal) {
        const inspect = await inspectImage(ref, signal);
        refuse(guard.labelled(inspect.Config?.Labels ?? {}));
        await change(
          () => engine.docker.getImage(inspect.Id).remove({ force }),
          `Remove image ${inspect.Id}`,
          {
            resources: [dockerResource.image(inspect.Id)],
            missing: missingImage,
            refused:
              'This image is still used by containers or dependent image tags. Remove those containers first, or force remove the image.',
            signal,
          },
        );
      },

      async startPull(hostId, reference, signal) {
        own(hostId);
        signal?.throwIfAborted();
        return pulls.start(reference);
      },

      async pullProgress({ hostId, id }) {
        own(hostId);
        return pulls.progress(id);
      },
    },

    networks: {
      list: (hostId, signal) =>
        list(hostId, signal, () => lists.listNetworks()),

      async inspect(ref, signal) {
        const inspect = await inspectNetwork(ref, signal);
        return {
          network: platformNetworkFromInspect(inspect),
          inspect: asInspect(inspect),
        };
      },

      async remove(ref, signal) {
        const network = await inspectNetwork(ref, signal);
        refuse(guard.labelled(network.Labels ?? {}));
        await change(
          () => engine.docker.getNetwork(network.Id).remove(),
          `Remove network ${network.Id}`,
          {
            resources: [
              dockerResource.network(network.Name),
              dockerResource.network(network.Id),
            ],
            missing: missingNetwork,
            refused:
              'The container engine refused to remove this network. Containers may still use it.',
            signal,
          },
        );
      },

      async detach(ref, containerId, signal) {
        const network = await inspectNetwork(ref, signal);
        const container = await inspectContainer(
          { hostId: ref.hostId, id: containerId },
          signal,
        );
        const name = containerNameOf(container);
        if (!isAttached(network, container))
          throw new EngineError(
            'conflict',
            `${name} is not attached to ${network.Name}. Refresh to see its current networks.`,
          );
        refuse(
          guard.networkDetach(network, container) ??
            guard.labelled(network.Labels ?? {}) ??
            guard.labelled(container.Config?.Labels ?? {}),
        );
        await change(
          async () => {
            try {
              await engine.docker
                .getNetwork(network.Id)
                .disconnect({ Container: container.Id, Force: false });
            } catch (error) {
              if (
                !engine.isDockerNotFound(error) &&
                engine.isContainerAlreadyDisconnectedFromNetwork(error)
              )
                throw new EngineError(
                  'conflict',
                  `${name} is no longer attached to ${network.Name}. Refresh to see its current networks.`,
                  { cause: error },
                );
              throw error;
            }
          },
          `Detach platform container ${container.Id} from network ${network.Name}`,
          {
            resources: [
              dockerResource.network(network.Name),
              dockerResource.network(network.Id),
              dockerResource.container(container.Id),
            ],
            missing: `${name} or ${network.Name} no longer exists.`,
            refused: `Docker refused to detach ${name} from ${network.Name}.`,
            signal,
          },
        );
        return { networkId: network.Id, containerId: container.Id };
      },
    },

    volumes: {
      list: (hostId, signal) => list(hostId, signal, () => lists.listVolumes()),

      async inspect(ref, signal) {
        const [inspect, mounting] = await Promise.all([
          inspectVolume(ref, signal),
          read(ref.hostId, missingVolume, signal, () =>
            engine.read(
              (abortSignal) =>
                engine.docker.listContainers({
                  all: true,
                  abortSignal,
                  filters: { volume: [ref.id] },
                }),
              `List containers mounting volume ${ref.id}`,
              { signal },
            ),
          ),
        ]);
        const [volume] = inventoryVolumesFromSummary([inspect], mounting);
        return { volume, inspect: asInspect(inspect) };
      },

      async remove(ref, signal) {
        const { Name: name, Labels: labels } = await inspectVolume(ref, signal);
        refuse(guard.labelled(labels ?? {}));
        await change(
          async () => {
            // A running volume helper keeps the volume in use until it exits.
            await engine.volumeHolds.released(name);
            await engine.docker.getVolume(name).remove();
          },
          `Remove volume ${name}`,
          {
            resources: [dockerResource.volume(name)],
            missing: missingVolume,
            refused:
              'A container still uses this volume. Remove the containers that mount it first.',
            signal,
          },
        );
      },
    },

    system: {
      info: (hostId, signal) =>
        read(hostId, missingHost, signal, async () => {
          const info = (await engine.info({ signal })) as Record<
            string,
            unknown
          >;
          return {
            name: textOrNull(info.Name) ?? ownHostId,
            serverVersion: textOrNull(info.ServerVersion),
            operatingSystem: textOrNull(info.OperatingSystem),
            architecture: textOrNull(info.Architecture),
            kernelVersion: textOrNull(info.KernelVersion),
            cpus: numberOrNull(info.NCPU),
            memoryBytes: numberOrNull(info.MemTotal),
          };
        }),
    },
  };
};
