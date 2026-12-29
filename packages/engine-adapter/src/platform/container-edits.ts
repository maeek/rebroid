import type {
  ContainerChanges,
  ContainerCopy,
  ContainerSettings,
  CopyContainer,
} from '@rebroid/core/contracts/docker';
import type Dockerode from 'dockerode';
import { posix } from 'node:path';
import { EngineError } from '../contracts/engine-error';
import { resourceLabels } from '../contracts/resource-labels';
import { DockerErrorClassifier } from '../engine/docker-error-classifier';
import { dockerResource } from '../engine/docker-mutation-queue';
import { getErrorMessage } from '../engine/error-message';
import type { LocalEngine } from '../engine/local-engine';
import { engineLogger } from '../log';
import { hasChanges } from './container-changes';
import { composeProjectLabel } from './container-copy';
import {
  containerNameOf,
  containerSettingsOf,
  isPartnerOf,
  isSameImage,
  plannedCopy,
  plannedEdit,
  type PlannedCopy,
  type PlannedEdit,
  type RecreationFacts,
} from './container-recreation';
import type { ImageDefaults } from './container-replacement';
import { createContainer } from './create-container';
import { engineFailure } from './engine-failure';
import type { EngineGuard } from './engine-guard';

type Inspect = Dockerode.ContainerInspectInfo;
type Labels = Readonly<Record<string, string>> | undefined;

const errors = new DockerErrorClassifier();

const knownFailure = (error: unknown) => {
  if (errors.isHostPortInUse(error))
    return 'A port of the host that this container publishes is already in use.';
  if (errors.isNetworkAddressInUse(error))
    return 'The fixed address of this container is already in use on its network.';
  if (errors.isBindSourceMissing(error))
    return 'A folder or file that this container mounts does not exist on the host.';
  return null;
};

/**
 * Why a container could not be created or started. It has no cause, because the
 * engine's own text about a creation may quote a variable.
 */
export const recreationFailure = (
  error: unknown,
  options: { changes: boolean },
): EngineError => {
  if (error instanceof EngineError) return error;
  const message = knownFailure(error);
  if (message) return new EngineError('conflict', message);
  const failure = engineFailure(error, {
    ...options,
    missing: 'A network, volume or image of this container no longer exists.',
    refused: 'The container engine refused the new container.',
  });
  return failure instanceof EngineError
    ? new EngineError(failure.kind, failure.message)
    : new EngineError('failed');
};

/** The new container was created just after its image name moved to another image. */
const movedImageFailure = () =>
  new EngineError(
    'conflict',
    'The image of this container was changed in the meantime. Nothing was changed, so try again.',
  );

/** Whether a path of the host is this folder or lies in it. */
const isWithin = (path: string, folder: string) =>
  Boolean(folder) && `${posix.normalize(path)}/`.startsWith(`${folder}/`);

const isManaged = (labels: Labels) =>
  labels?.[resourceLabels.managed] === 'true';

/** Reads what an edit or a copy of a container needs, and makes the copies. */
export class ContainerEdits {
  private readonly logger = engineLogger(ContainerEdits.name);

  constructor(
    private readonly engine: LocalEngine,
    private readonly guard: Pick<EngineGuard, 'container'>,
  ) {}

  async settings(
    inspect: Inspect,
    signal?: AbortSignal,
  ): Promise<ContainerSettings> {
    return containerSettingsOf(await this.factsOf(inspect, signal));
  }

  async planned(
    inspect: Inspect,
    {
      changes,
      acceptNewImage,
    }: { changes: ContainerChanges; acceptNewImage: boolean },
    signal?: AbortSignal,
  ): Promise<PlannedEdit> {
    if (!hasChanges(changes))
      throw new EngineError('refused', 'There is nothing to change.');
    const plan = plannedEdit(
      await this.factsOf(inspect, signal),
      changes,
      acceptNewImage,
    );
    await this.refuseManagedVolumes(inspect, changes, signal);
    return plan;
  }

  /** Creates a container like this one, which is only read. */
  async copy(
    inspect: Inspect,
    request: CopyContainer,
    signal?: AbortSignal,
  ): Promise<ContainerCopy> {
    const [facts, managed] = await Promise.all([
      this.factsOf(inspect, signal),
      this.closedNetworksOf(inspect, signal),
    ]);
    const plan = plannedCopy(facts, request, (name) => !managed.has(name));
    await this.refuseManagedVolumes(inspect, request.changes, signal);
    const id = await this.engine.mutate(
      () => this.create(plan, request.start),
      `Copy container ${inspect.Id}`,
      {
        resources: [
          dockerResource.container(inspect.Id),
          dockerResource.container(request.name),
        ],
        signal,
      },
    );
    return { id, leftOut: plan.leftOut };
  }

  private async create(plan: PlannedCopy, start: boolean) {
    const { docker } = this.engine;
    const created = await createContainer(docker, plan.create).catch(
      (error: unknown) => {
        throw recreationFailure(error, { changes: true });
      },
    );
    try {
      await this.expectImage(created, plan.imageId);
      for (const { network, endpoint } of plan.connect)
        await docker
          .getNetwork(network)
          .connect({ Container: created.id, EndpointConfig: endpoint });
      if (start) await created.start();
      return created.id;
    } catch (error) {
      this.logger.warn(
        `Copy ${created.id} is undone: ${getErrorMessage(error, 'Unknown Docker error')}`,
      );
      const failure = recreationFailure(error, { changes: false });
      const isLeft = await created.remove({ force: true, v: false }).then(
        () => false,
        (reason: unknown) => !this.engine.isDockerNotFound(reason),
      );
      if (!isLeft) throw failure;
      throw new EngineError(
        failure.kind,
        `${failure.message} The unfinished copy ${plan.create.name} could not be removed.`,
      );
    }
  }

  /** The name of an image can move between the last look at it and the creation. */
  async expectImage(created: Dockerode.Container, imageId: string) {
    const { Image } = await created.inspect();
    if (!isSameImage(Image, imageId)) throw movedImageFailure();
  }

  /** What the engine has for an image, or null when it has none. */
  async image(reference: string, signal?: AbortSignal) {
    try {
      const { Id, Config, Os, Architecture } = await this.engine.read(
        () => this.engine.docker.getImage(reference).inspect(),
        `Inspect image ${reference}`,
        { signal },
      );
      return {
        id: Id,
        config: (Config ?? null) as ImageDefaults | null,
        platform: Os && Architecture ? `${Os}/${Architecture}` : null,
      };
    } catch (error) {
      if (this.engine.isDockerNotFound(error)) return null;
      throw error;
    }
  }

  /** Names of the containers that live in a namespace of this one. A list does not say it. */
  async partners(
    inspect: Inspect,
    containers: readonly Dockerode.ContainerInfo[],
    signal?: AbortSignal,
  ) {
    const others = await Promise.all(
      containers
        .filter(({ Id }) => Id !== inspect.Id)
        .map(({ Id }) => this.inspectOther(Id, signal)),
    );
    return others.flatMap((other) =>
      other && isPartnerOf(other, inspect) ? containerNameOf(other) : [],
    );
  }

  private async inspectOther(id: string, signal?: AbortSignal) {
    try {
      return await this.engine.read(
        () => this.engine.docker.getContainer(id).inspect(),
        `Inspect container ${id} beside one that is created again`,
        { signal },
      );
    } catch (error) {
      if (this.engine.isDockerNotFound(error)) return null;
      throw error;
    }
  }

  containers(signal?: AbortSignal) {
    return this.engine.read(
      (abortSignal) =>
        this.engine.docker.listContainers({ all: true, abortSignal }),
      'List containers beside one that is created again',
      { signal },
    );
  }

  private async factsOf(
    inspect: Inspect,
    signal?: AbortSignal,
  ): Promise<RecreationFacts> {
    const listed = this.containers(signal);
    const [old, image, containers, partners, info] = await Promise.all([
      this.image(inspect.Image, signal),
      this.image(inspect.Config.Image, signal),
      listed,
      listed.then((all) => this.partners(inspect, all, signal)),
      this.engine.info({ signal }) as Promise<{
        NCPU?: number;
        MemTotal?: number;
      }>,
    ]);
    return {
      inspect,
      oldImage: old?.config ?? null,
      image,
      containers,
      partners,
      cpus: info.NCPU || null,
      memoryBytes: info.MemTotal || null,
    };
  }

  /** The networks of a container that a copy cannot join: Rebroid manages them, or they are gone. */
  private async closedNetworksOf(inspect: Inspect, signal?: AbortSignal) {
    const names = Object.keys(inspect.NetworkSettings?.Networks ?? {});
    const isClosed = await Promise.all(
      names.map((name) =>
        this.labelsOf(
          () => this.engine.docker.getNetwork(name).inspect(),
          `Inspect network ${name}`,
          signal,
        ).then((labels) => labels === null || isManaged(labels)),
      ),
    );
    return new Set(names.filter((_, index) => isClosed[index]));
  }

  /**
   * The volumes of a machine hold its data, which only the machine may change.
   * Those of Rebroid's own services hold its keys and secrets.
   */
  private async refuseManagedVolumes(
    { Mounts }: Inspect,
    { mounts = [] }: ContainerChanges,
    signal?: AbortSignal,
  ) {
    const present = new Set(
      (Mounts as { Name?: string }[] | undefined)?.map(({ Name }) => Name),
    );
    const wanted = mounts.filter(
      ({ source }) => source !== null && !present.has(source),
    );
    if (wanted.length === 0) return;
    const own = await this.ownVolumes(signal);
    for (const { type, source } of wanted) {
      if (source === null) continue;
      const ownVolume = own.find(({ name, path }) =>
        type === 'volume' ? name === source : isWithin(source, path),
      );
      if (ownVolume)
        throw new EngineError(
          'refused',
          `Rebroid keeps its own data in the volume ${ownVolume.name}, so it cannot be mounted here.`,
        );
      if (type !== 'volume') continue;
      const labels = await this.labelsOf(
        () => this.engine.docker.getVolume(source).inspect(),
        `Inspect volume ${source}`,
        signal,
      );
      if (isManaged(labels ?? undefined))
        throw new EngineError(
          'refused',
          `Rebroid manages the volume ${source}, so it cannot be mounted here.`,
        );
    }
  }

  /** The volumes of this process's own container and of what Compose started with it. */
  private async ownVolumes(signal?: AbortSignal) {
    const containers = await this.containers(signal);
    const own = containers.find(
      ({ Id }) =>
        this.guard.container({ Id } as Dockerode.ContainerInspectInfo) !== null,
    );
    if (!own) return [];
    const project = own.Labels?.[composeProjectLabel];
    return containers
      .filter(
        ({ Id, Labels }) =>
          Id === own.Id ||
          (project && Labels?.[composeProjectLabel] === project),
      )
      .flatMap(({ Mounts }) =>
        (Mounts ?? []).flatMap(({ Type, Name, Source }) =>
          Type === 'volume' && Name ? { name: Name, path: Source } : [],
        ),
      );
  }

  /** The labels of a network or volume, or null when it does not exist. */
  private async labelsOf(
    inspect: () => Promise<{ Labels?: Record<string, string> | null }>,
    description: string,
    signal?: AbortSignal,
  ): Promise<Record<string, string> | null> {
    try {
      const { Labels } = await this.engine.read(inspect, description, {
        signal,
      });
      return Labels ?? {};
    } catch (error) {
      if (this.engine.isDockerNotFound(error)) return null;
      throw error;
    }
  }
}
