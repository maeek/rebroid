import type Dockerode from 'dockerode';
import { setTimeout as delay } from 'node:timers/promises';
import { namesNetwork } from '../contracts/attached-networks';
import { EngineError } from '../contracts/engine-error';
import type {
  EngineInspect,
  EnginePorts,
  EngineRef,
} from '../contracts/engine-ports';
import { taggedReference } from '../contracts/image-reference';
import type { DockerMutation } from '../contracts/docker-operation-options';
import type { ContainerProcesses } from '../contracts/platform';
import { managedOwnerOf } from '../contracts/resource-labels';
import { hasDockerStatusCode } from '../engine/docker-error-classifier';
import { dockerResource } from '../engine/docker-mutation-queue';
import type { LocalEngine } from '../engine/local-engine';
import type { EngineInventory } from '../inventory/engine-inventory';
import { localEngineSource } from '../inventory/local-engine-source';
import { openEngineLogs } from '../logs/engine-logs';
import { platformContainerFromInspect } from '../mapping/platform-container';
import { platformImageFromInspect } from '../mapping/platform-image';
import { platformNetworkOf } from '../mapping/platform-network';
import { inventoryVolumesFromSummary } from '../mapping/platform-volume';
import { id as resourceId, imageReference } from '../operations/args';
import { logDuplex } from './container-log';
import { pruneBuildCache, unusedBuildCache } from './build-cache';
import { ContainerCommands } from './container-commands';
import { ContainerEdits } from './container-edits';
import { containerNameOf } from './container-recreation';
import { ContainerShells } from './container-shells';
import { ContainerUpdates, type UpdateChecks } from './container-updates';
import {
  ContainerUsageSampler,
  maxContainers,
} from './container-usage-sampler';
import { getErrorMessage } from '../engine/error-message';
import { readRegistryDigest } from './registry-digest';
import { engineDetailsOf, engineProtectionsOf } from './engine-details';
import { engineFailure } from './engine-failure';
import type { EngineGuard } from './engine-guard';
import { readHostKernel } from './host-kernel';
import { ImagePulls } from './image-pulls';
import {
  alreadyAttached,
  connectFailure,
  connectionRefusal,
  endpointSettingsOf,
  networkConnectRefusal,
} from './network-connect';
import { VolumeSizes, type VolumeSizeHelper } from './volume-sizes';

const removalAttempts = 5;
const removalRetryMs = 1_000;

/** The engine's own stop time for a container that does not name one. */
const engineStopSeconds = 10;
/** Podman before version 6 knows the path and does not serve it. */
const lacksRegistryReads = (error: unknown) =>
  /Path \/\S+ is not supported/.test(getErrorMessage(error, ''));

/** Longer than this, nobody waits for an answer: an operation has 90 s. */
const maxStopSeconds = 60;
/** Nobody waits for a replacement, so a database may take its time. */
const maxReplacedStopSeconds = 30 * 60;
const stopAnswerMarginMs = 15_000;

const missingContainer = 'This container no longer exists.';
/** `args` is last, because a command may hold spaces. */
const processColumns = '-eo pid,ppid,user,pcpu,pmem,etime,args';
const maxProcesses = 1_000;
const maxCommandLength = 2_000;

const processesOf = (answer: unknown): ContainerProcesses => {
  const { Titles, Processes } = answer as {
    Titles?: string[] | null;
    Processes?: string[][] | null;
  };
  return {
    titles: Titles ?? [],
    processes: (Processes ?? [])
      .slice(0, maxProcesses)
      .map((values) => values.map((value) => value.slice(0, maxCommandLength))),
  };
};

const isPaused = 'This container is paused. Resume it first.';
const isNotRunning = 'This container is not running.';
const missingImage = 'This image no longer exists.';
const missingFromRegistry =
  'The registry does not have this image, or it did not allow access to it.';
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
  /** What measures volumes. Without it they cannot be measured. */
  volumeSizeHelper?: VolumeSizeHelper;
  /** The container that this process runs in. No command runs where its data is mounted. */
  ownContainerId?: string | null;
  /** How a new container is watched after an update. */
  updateChecks?: UpdateChecks;
}

/**
 * Dockerode puts an id into the path of its request as it is, so `../images/x`
 * would ask for something else. Nothing has such an id.
 */
const assertId = (
  id: string,
  missing: string,
  known: typeof resourceId | typeof imageReference = resourceId,
) => {
  if (!known.safeParse(id).success) throw new EngineError('not-found', missing);
};

const asInspect = (inspect: object) => inspect as EngineInspect;

const textOrNull = (value: unknown) =>
  typeof value === 'string' && value ? value : null;
const numberOrNull = (value: unknown) =>
  typeof value === 'number' ? value : null;

const isAttached = (
  network: Dockerode.NetworkInspectInfo,
  container: Dockerode.ContainerInspectInfo,
) =>
  Object.hasOwn(network.Containers ?? {}, container.Id) ||
  namesNetwork(container, { id: network.Id, name: network.Name });

/** What Rebroid manages saves nothing when it stops. Anything else gets its own time. */
const stopSecondsOf = (
  { Config }: Dockerode.ContainerInspectInfo,
  longest = maxStopSeconds,
) => {
  if (managedOwnerOf(Config?.Labels)) return 0;
  // The engine sends it, and dockerode's types leave it out.
  const { StopTimeout } = (Config ?? {}) as { StopTimeout?: number };
  const seconds = StopTimeout ?? engineStopSeconds;
  return seconds < 0 ? longest : Math.min(seconds, longest);
};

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
  volumeSizeHelper,
  ownContainerId = null,
  updateChecks,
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
  const edits = new ContainerEdits(engine, guard);
  const updates = new ContainerUpdates(engine, pulls, edits, updateChecks);
  const usage = new ContainerUsageSampler(engine);
  const shells = new ContainerShells(engine, guard);
  const commands = new ContainerCommands(engine, guard, ownContainerId);
  const volumeSizes = new VolumeSizes(engine, volumeSizeHelper);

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
    operation: DockerMutation<unknown>,
    description: string,
    options: {
      resources: string[];
      lastingResources?: string[];
      missing: string;
      refused: string;
      signal: AbortSignal | undefined;
    },
  ): Promise<void> => {
    const { resources, lastingResources, missing, refused, signal } = options;
    try {
      await engine.mutate(operation, description, {
        resources,
        lastingResources,
        signal,
      });
    } catch (error) {
      throw engineFailure(error, { changes: true, missing, refused, signal });
    }
  };

  const inspectContainer = (
    { hostId, id }: EngineRef,
    signal: AbortSignal | undefined,
  ) =>
    read(hostId, missingContainer, signal, () => {
      assertId(id, missingContainer);
      return engine.read(
        (abortSignal) =>
          engine.docker.getContainer(id).inspect({ abortSignal }),
        `Inspect container ${id}`,
        { signal },
      );
    });

  const inspectImage = (
    { hostId, id }: EngineRef,
    signal: AbortSignal | undefined,
  ) =>
    read(hostId, missingImage, signal, () => {
      assertId(id, missingImage, imageReference);
      return engine.read(
        () => engine.docker.getImage(id).inspect(),
        `Inspect image ${id}`,
        { signal },
      );
    });

  const inspectNetwork = (
    { hostId, id }: EngineRef,
    signal: AbortSignal | undefined,
  ): Promise<Dockerode.NetworkInspectInfo> =>
    read(hostId, missingNetwork, signal, () => {
      assertId(id, missingNetwork);
      return engine.read(
        () => engine.docker.getNetwork(id).inspect(),
        `Inspect network ${id}`,
        { signal },
      );
    });

  const inspectVolume = (
    { hostId, id }: EngineRef,
    signal: AbortSignal | undefined,
  ) =>
    read(hostId, missingVolume, signal, () => {
      assertId(id, missingVolume);
      return engine.read(
        (abortSignal) => engine.docker.getVolume(id).inspect({ abortSignal }),
        `Inspect volume ${id}`,
        { signal },
      );
    });

  const containerRefusal = (inspect: Dockerode.ContainerInspectInfo) =>
    guard.container(inspect) ?? guard.labelled(inspect.Config?.Labels ?? {});

  /** A container that may be changed. */
  const changeableContainer = async (
    ref: EngineRef,
    signal: AbortSignal | undefined,
  ) => {
    const inspect = await inspectContainer(ref, signal);
    refuse(containerRefusal(inspect));
    return inspect;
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

  /** Stopping can last, so it holds up other changes only of this container. */
  const stopContainer = (
    inspect: Dockerode.ContainerInspectInfo,
    description: string,
    refused: string,
    signal: AbortSignal | undefined,
    operation: (
      container: Dockerode.Container,
      options: { t: number; abortSignal: AbortSignal },
    ) => Promise<unknown>,
    isDone: (error: unknown) => boolean,
  ) => {
    const { Id: id } = inspect;
    const t = stopSecondsOf(inspect);
    return change(
      async (freePlace) => {
        const answered = operation(engine.streamDocker.getContainer(id), {
          t,
          abortSignal: AbortSignal.timeout(t * 1_000 + stopAnswerMarginMs),
        });
        if (t > 0) freePlace();
        try {
          await answered;
        } catch (error) {
          if (!isDone(error)) throw error;
        }
      },
      `${description} container ${id}`,
      {
        resources: [dockerResource.container(id)],
        lastingResources: [dockerResource.containerSwitch(id)],
        missing: missingContainer,
        refused,
        signal,
      },
    );
  };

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
          assertId(id, missingContainer);
          const {
            blockReadBytes: _read,
            blockWrittenBytes: _written,
            ...sample
          } = await usage.read(id);
          signal?.throwIfAborted();
          return sample;
        }),

      async usage(hostId, signal) {
        const containers = await list(hostId, signal, () =>
          lists.listContainers(),
        );
        // The engine's reads have a queue of their own, which decides how many run at once.
        const samples = await Promise.all(
          containers
            .filter(({ state }) => state === 'running')
            .slice(0, maxContainers)
            .map(({ id }) =>
              usage.read(id).then(
                (sample) => ({ id, ...sample }),
                () => null,
              ),
            ),
        );
        signal?.throwIfAborted();
        return samples.filter((sample) => sample !== null);
      },

      async processes(ref, signal) {
        const { State } = await inspectContainer(ref, signal);
        if (!State?.Running) throw new EngineError('conflict', isNotRunning);
        const top = (options: { ps_args?: string }) =>
          engine.read(
            (abortSignal) =>
              engine.docker
                .getContainer(ref.id)
                .top({ ...options, abortSignal }),
            `List processes of container ${ref.id}`,
            { signal },
          );
        return processesOf(
          await read(ref.hostId, missingContainer, signal, () =>
            top({ ps_args: processColumns }).catch((error: unknown) => {
              // A small `ps`, such as BusyBox's, does not know these columns.
              if (!hasDockerStatusCode(error, 500)) throw error;
              return top({});
            }),
          ),
        );
      },

      openShell: (ref, request, signal) =>
        read(ref.hostId, missingContainer, signal, async () => {
          assertId(ref.id, missingContainer);
          const stream = await shells.open(ref, request, signal);
          return { stream, transport: 'local' as const };
        }),

      resizeShell: (ref, shellId, size, signal) =>
        read(ref.hostId, missingContainer, signal, () =>
          shells.resize(ref, shellId, size),
        ),

      closeShell: (ref, shellId, signal) =>
        read(ref.hostId, missingContainer, signal, () =>
          shells.close(ref, shellId),
        ),

      openLogs: ({ hostId, id }, { tail, sinceSeconds }, signal) =>
        read(hostId, missingContainer, signal, async () => {
          assertId(id, missingContainer);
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

      async runCommand(ref, request, signal) {
        own(ref.hostId);
        assertId(ref.id, missingContainer);
        return commands.run(ref, request, signal);
      },

      async start(ref, signal) {
        const { Id } = await changeableContainer(ref, signal);
        await changeContainer(
          Id,
          'Start',
          'The container engine refused to start this container.',
          signal,
          (container) => container.start(),
          (error) => engine.isDockerNotModified(error),
        );
      },

      async stop(ref, signal) {
        await stopContainer(
          await changeableContainer(ref, signal),
          'Stop',
          'The container engine refused to stop this container.',
          signal,
          (container, options) => container.stop(options),
          (error) =>
            engine.isDockerNotModified(error) || engine.isDockerNotFound(error),
        );
      },

      async restart(ref, signal) {
        const inspect = await changeableContainer(ref, signal);
        if (inspect.State?.Paused) throw new EngineError('conflict', isPaused);
        await stopContainer(
          inspect,
          'Restart',
          'The container engine refused to restart this container.',
          signal,
          (container, options) => container.restart(options),
          () => false,
        );
      },

      async kill(ref, signal) {
        const { Id, State } = await changeableContainer(ref, signal);
        if (!State?.Running) throw new EngineError('conflict', isNotRunning);
        await changeContainer(
          Id,
          'Kill',
          isNotRunning,
          signal,
          (container) => container.kill({ signal: 'SIGKILL' }),
          () => false,
        );
      },

      async pause(ref, signal) {
        const { Id, State } = await changeableContainer(ref, signal);
        if (State?.Paused) return;
        if (!State?.Running) throw new EngineError('conflict', isNotRunning);
        await changeContainer(
          Id,
          'Pause',
          'The container engine refused to pause this container.',
          signal,
          (container) => container.pause(),
          () => false,
        );
      },

      async unpause(ref, signal) {
        const { Id, State } = await changeableContainer(ref, signal);
        if (!State?.Paused) return;
        await changeContainer(
          Id,
          'Resume',
          'The container engine refused to resume this container.',
          signal,
          (container) => container.unpause(),
          () => false,
        );
      },

      async rename(ref, name, signal) {
        const inspect = await changeableContainer(ref, signal);
        if (containerNameOf(inspect) === name) return;
        await changeContainer(
          inspect.Id,
          'Rename',
          'Another container already has this name.',
          signal,
          (container) => container.rename({ name }),
          () => false,
        );
      },

      async remove(ref, { force }, signal) {
        const { Id: id } = await changeableContainer(ref, signal);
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

      async startUpdate(ref, signal) {
        const inspect = await changeableContainer(ref, signal);
        return read(ref.hostId, missingContainer, signal, () =>
          updates.start(
            inspect,
            stopSecondsOf(inspect, maxReplacedStopSeconds),
            signal,
          ),
        );
      },

      async updateProgress({ hostId, id }) {
        own(hostId);
        return updates.progress(id);
      },

      async settings(ref, signal) {
        const inspect = await inspectContainer(ref, signal);
        const refusal =
          containerRefusal(inspect) ?? updates.busyRefusal(inspect.Id);
        if (refusal !== null)
          return { editRefusal: refusal, copyRefusal: refusal, values: null };
        return read(ref.hostId, missingContainer, signal, () =>
          edits.settings(inspect, signal),
        );
      },

      async startEdit(ref, edit, signal) {
        const inspect = await changeableContainer(ref, signal);
        return read(ref.hostId, missingContainer, signal, () =>
          updates.startEdit(
            inspect,
            edit,
            stopSecondsOf(inspect, maxReplacedStopSeconds),
            signal,
          ),
        );
      },

      async copy(ref, copy, signal) {
        const inspect = await changeableContainer(ref, signal);
        updates.refuseWhileBusy(inspect.Id);
        return read(ref.hostId, missingContainer, signal, () =>
          edits.copy(inspect, copy, signal),
        );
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

      registryDigest: (hostId, reference, signal) =>
        read(hostId, missingFromRegistry, signal, async () => {
          assertId(reference, missingFromRegistry, imageReference);
          try {
            const { Descriptor } = (await engine.read(
              () =>
                engine.docker
                  .getImage(taggedReference(reference))
                  .distribution(),
              `Read the registry digest of ${reference}`,
              { signal },
            )) as { Descriptor: { digest: string } };
            return Descriptor.digest;
          } catch (error) {
            if (!lacksRegistryReads(error)) throw error;
            return readRegistryDigest(reference, { signal });
          }
        }),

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
          network: platformNetworkOf(inspect),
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

      async connect(ref, containerId, connection, signal) {
        const network = await inspectNetwork(ref, signal);
        const container = await changeableContainer(
          { hostId: ref.hostId, id: containerId },
          signal,
        );
        const name = containerNameOf(container);
        refuse(guard.labelled(network.Labels ?? {}));
        refuse(networkConnectRefusal(network, { name, inspect: container }));
        if (isAttached(network, container))
          throw new EngineError(
            'conflict',
            alreadyAttached(name, network.Name),
          );
        refuse(connectionRefusal(network, connection));
        await change(
          async () => {
            try {
              await engine.docker.getNetwork(network.Id).connect({
                Container: container.Id,
                EndpointConfig: endpointSettingsOf(connection),
              });
            } catch (error) {
              throw connectFailure(error, {
                container: name,
                network: network.Name,
              });
            }
          },
          `Attach platform container ${container.Id} to network ${network.Name}`,
          {
            resources: [
              dockerResource.network(network.Name),
              dockerResource.network(network.Id),
              dockerResource.container(container.Id),
            ],
            missing: `${name} or ${network.Name} no longer exists.`,
            refused: `Docker refused to attach ${name} to ${network.Name}.`,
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

      measureSizes: (hostId, names, signal) =>
        read(hostId, missingVolume, signal, () => {
          for (const name of names) assertId(name, missingVolume);
          return volumeSizes.measure(names, signal);
        }),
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
            dataRoot: textOrNull(info.DockerRootDir),
            storageDriver: textOrNull(info.Driver),
            details: engineDetailsOf(info),
          };
        }),

      security: (hostId, signal) =>
        read(hostId, missingHost, signal, async () => {
          const [info, kernel] = await Promise.all([
            engine.info({ signal }) as Promise<Record<string, unknown>>,
            readHostKernel(),
          ]);
          return { ...engineProtectionsOf(info), kernel };
        }),

      unusedBuildCache: (hostId, age, signal) =>
        read(hostId, missingHost, signal, () =>
          engine.read(
            (abortSignal) => unusedBuildCache(engine.docker, age, abortSignal),
            'List build cache',
            { signal },
          ),
        ),

      async pruneBuildCache(hostId, age, signal) {
        own(hostId);
        try {
          return await engine.longOperation(
            'prune_build_cache',
            'Clean build cache',
            (docker, abortSignal) => pruneBuildCache(docker, age, abortSignal),
            undefined,
            { signal },
          );
        } catch (error) {
          throw engineFailure(error, {
            changes: true,
            missing: missingHost,
            signal,
          });
        }
      },
    },
  };
};
