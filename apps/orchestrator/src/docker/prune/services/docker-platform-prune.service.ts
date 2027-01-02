import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  DockerCleanUpItem,
  DockerCleanUpSettings,
} from '@rebroid/core/contracts/docker-clean-up';
import { pruneBuildCache, unusedBuildCache } from '@rebroid/engine-adapter';
import {
  engineTime,
  isOlderThan,
  latestOf,
  unfinishedReplacements,
} from '@rebroid/engine-adapter/contracts';
import type Dockerode from 'dockerode';
import { RequestRejectedError } from '../../../common/errors/request-rejected.error';
import { dockerStatusOf } from '../../containers/utils/workload-container-failure';
import { DockerRebroidIdentityService } from '../../containers/services/docker-rebroid-identity.service';
import {
  DOCKER_CLEAN_UP_SETTINGS,
  type DockerCleanUpSettingsPort,
} from '../../contracts/docker-clean-up-settings.port';
import type { DockerCleanUpItemResult } from '../../contracts/docker-platform-prune.port';
import {
  MANAGED_RUNTIMES,
  type ManagedRuntimeOwner,
} from '../../contracts/managed-runtimes.port';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { neededImages, taggedNames } from '../../utils/rebroid-images';
import {
  isRebroidContainer,
  isRebroidResource,
} from '../utils/rebroid-resource';
import {
  defaultNetworks,
  DockerCleanUp,
  isFreshImage,
  stoppedStates,
  unnamedVolume,
  type Unused,
} from './docker-clean-up';

/** Already gone, or in use again. Docker answers 403 for a network in use. */
const expectedRefusals = new Set([403, 404, 409]);

type Listed = Dockerode.ContainerInfo;
/** Dockerode's types leave it out, and Podman does too. */
type TaggedImage = { Metadata?: { LastTagTime?: string } };

/** The engine's refusal in Rebroid's words. Docker and Podman say each of them in their own way. */
const reasonOf = (message: string) => {
  const text = message.toLowerCase();
  if (/dependent child|image has child|used by child|depend/.test(text))
    return 'another image is built on it';
  if (/container|in use|being used|active endpoints/.test(text))
    return 'it is in use';
  return 'the container engine refused to remove it';
};

const namesOf = ({ Names }: { Names?: string[] }) =>
  (Names ?? []).map((name) => name.replace(/^\//, ''));

const namesOfImage = ({
  Id,
  Labels,
  RepoDigests,
  RepoTags,
}: Dockerode.ImageInfo) => ({
  id: Id,
  labels: Labels,
  digests: RepoDigests,
  tags: RepoTags,
});

/** The clean-up of Rebroid's own host, which knows what its machines start from. */
@Injectable()
export class DockerPlatformPruneService extends DockerCleanUp<Listed> {
  private readonly logger = new Logger(DockerPlatformPruneService.name);

  constructor(
    private readonly engine: DockerEngineService,
    private readonly rebroid: DockerRebroidIdentityService,
    private readonly config: ConfigService,
    @Inject(DOCKER_CLEAN_UP_SETTINGS)
    settings: DockerCleanUpSettingsPort,
    @Inject(MANAGED_RUNTIMES)
    private readonly runtimes: readonly ManagedRuntimeOwner[],
  ) {
    super(settings);
  }

  protected idOf({ Id }: Listed) {
    return Id;
  }

  protected listContainers(): Promise<Listed[]> {
    return this.engine.read(
      (abortSignal) =>
        this.engine.docker.listContainers({ all: true, abortSignal }),
      'List containers for clean-up',
    );
  }

  protected async unusedContainers(
    { containers: { days } }: DockerCleanUpSettings,
    listed: Listed[],
  ): Promise<Unused[]> {
    const rebroid = await this.identity();
    const unfinished = unfinishedReplacements(listed.flatMap(namesOf));
    const stopped = listed.filter(
      (container) =>
        stoppedStates.has(container.State) &&
        !namesOf(container).some((name) => unfinished.has(name)),
    );
    const found = await Promise.all(
      stopped.map(async (container): Promise<Unused | null> => {
        const handle = this.engine.docker.getContainer(container.Id);
        const inspect = await this.unlessGone(() =>
          this.engine.read(
            () => handle.inspect(),
            'Inspect container for clean-up',
          ),
        );
        if (
          !inspect ||
          (await isRebroidContainer(container, inspect.Config.Image, rebroid))
        )
          return null;
        const since =
          engineTime(inspect.State?.FinishedAt) ?? engineTime(inspect.Created);
        if (!isOlderThan(since, days, Date.now())) return null;
        return {
          id: container.Id,
          name: namesOf(container)[0] ?? null,
          since: since?.toISOString() ?? null,
          sizeBytes: null,
          remove: () => handle.remove(),
        };
      }),
    );
    return found.filter((container) => container !== null);
  }

  /** The engine would also remove the network of a stopped container, which then never starts again. */
  protected async unusedNetworks(
    { networks: { days } }: DockerCleanUpSettings,
    containers: Listed[],
  ): Promise<Unused[]> {
    const rebroid = await this.identity();
    const networks = await this.engine.read(
      (abortSignal) => this.engine.docker.listNetworks({ abortSignal }),
      'List networks for clean-up',
    );
    const used = new Set(
      containers.flatMap(({ NetworkSettings }) =>
        Object.entries(NetworkSettings?.Networks ?? {}).flatMap(
          ([name, endpoint]) => [name, endpoint?.NetworkID],
        ),
      ),
    );
    return networks.flatMap((network) => {
      const { Id, Name, Labels, Ingress, ConfigOnly } = network;
      const since = engineTime(network.Created);
      if (
        defaultNetworks.has(Name) ||
        Ingress ||
        ConfigOnly ||
        used.has(Id) ||
        used.has(Name) ||
        isRebroidResource(Labels, rebroid) ||
        !isOlderThan(since, days, Date.now())
      )
        return [];
      return {
        id: Id,
        name: Name,
        since: since?.toISOString() ?? null,
        sizeBytes: null,
        remove: () => this.engine.docker.getNetwork(Id).remove(),
      };
    });
  }

  /**
   * An image that was pulled by its digest has no name and counts as untagged,
   * and a stopped machine may have no container, so their owners name what they
   * start from.
   */
  protected async unusedImages(
    { images: { scope, days } }: DockerCleanUpSettings,
    containers: Listed[],
  ): Promise<Unused[]> {
    const images = await this.engine.read(
      (abortSignal) =>
        this.engine.docker.listImages({
          ...(scope === 'untagged' && { filters: { dangling: ['true'] } }),
          abortSignal,
        }),
      'List images for clean-up',
    );
    const isNeeded = await neededImages(
      this.config,
      this.runtimes,
      containers.map(({ ImageID }) => ImageID),
    );
    const candidates = images.filter((image) => !isNeeded(namesOfImage(image)));
    const found = await Promise.all(
      candidates.map(async ({ Id, RepoTags, RepoDigests, Size, Created }) => {
        const image = this.engine.docker.getImage(Id);
        const inspect = await this.unlessGone(() =>
          this.engine.read(() => image.inspect(), 'Inspect image for clean-up'),
        );
        if (!inspect) return null;
        const tagged = engineTime(
          (inspect as TaggedImage).Metadata?.LastTagTime,
        );
        const since = latestOf(engineTime(Created), tagged);
        if (!isOlderThan(since, days, Date.now()) || isFreshImage(since))
          return null;
        const tags = taggedNames(RepoTags);
        return {
          id: Id,
          name:
            tags.join(', ') ||
            RepoDigests?.[0]?.replace(/@.*$/, '').replace('<none>', '') ||
            null,
          since: since?.toISOString() ?? null,
          sizeBytes: Size ?? null,
          // By its id, the engine refuses an image with several names.
          remove: async () => {
            if (tags.length < 2) return image.remove();
            for (const tag of tags)
              await this.engine.docker.getImage(tag).remove();
          },
        };
      }),
    );
    return found.filter((image) => image !== null);
  }

  protected async unusedVolumes(
    staying: Listed[],
    going: Listed[],
  ): Promise<Unused[]> {
    const rebroid = await this.identity();
    const volumesOf = (containers: Listed[]) =>
      new Set(
        containers.flatMap(({ Mounts }) =>
          (Mounts ?? []).map(({ Name }) => Name),
        ),
      );
    const used = volumesOf(staying);
    const freed = volumesOf(going);
    const unmounted = await this.listVolumes({ dangling: ['true'] });
    const mounted = freed.size > 0 ? await this.listVolumes() : [];
    const volumes = new Map(
      [...unmounted, ...mounted.filter(({ Name }) => freed.has(Name))].map(
        (volume) => [volume.Name, volume],
      ),
    );
    return [...volumes.values()]
      .filter(
        ({ Name, Labels }) =>
          unnamedVolume.test(Name) &&
          !used.has(Name) &&
          !isRebroidResource(Labels, rebroid),
      )
      .map(({ Name }) => ({
        id: Name,
        name: Name,
        since: null,
        sizeBytes: null,
        remove: () => this.engine.docker.getVolume(Name).remove(),
      }));
  }

  private async listVolumes(filters?: { dangling: string[] }) {
    const { Volumes } = await this.engine.read(
      (abortSignal) =>
        this.engine.docker.listVolumes({
          ...(filters && { filters }),
          abortSignal,
        }),
      'List volumes for clean-up',
    );
    return Volumes ?? [];
  }

  protected unusedBuildCache({ buildCache }: DockerCleanUpSettings) {
    return this.engine.read(
      (signal) => unusedBuildCache(this.engine.docker, buildCache, signal),
      'List build cache for clean-up',
    );
  }

  protected async clearBuildCache({ buildCache }: DockerCleanUpSettings) {
    const pruned = await this.engine.longOperation(
      'prune_build_cache',
      'Clean build cache',
      (docker, signal) => pruneBuildCache(docker, buildCache, signal),
    );
    return pruned && pruned.freedBytes;
  }

  protected removing<T>(
    what: DockerCleanUpItemResult['kind'],
    work: () => Promise<T>,
  ) {
    return this.engine.mutate(work, `Prune Docker ${what}s`);
  }

  protected reasonFor(
    error: unknown,
    kind: DockerCleanUpItemResult['kind'],
    { id }: DockerCleanUpItem,
  ) {
    const status = dockerStatusOf(error);
    if (status === undefined) throw error;
    const message = this.engine.errorMessage(error);
    if (!expectedRefusals.has(status))
      this.logger.warn(`Clean-up kept ${kind} ${id}: ${message}`);
    return status === 404 ? null : reasonOf(message);
  }

  /** Without it, Compose services of Rebroid without a label could not be told apart. */
  private async identity() {
    const rebroid = await this.rebroid.read({});
    if (!rebroid)
      throw new RequestRejectedError(
        'unavailable',
        "Rebroid could not find its own container, so it can't tell which resources are its own. Nothing was removed.",
      );
    return rebroid;
  }

  /** What went between the list and the inspect is no reason to stop. */
  private async unlessGone<T>(inspect: () => Promise<T>): Promise<T | null> {
    try {
      return await inspect();
    } catch (error) {
      if (dockerStatusOf(error) === 404) return null;
      throw error;
    }
  }
}
