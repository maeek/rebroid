import type Dockerode from 'dockerode';
import { Duplex, PassThrough, Readable } from 'node:stream';
import { EngineError } from '../contracts/engine-error';
import {
  LOCAL_ENGINE_HOST,
  type EngineContainerUpdate,
  type EngineImagePull,
  type EngineInspect,
  type EnginePorts,
} from '../contracts/engine-ports';
import { managedOwnerOf } from '../contracts/resource-labels';
import {
  platformContainerFromInfo,
  platformContainerFromInspect,
} from '../mapping/platform-container';
import {
  platformImageFromInspect,
  platformImageFromSummary,
} from '../mapping/platform-image';
import { platformNetworkOf } from '../mapping/platform-network';
import { inventoryVolumesFromSummary } from '../mapping/platform-volume';
import {
  containerSettingsOf,
  isPartnerOf,
  plannedCopy,
  plannedEdit,
} from '../platform/container-recreation';
import type { ContainerReplacement } from '../platform/container-replacement';
import {
  engineDetailsOf,
  engineProtectionsOf,
} from '../platform/engine-details';
import type { EngineGuard } from '../platform/engine-guard';
import {
  connectionRefusal,
  endpointSettingsOf,
  networkConnectRefusal,
} from '../platform/network-connect';
import { logFrame } from './fake-engine';
import {
  FakeEngineAnswer,
  fakeEngineGuard,
  fakeId,
  fakeImage,
  seededEngineState,
  type FakeEngineState,
} from './fake-engine-state';

/** A copy of plain data, as a link would make it. */
const asInspect = (value: object) =>
  JSON.parse(JSON.stringify(value)) as EngineInspect;

const kindOf = (statusCode: number) => {
  if (statusCode === 404) return 'not-found';
  return statusCode === 500 ? 'failed' : 'conflict';
};

export interface FakeEnginePortsOptions {
  hostId?: string;
  state?: FakeEngineState;
  guard?: Pick<EngineGuard, 'labelled'>;
}

/** The ports of one host in memory, for tests of what is built on them. */
const usage = () => ({
  cpuUsagePercent: 20,
  memoryUsageBytes: 4_000,
  memoryLimitBytes: 10_000,
  networkRxBytes: 7,
  networkTxBytes: 9,
  collectedAt: new Date().toISOString(),
});

export const fakeEnginePorts = ({
  hostId: ownHostId = LOCAL_ENGINE_HOST,
  state = seededEngineState(),
  guard = fakeEngineGuard,
}: FakeEnginePortsOptions = {}) => {
  /** Every call as `<port>.<method>`, with its arguments. */
  const calls: { method: string; args: unknown[] }[] = [];
  const failures = new Map<string, unknown>();
  const pulls = new Map<string, EngineImagePull>();
  const updates = new Map<string, EngineContainerUpdate>();

  /** Runs `answer` as a method of the ports: recorded, for this host only. */
  const method =
    <Args extends unknown[], Result>(
      name: string,
      answer: (...args: Args) => Result,
    ) =>
    async (...args: Args): Promise<Awaited<Result>> => {
      const used = args.filter((arg) => !(arg instanceof AbortSignal));
      calls.push({ method: name, args: used });
      for (const arg of args)
        if (arg instanceof AbortSignal) arg.throwIfAborted();
      const [first] = args as unknown as [string | { hostId: string }];
      if ((typeof first === 'string' ? first : first.hostId) !== ownHostId)
        throw new EngineError('not-found', 'This host does not exist.');
      if (failures.has(name)) throw failures.get(name);
      try {
        return await answer(...args);
      } catch (error) {
        if (!(error instanceof FakeEngineAnswer)) throw error;
        // There was nothing left to do.
        if (error.statusCode === 304) return undefined as Awaited<Result>;
        throw new EngineError(kindOf(error.statusCode));
      }
    };

  const shells = new Map<string, Duplex>();
  const shellOf = (shellId: string) => {
    const shell = shells.get(shellId);
    if (!shell) throw new EngineError('not-found');
    return shell;
  };

  const refusalOf = (labels: Record<string, string> | undefined) =>
    guard.labelled(labels ?? {});
  const refuse = (labels: Record<string, string> | undefined) => {
    const refusal = refusalOf(labels);
    if (refusal !== null) throw new EngineError('refused', refusal);
  };
  const changeableContainer = (id: string) => {
    const container = state.container(id);
    refuse(container.Config.Labels);
    return container.Id;
  };

  const factsOf = (inspect: Dockerode.ContainerInspectInfo) => {
    const { Image, Config } = inspect;
    const find = (reference: string) =>
      state.images.find(
        ({ Id, RepoTags }) => Id === reference || RepoTags.includes(reference),
      );
    const image = find(Config.Image);
    return {
      inspect,
      oldImage: find(Image)?.Config ?? null,
      image: image ? { id: image.Id, config: image.Config } : null,
      containers: state.containerRows(),
      partners: state.containers
        .filter((other) => isPartnerOf(other, inspect))
        .map(({ Name }) => Name.slice(1)),
      cpus: state.info.NCPU as number,
      memoryBytes: state.info.MemTotal as number,
    };
  };
  const createAs = (
    name: string,
    { create, connect }: ContainerReplacement,
  ) => {
    const { Id } = state.create(
      name,
      create as Parameters<typeof state.create>[1],
    );
    for (const { network, endpoint } of connect)
      state.connect(network, Id, endpoint);
    return Id;
  };

  const ports: EnginePorts = {
    containers: {
      list: method('containers.list', () =>
        state.containerRows().map(platformContainerFromInfo),
      ),
      inspect: method('containers.inspect', ({ id }) => {
        const inspect = state.container(id);
        return {
          container: platformContainerFromInspect(inspect),
          inspect: asInspect(inspect),
        };
      }),
      summary: method('containers.summary', ({ id }) => {
        const inspect = state.container(id);
        return {
          container: platformContainerFromInspect(inspect),
          startedAt: inspect.State.StartedAt,
        };
      }),
      changeTarget: method('containers.changeTarget', ({ id }) => {
        const { Id, Config } = state.container(id);
        const owner = managedOwnerOf(Config.Labels);
        return {
          id: Id,
          kind: owner?.kind ?? null,
          applicationId: owner?.id ?? null,
          refusal: refusalOf(Config.Labels),
        };
      }),
      stats: method('containers.stats', ({ id }) => {
        state.container(id);
        return usage();
      }),
      usage: method('containers.usage', () =>
        state.containers
          .filter(({ State }) => State.Running)
          .map(({ Id }) => ({
            id: Id,
            ...usage(),
            blockReadBytes: 13,
            blockWrittenBytes: 17,
          })),
      ),
      processes: method('containers.processes', ({ id }) => {
        const { Titles, Processes } = state.processes(id);
        return { titles: Titles, processes: Processes };
      }),
      openLogs: method('containers.openLogs', ({ id }, { tail }) => {
        state.container(id);
        const frames = state.logLines
          .slice(-tail)
          .map((line) =>
            logFrame('stdout', `2026-01-01T00:00:00.000000000Z ${line}\n`),
          );
        return {
          stream: Duplex.from(Readable.from(frames, { objectMode: false })),
          transport: 'local',
        };
      }),
      openShell: method('containers.openShell', ({ id }, { shellId }) => {
        changeableContainer(id);
        // It says back what is typed.
        const stream = new PassThrough();
        shells.set(shellId, stream);
        return { stream, transport: 'local' };
      }),
      resizeShell: method('containers.resizeShell', (_ref, shellId) => {
        shellOf(shellId);
      }),
      closeShell: method('containers.closeShell', (_ref, shellId) => {
        shellOf(shellId).destroy();
        return { exitCode: 0 };
      }),
      runCommand: method('containers.runCommand', ({ id }, { command }) => {
        changeableContainer(id);
        // It prints its own arguments.
        return {
          exitCode: 0,
          stdout: command.join(' '),
          stderr: '',
          outputTruncated: false,
          outputIsText: true,
        };
      }),
      start: method('containers.start', ({ id }) =>
        state.start(changeableContainer(id)),
      ),
      stop: method('containers.stop', ({ id }) =>
        state.stop(changeableContainer(id)),
      ),
      restart: method('containers.restart', ({ id }) =>
        state.restart(changeableContainer(id)),
      ),
      kill: method('containers.kill', ({ id }) =>
        state.kill(changeableContainer(id)),
      ),
      pause: method('containers.pause', ({ id }) =>
        state.pause(changeableContainer(id), true),
      ),
      unpause: method('containers.unpause', ({ id }) =>
        state.pause(changeableContainer(id), false),
      ),
      rename: method('containers.rename', ({ id }, name) =>
        state.rename(changeableContainer(id), name),
      ),
      remove: method('containers.remove', ({ id }, { force }) =>
        state.removeContainer(changeableContainer(id), force),
      ),
      /** Done at once. The image is newer when the container runs another one. */
      startUpdate: method('containers.startUpdate', ({ id: reference }) => {
        const containerId = changeableContainer(reference);
        const container = state.container(containerId);
        const image = container.Config.Image;
        const newest = fakeImage(image).Id;
        const id = fakeId(`update ${updates.size}`);
        updates.set(id, {
          id,
          containerId,
          name: container.Name.slice(1),
          image,
          phase: container.Image === newest ? 'unchanged' : 'updated',
          message: null,
        });
        container.Image = newest;
        return { id };
      }),
      settings: method('containers.settings', ({ id }) => {
        const inspect = state.container(id);
        const refusal = refusalOf(inspect.Config.Labels);
        return refusal === null
          ? containerSettingsOf(factsOf(inspect))
          : { editRefusal: refusal, copyRefusal: refusal, values: null };
      }),
      /** Done at once. */
      startEdit: method(
        'containers.startEdit',
        ({ id: reference }, { changes, acceptNewImage }) => {
          const inspect = state.container(changeableContainer(reference));
          const name = inspect.Name.slice(1);
          const plan = plannedEdit(factsOf(inspect), changes, acceptNewImage);
          const containerId = createAs(
            `${name}-update`,
            plan.build(inspect, `${name}-update`),
          );
          if (inspect.State.Running) state.start(containerId);
          state.removeContainer(inspect.Id, true);
          state.rename(containerId, name);
          const id = fakeId(`update ${updates.size}`);
          updates.set(id, {
            id,
            containerId,
            name,
            image: inspect.Config.Image,
            phase: 'updated',
            message: null,
          });
          return { id };
        },
      ),
      copy: method('containers.copy', ({ id: reference }, request) => {
        const inspect = state.container(changeableContainer(reference));
        const plan = plannedCopy(
          factsOf(inspect),
          request,
          (network) => !managedOwnerOf(state.network(network).Labels),
        );
        const id = createAs(request.name, plan);
        if (request.start) state.start(id);
        return { id, leftOut: plan.leftOut };
      }),
      updateProgress: method('containers.updateProgress', ({ id }) => {
        const update = updates.get(id);
        if (!update) throw new EngineError('not-found');
        return { ...update };
      }),
    },

    images: {
      list: method('images.list', () =>
        state.imageRows().map(platformImageFromSummary),
      ),
      inspect: method('images.inspect', ({ id }) => {
        const inspect = state.image(id);
        return {
          image: platformImageFromInspect(inspect),
          inspect: asInspect(inspect),
        };
      }),
      remove: method('images.remove', ({ id }, { force }) => {
        const image = state.image(id);
        refuse(image.Config.Labels);
        state.removeImage(image.Id, force);
      }),
      registryDigest: method(
        'images.registryDigest',
        (_hostId: string, reference: string) =>
          state.distribution(reference).Descriptor.digest,
      ),
      startPull: method(
        'images.startPull',
        (_hostId: string, image: string) => {
          const id = fakeId(`pull ${pulls.size}`);
          state.images.push(fakeImage(image));
          pulls.set(id, { id, image, phase: 'pulled', message: null });
          return { id };
        },
      ),
      pullProgress: method('images.pullProgress', ({ id }) => {
        const pull = pulls.get(id);
        if (!pull) throw new EngineError('not-found');
        return { ...pull };
      }),
    },

    networks: {
      list: method('networks.list', () =>
        state.networks.map(platformNetworkOf),
      ),
      inspect: method('networks.inspect', ({ id }) => {
        const inspect = state.network(id);
        return {
          network: platformNetworkOf(inspect),
          inspect: asInspect(inspect),
        };
      }),
      remove: method('networks.remove', ({ id }) => {
        const network = state.network(id);
        refuse(network.Labels);
        state.removeNetwork(network.Id);
      }),
      detach: method('networks.detach', ({ id }, containerId) => {
        const network = state.network(id);
        const container = state.container(containerId);
        if (!network.Containers?.[container.Id])
          throw new EngineError('conflict');
        refuse(network.Labels);
        refuse(container.Config.Labels);
        state.detach(network.Id, container.Id);
        return { networkId: network.Id, containerId: container.Id };
      }),
      connect: method('networks.connect', ({ id }, containerId, connection) => {
        const network = state.network(id);
        const inspect = state.container(containerId);
        const name = inspect.Name.slice(1);
        refuse(inspect.Config.Labels);
        refuse(network.Labels);
        const refusal =
          networkConnectRefusal(network, { name, inspect }) ??
          connectionRefusal(network, connection);
        if (refusal !== null) throw new EngineError('refused', refusal);
        state.connect(network.Id, inspect.Id, endpointSettingsOf(connection));
        return { networkId: network.Id, containerId: inspect.Id };
      }),
    },

    volumes: {
      list: method('volumes.list', () =>
        inventoryVolumesFromSummary(state.volumes, state.containerRows()),
      ),
      inspect: method('volumes.inspect', ({ id }) => {
        const inspect = state.volume(id);
        const [volume] = inventoryVolumesFromSummary(
          [inspect],
          state.containerRows(),
        );
        return { volume, inspect: asInspect(inspect) };
      }),
      remove: method('volumes.remove', ({ id }) => {
        refuse(state.volume(id).Labels);
        state.removeVolume(id);
      }),
      measureSizes: method('volumes.measureSizes', (_hostId, names) =>
        names.map((name) => ({
          name,
          outcome: state.volumes.some(({ Name }) => Name === name)
            ? { status: 'measured', bytes: 4_096 }
            : { status: 'missing' },
        })),
      ),
    },

    system: {
      info: method('system.info', () => ({
        name: state.info.Name as string,
        serverVersion: state.info.ServerVersion as string,
        operatingSystem: state.info.OperatingSystem as string,
        architecture: state.info.Architecture as string,
        kernelVersion: state.info.KernelVersion as string,
        cpus: state.info.NCPU as number,
        memoryBytes: state.info.MemTotal as number,
        dataRoot: state.info.DockerRootDir as string,
        storageDriver: state.info.Driver as string,
        details: engineDetailsOf(state.info),
      })),
      security: method('system.security', () => ({
        ...engineProtectionsOf(state.info),
        kernel: {
          release: state.info.KernelVersion as string,
          unprivilegedBpfDisabled: 2,
          hypervisor: true,
        },
      })),
      unusedBuildCache: method('system.unusedBuildCache', () => {
        const unused = state.buildCache?.filter(({ InUse }) => !InUse);
        return unused
          ? {
              count: unused.length,
              sizeBytes: unused.reduce((sum, { Size }) => sum + Size, 0),
            }
          : null;
      }),
      pruneBuildCache: method('system.pruneBuildCache', () =>
        state.buildCache ? { freedBytes: state.pruneBuildCache() } : null,
      ),
    },
  };

  return {
    ports,
    state,
    calls,
    /** Makes a method, such as `containers.stop`, fail from now on. */
    fail: (name: string, error: unknown) => failures.set(name, error),
  };
};
