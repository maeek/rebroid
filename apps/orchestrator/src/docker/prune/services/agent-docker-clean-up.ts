import type { ConfigService } from '@nestjs/config';
import type {
  DockerCleanUpItem,
  DockerCleanUpPreview,
  DockerCleanUpSettings,
} from '@rebroid/core/contracts/docker-clean-up';
import {
  EngineError,
  engineTime,
  isOlderThan,
  latestOf,
  mayHaveRun,
  unfinishedReplacements,
  type EnginePorts,
  type PlatformContainer,
} from '@rebroid/engine-adapter/contracts';
import { mapWithConcurrency } from '../../../common/map-with-concurrency';
import { RequestRejectedError } from '../../../common/errors/request-rejected.error';
import type { DockerCleanUpSettingsPort } from '../../contracts/docker-clean-up-settings.port';
import {
  engineRejection,
  type DockerHostsPort,
} from '../../contracts/docker-hosts.port';
import type {
  DockerCleanUpItemResult,
  DockerCleanUpWatcher,
} from '../../contracts/docker-platform-prune.port';
import { composeProjectOf } from '../../utils/protected-container';
import { isServiceImageName } from '../../utils/rebroid-images';
import { hasRebroidLabel } from '../utils/rebroid-resource';
import {
  defaultNetworks,
  DockerCleanUp,
  isFreshImage,
  stoppedStates,
  unnamedVolume,
  type Unused,
} from './docker-clean-up';

/** An agent answers them one by one over a single connection. */
const inspectsAtOnce = 4;

const hostAgentImage = /(^|\/)rebroid\/host-agent(:|@|$)/;

const keptReasons = {
  container: 'it is in use',
  network: 'it is in use',
  image: 'it is in use, or another image is built on it',
  volume: 'it is in use',
} satisfies Record<DockerCleanUpItemResult['kind'], string>;

/** What an inspect of another host says somewhere, which nothing else has checked. */
const valueAt = (inspect: unknown, ...path: string[]) =>
  path.reduce<unknown>(
    (value, key) =>
      typeof value === 'object' && value !== null
        ? (value as Record<string, unknown>)[key]
        : undefined,
    inspect,
  );

const timeAt = (inspect: unknown, ...path: string[]) => {
  const value = valueAt(inspect, ...path);
  return typeof value === 'string' ? engineTime(value) : null;
};

const isUnsupported = (error: unknown) =>
  error instanceof EngineError && error.kind === 'unsupported';

/**
 * The clean-up of a host behind an agent. Rebroid has no machines there, but
 * another Rebroid may, and nothing says what its stopped machines start from.
 * So its resources stay, and so do all the images of a host that it lives on.
 */
export class AgentDockerCleanUp extends DockerCleanUp<PlatformContainer> {
  constructor(
    private readonly hostId: string,
    private readonly hosts: Pick<DockerHostsPort, 'remote'>,
    private readonly config: ConfigService,
    settings: DockerCleanUpSettingsPort,
  ) {
    super(settings);
  }

  protected idOf({ id }: PlatformContainer) {
    return id;
  }

  protected listContainers() {
    return this.reading(({ containers }) => containers.list(this.hostId));
  }

  protected async unusedContainers(
    { containers: { days } }: DockerCleanUpSettings,
    listed: PlatformContainer[],
  ) {
    const isRebroids = this.ownedBy(listed);
    const unfinished = unfinishedReplacements(
      listed.flatMap(({ names }) => names),
    );
    const stopped = listed.filter(
      (container) =>
        stoppedStates.has(container.state) &&
        !container.names.some((name) => unfinished.has(name)) &&
        !this.isService(container) &&
        !isRebroids(container.labels),
    );
    return this.inspected(stopped, async ({ id, names }) => {
      const { container, inspect } = await this.reading(({ containers }) =>
        containers.inspect(this.refOf(id)),
      );
      // The list shows only an id once a newer image took the name.
      if (this.isService(container)) return null;
      const since =
        timeAt(inspect, 'State', 'FinishedAt') ?? timeAt(inspect, 'Created');
      if (!isOlderThan(since, days, Date.now())) return null;
      return {
        id,
        name: names[0] ?? null,
        since: since?.toISOString() ?? null,
        sizeBytes: null,
        remove: () =>
          this.ports().containers.remove(this.refOf(id), { force: false }),
      };
    });
  }

  protected async unusedNetworks(
    { networks: { days } }: DockerCleanUpSettings,
    containers: PlatformContainer[],
  ) {
    const networks = await this.reading((ports) =>
      ports.networks.list(this.hostId),
    );
    const isRebroids = this.ownedBy(containers);
    const used = new Set(containers.flatMap((container) => container.networks));
    const candidates = networks.filter(
      (network) =>
        !defaultNetworks.has(network.name) &&
        !network.ingress &&
        !used.has(network.id) &&
        !used.has(network.name) &&
        network.containers.length === 0 &&
        !isRebroids(network.labels) &&
        isOlderThan(engineTime(network.createdAt), days, Date.now()),
    );
    return this.inspected(candidates, async ({ id, name, createdAt }) => {
      const { inspect } = await this.reading((ports) =>
        ports.networks.inspect(this.refOf(id)),
      );
      // A template for the networks of a swarm.
      if (valueAt(inspect, 'ConfigOnly') === true) return null;
      return {
        id,
        name,
        since: engineTime(createdAt)?.toISOString() ?? null,
        sizeBytes: null,
        remove: () => this.ports().networks.remove(this.refOf(id)),
      };
    });
  }

  /** An agent removes an image only as a whole, so one with several names stays. */
  protected async unusedImages(
    { images: { scope, days } }: DockerCleanUpSettings,
    containers: PlatformContainer[],
  ) {
    if (await this.hasAnotherRebroid()) return [];
    const images = await this.reading((ports) =>
      ports.images.list(this.hostId),
    );
    const used = new Set(containers.map(({ imageId }) => imageId));
    const candidates = images.filter(
      ({ id, repoTags, managed, labels }) =>
        repoTags.length <= (scope === 'all' ? 1 : 0) &&
        !managed &&
        !hasRebroidLabel(labels) &&
        !used.has(id) &&
        !repoTags.some((tag) => isServiceImageName(this.config, tag)),
    );
    return this.inspected(candidates, async (image) => {
      const { id, repoTags, repoDigests, createdAt, sizeBytes } = image;
      const { inspect } = await this.reading(({ images: ports }) =>
        ports.inspect(this.refOf(id)),
      );
      const since = latestOf(
        engineTime(createdAt),
        timeAt(inspect, 'Metadata', 'LastTagTime'),
      );
      if (!isOlderThan(since, days, Date.now()) || isFreshImage(since))
        return null;
      return {
        id,
        name:
          repoTags[0] ??
          (repoDigests[0]?.replace(/@.*$/, '').replace('<none>', '') || null),
        since: since?.toISOString() ?? null,
        sizeBytes,
        remove: () =>
          this.ports().images.remove(this.refOf(id), { force: false }),
      };
    });
  }

  protected async unusedVolumes(
    staying: PlatformContainer[],
    going: PlatformContainer[],
  ) {
    const volumes = await this.reading((ports) =>
      ports.volumes.list(this.hostId),
    );
    const isRebroids = this.ownedBy([...staying, ...going]);
    const freed = new Set(going.map(({ id }) => id));
    return volumes
      .filter(
        ({ name, labels, containers }) =>
          unnamedVolume.test(name) &&
          containers.every(({ id }) => freed.has(id)) &&
          !isRebroids(labels),
      )
      .map(({ name }) => ({
        id: name,
        name,
        since: null,
        sizeBytes: null,
        remove: () => this.ports().volumes.remove(this.refOf(name)),
      }));
  }

  /** Null for an older agent too, which cannot tell. */
  protected async unusedBuildCache({
    buildCache: { days },
  }: DockerCleanUpSettings): Promise<DockerCleanUpPreview['buildCache']> {
    try {
      return await this.ports().system.unusedBuildCache(this.hostId, { days });
    } catch (error) {
      if (isUnsupported(error)) return null;
      throw rejectionOf(error);
    }
  }

  protected async clearBuildCache(
    { buildCache: { days } }: DockerCleanUpSettings,
    watcher: DockerCleanUpWatcher | undefined,
  ) {
    try {
      const pruned = await this.ports().system.pruneBuildCache(this.hostId, {
        days,
      });
      return pruned && pruned.freedBytes;
    } catch (error) {
      if (mayHaveRun(error))
        throw new RequestRejectedError(
          'unavailable',
          'The agent did not answer, so the build cache may have been removed.',
        );
      if (!isUnsupported(error)) throw rejectionOf(error);
      watcher?.warning?.(
        'The agent is too old to clean the build cache. Update it first.',
      );
      return null;
    }
  }

  protected removing<T>(
    _what: DockerCleanUpItemResult['kind'],
    work: () => Promise<T>,
  ) {
    return work();
  }

  protected reasonFor(
    error: unknown,
    kind: DockerCleanUpItemResult['kind'],
    { id, name }: DockerCleanUpItem,
  ) {
    if (!(error instanceof EngineError)) throw error;
    switch (error.kind) {
      case 'not-found':
        return null;
      case 'conflict':
        return keptReasons[kind];
      case 'refused':
        return 'the agent refused to remove it';
      case 'failed':
        return 'the container engine refused to remove it';
      case 'timeout':
      case 'connection-lost':
        throw new RequestRejectedError(
          'unavailable',
          `The agent did not answer, so the ${kind} ${name ?? id.replace(/^sha256:/, '').slice(0, 12)} may have been removed. The clean-up stopped there.`,
        );
      default:
        throw rejectionOf(error);
    }
  }

  /** Looked up for each call, because an agent comes and goes. */
  private ports(): EnginePorts {
    return this.hosts.remote(this.hostId).ports;
  }

  private refOf(id: string) {
    return { hostId: this.hostId, id };
  }

  private async reading<T>(read: (ports: EnginePorts) => Promise<T>) {
    try {
      return await read(this.ports());
    } catch (error) {
      throw rejectionOf(error);
    }
  }

  /** What went between the list and the inspect is no reason to stop. */
  private async inspected<Row>(
    rows: readonly Row[],
    look: (row: Row) => Promise<Unused | null>,
  ): Promise<Unused[]> {
    const found = await mapWithConcurrency(rows, inspectsAtOnce, (row) =>
      look(row).catch((error: unknown) => {
        if (
          error instanceof RequestRejectedError &&
          error.rejection === 'not_found' &&
          error.cause instanceof EngineError
        )
          return null;
        throw error;
      }),
    );
    return found.filter((item) => item !== null);
  }

  private isService({ image }: PlatformContainer) {
    return isServiceImageName(this.config, image);
  }

  /**
   * Whether labels are those of a Rebroid or of the Compose project that one of
   * its containers is in, whose networks and volumes carry no other mark.
   */
  private ownedBy(containers: readonly PlatformContainer[]) {
    const projects = new Set(
      containers
        .filter(
          (container) =>
            this.isService(container) || hasRebroidLabel(container.labels),
        )
        .map(composeProjectOf),
    );
    return (labels: Record<string, string>) => {
      const project = composeProjectOf({ labels });
      return (
        hasRebroidLabel(labels) || (project !== null && projects.has(project))
      );
    };
  }

  private async hasAnotherRebroid() {
    const containers = await this.listContainers();
    return containers.some(
      ({ image, labels }) =>
        hasRebroidLabel(labels) ||
        (isServiceImageName(this.config, image) && !hostAgentImage.test(image)),
    );
  }
}

function rejectionOf(error: unknown) {
  return error instanceof EngineError ? engineRejection(error) : error;
}
