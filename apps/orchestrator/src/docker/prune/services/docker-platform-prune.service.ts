import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  DockerCleanUpItem,
  DockerCleanUpPreview,
  DockerCleanUpSettings,
  RunDockerCleanUp,
} from '@rebroid/core/contracts/docker-clean-up';
import {
  resourceLabels,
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
import type {
  DockerCleanUpCounts,
  DockerCleanUpItemResult,
  DockerCleanUpWatcher,
  DockerPlatformPrunePort,
} from '../../contracts/docker-platform-prune.port';
import { normalizeImageReference } from '../../contracts/image-reference-match';
import {
  MANAGED_RUNTIMES,
  type ManagedRuntimeOwner,
} from '../../contracts/managed-runtimes.port';
import { isRebroidServiceImage } from '../../egress/utils/egress-resources';
import { DockerEngineService } from '../../engine/services/docker-engine.service';
import { listBuildCache, pruneBuildCache } from '../utils/build-cache';
import {
  isRebroidContainer,
  isRebroidResource,
} from '../utils/rebroid-resource';
import { engineTime, isOlderThan, latestOf } from '../utils/unused-since';

const stoppedStates = new Set(['created', 'exited', 'dead']);
const defaultNetworks = new Set([
  'bridge',
  'host',
  'none',
  'podman',
  'docker_gwbridge',
]);
/** Docker and Podman name a volume like this when nobody named it. */
const unnamedVolume = /^[0-9a-f]{64}$/;
/** Already gone, or in use again. Docker answers 403 for a network in use. */
const expectedRefusals = new Set([403, 404, 409]);
/** An image that was just pulled or built may be about to start. */
const freshImageMs = 60 * 60_000;
/** The images of Rebroid's own services, also under a name that the deployment gave them. */
const serviceImageSettings = [
  'app.container.image',
  'app.displaySidecar.image',
  'app.egressAdapter.image',
  'app.gappsPatcher.image',
  'app.hostAgents.image',
  'app.backups.helperImage',
];

type Listed = Dockerode.ContainerInfo;
interface Unused extends DockerCleanUpItem {
  remove(): Promise<unknown>;
}
/** Dockerode's types leave it out, and Podman does too. */
type TaggedImage = { Metadata?: { LastTagTime?: string } };
type RemovableKind = 'containers' | 'networks' | 'images' | 'volumes';

const describe = ({ id, name, since, sizeBytes }: Unused) => ({
  id,
  name,
  since,
  sizeBytes,
});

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

const taggedNames = ({ RepoTags }: { RepoTags?: string[] | null }) =>
  (RepoTags ?? []).filter((tag) => !tag.startsWith('<none>'));

/**
 * Removes what nothing uses and Rebroid does not own. No filter of an engine's
 * own prune says that: several `label!` values may spare only what carries all
 * of them. So everything is listed and removed one by one, without force, and
 * the engine refuses what is in use.
 */
@Injectable()
export class DockerPlatformPruneService implements DockerPlatformPrunePort {
  private readonly logger = new Logger(DockerPlatformPruneService.name);

  constructor(
    private readonly engine: DockerEngineService,
    private readonly rebroid: DockerRebroidIdentityService,
    private readonly config: ConfigService,
    @Inject(DOCKER_CLEAN_UP_SETTINGS)
    private readonly settings: DockerCleanUpSettingsPort,
    @Inject(MANAGED_RUNTIMES)
    private readonly runtimes: readonly ManagedRuntimeOwner[],
  ) {}

  /** As if the kinds were cleaned one after another: a container that goes frees what it used. */
  async preview(): Promise<DockerCleanUpPreview> {
    const settings = this.settings.current();
    const listed = await this.listContainers();
    const containers = settings.containers.include
      ? await this.unusedContainers(settings, listed)
      : [];
    const going = new Set(containers.map(({ id }) => id));
    const staying = listed.filter(({ Id }) => !going.has(Id));
    const [networks, images, volumes, buildCache] = await Promise.all([
      settings.networks.include ? this.unusedNetworks(settings, staying) : [],
      settings.images.include ? this.unusedImages(settings, staying) : [],
      settings.volumes.include
        ? this.unusedVolumes(
            staying,
            listed.filter(({ Id }) => going.has(Id)),
          )
        : [],
      settings.buildCache.include ? this.unusedBuildCache(settings) : null,
    ]);
    return {
      containers: containers.map(describe),
      networks: networks.map(describe),
      images: images.map(describe),
      volumes: volumes.map(describe),
      buildCache,
    };
  }

  async pruneAll(choice?: RunDockerCleanUp, watcher?: DockerCleanUpWatcher) {
    const settings = this.settings.current();
    const removed: DockerCleanUpCounts = {
      containers: 0,
      networks: 0,
      images: 0,
      volumes: 0,
      buildCacheBytes: null,
    };
    const steps = [
      ['containers', this.pruneContainers],
      ['networks', this.pruneNetworks],
      ['images', this.pruneImages],
      ['volumes', this.pruneVolumes],
    ] as const satisfies [RemovableKind, unknown][];
    for (const [kind, prune] of steps) {
      if (!settings[kind].include || choice?.[kind].length === 0) continue;
      await prune.call(
        this,
        {
          item: (result) => {
            watcher?.item?.(result);
            if (result.keptBecause !== null) return;
            removed[kind] += 1;
            watcher?.removed?.({ ...removed });
          },
        },
        choice && new Set(choice[kind]),
      );
    }
    if (settings.buildCache.include && choice?.buildCache !== false) {
      removed.buildCacheBytes = await this.pruneBuildCache();
      watcher?.removed?.({ ...removed });
    }
    return removed;
  }

  async pruneContainers(
    watcher?: DockerCleanUpWatcher,
    chosen?: ReadonlySet<string>,
  ): Promise<string[]> {
    return this.removeEach(
      'container',
      async () =>
        this.unusedContainers(
          this.settings.current(),
          await this.listContainers(),
        ),
      chosen,
      watcher,
    );
  }

  async pruneNetworks(
    watcher?: DockerCleanUpWatcher,
    chosen?: ReadonlySet<string>,
  ): Promise<string[]> {
    return this.removeEach(
      'network',
      async () =>
        this.unusedNetworks(
          this.settings.current(),
          await this.listContainers(),
        ),
      chosen,
      watcher,
    );
  }

  async pruneImages(
    watcher?: DockerCleanUpWatcher,
    chosen?: ReadonlySet<string>,
  ): Promise<string[]> {
    return this.removeEach(
      'image',
      async () =>
        this.unusedImages(this.settings.current(), await this.listContainers()),
      chosen,
      watcher,
    );
  }

  /** Only unnamed volumes, as Docker's own prune does. Podman's takes named ones too. */
  async pruneVolumes(
    watcher?: DockerCleanUpWatcher,
    chosen?: ReadonlySet<string>,
  ): Promise<string[]> {
    return this.removeEach(
      'volume',
      async () => this.unusedVolumes(await this.listContainers(), []),
      chosen,
      watcher,
    );
  }

  /** The bytes that became free, or null for an engine without a cache of builds, as Podman. */
  async pruneBuildCache(): Promise<number | null> {
    const { days } = this.settings.current().buildCache;
    try {
      return await this.engine.longOperation(
        'prune_build_cache',
        'Clean build cache',
        (docker, signal) => pruneBuildCache(docker, days, signal),
      );
    } catch (error) {
      if (dockerStatusOf(error) === 404) return null;
      throw error;
    }
  }

  private listContainers(): Promise<Listed[]> {
    return this.engine.read(
      (abortSignal) =>
        this.engine.docker.listContainers({ all: true, abortSignal }),
      'List containers for clean-up',
    );
  }

  private async unusedContainers(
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
  private async unusedNetworks(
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
  private async unusedImages(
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
    const isNeeded = await this.neededImages(containers);
    const candidates = images.filter((image) => !isNeeded(image));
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
        if (
          !isOlderThan(since, days, Date.now()) ||
          (since && Date.now() - since.getTime() < freshImageMs)
        )
          return null;
        const tags = taggedNames({ RepoTags });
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

  /** Fails when one owner cannot tell, so that nothing is removed by mistake. */
  private async neededImages(containers: Listed[]) {
    const ofMachines = await Promise.all(
      this.runtimes.map(async (owner) => [
        ...((await owner.imagesInUse?.()) ?? []),
      ]),
    );
    const ofServices = serviceImageSettings
      .map((key) => this.config.get<string>(key))
      .filter((image): image is string => Boolean(image));
    const exact = new Set([
      ...containers.map(({ ImageID }) => ImageID),
      ...ofMachines.flat(),
    ]);
    const names = new Set(
      [...ofMachines.flat(), ...ofServices].map(normalizeImageReference),
    );
    return (image: Dockerode.ImageInfo) =>
      image.Labels?.[resourceLabels.managed] === 'true' ||
      exact.has(image.Id) ||
      Boolean(
        image.RepoDigests?.some((name) => exact.has(name.replace(/^.*@/, ''))),
      ) ||
      taggedNames(image).some(
        (tag) =>
          names.has(normalizeImageReference(tag)) || isRebroidServiceImage(tag),
      );
  }

  /** `going` are containers that are not removed yet, whose volumes the engine still calls used. */
  private async unusedVolumes(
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

  private async unusedBuildCache({
    buildCache: { days },
  }: DockerCleanUpSettings) {
    const records = await this.engine
      .read(
        (signal) => listBuildCache(this.engine.docker, signal),
        'List build cache for clean-up',
      )
      .catch((error: unknown) => {
        if (dockerStatusOf(error) === 404) return [];
        throw error;
      });
    const unused = records.filter(
      ({ InUse, LastUsedAt, CreatedAt }) =>
        !InUse &&
        isOlderThan(
          engineTime(LastUsedAt) ?? engineTime(CreatedAt),
          days,
          Date.now(),
        ),
    );
    return {
      count: unused.length,
      sizeBytes: unused.reduce((sum, { Size }) => sum + (Size ?? 0), 0),
    };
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

  /**
   * Looks again for what is unused, so that a choice made on a page never
   * removes what came into use since. What the engine refuses stays, and the
   * rest goes on, as in its own prune.
   */
  private removeEach(
    what: DockerCleanUpItemResult['kind'],
    find: () => Promise<Unused[]>,
    chosen: ReadonlySet<string> | undefined,
    watcher: DockerCleanUpWatcher | undefined,
  ): Promise<string[]> {
    return this.engine.mutate(async () => {
      const removed: string[] = [];
      for (const { id, name, remove } of await find()) {
        if (chosen && !chosen.has(id)) continue;
        try {
          await remove();
        } catch (error) {
          const status = dockerStatusOf(error);
          if (status === undefined) throw error;
          if (!expectedRefusals.has(status))
            this.logger.warn(
              `Clean-up kept ${what} ${id}: ${this.engine.errorMessage(error)}`,
            );
          // Something else removed it first.
          if (status !== 404)
            watcher?.item?.({
              kind: what,
              id,
              name,
              keptBecause: reasonOf(this.engine.errorMessage(error)),
            });
          continue;
        }
        removed.push(id);
        watcher?.item?.({ kind: what, id, name, keptBecause: null });
      }
      return removed;
    }, `Prune Docker ${what}s`);
  }
}
