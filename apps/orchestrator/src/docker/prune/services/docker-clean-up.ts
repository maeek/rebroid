import type {
  DockerCleanUpItem,
  DockerCleanUpPreview,
  DockerCleanUpSettings,
  RunDockerCleanUp,
} from '@rebroid/core/contracts/docker-clean-up';
import type { DockerCleanUpSettingsPort } from '../../contracts/docker-clean-up-settings.port';
import type {
  DockerCleanUpCounts,
  DockerCleanUpItemResult,
  DockerCleanUpWatcher,
  DockerPlatformPrunePort,
} from '../../contracts/docker-platform-prune.port';

export const stoppedStates: ReadonlySet<string> = new Set([
  'created',
  'exited',
  'dead',
]);
export const defaultNetworks: ReadonlySet<string> = new Set([
  'bridge',
  'host',
  'none',
  'podman',
  'docker_gwbridge',
]);
/** Docker and Podman name a volume like this when nobody named it. */
export const unnamedVolume = /^[0-9a-f]{64}$/;
/** An image that was just pulled or built may be about to start. */
const freshImageMs = 60 * 60_000;

export const isFreshImage = (since: Date | null) =>
  since !== null && Date.now() - since.getTime() < freshImageMs;

export interface Unused extends DockerCleanUpItem {
  remove(): Promise<unknown>;
}

type RemovableKind = 'containers' | 'networks' | 'images' | 'volumes';

const describe = ({ id, name, since, sizeBytes }: Unused) => ({
  id,
  name,
  since,
  sizeBytes,
});

/**
 * Removes what nothing uses and Rebroid does not own. No filter of an engine's
 * own prune says that: several `label!` values may spare only what carries all
 * of them. So everything is listed and removed one by one, without force, and
 * the engine refuses what is in use.
 */
export abstract class DockerCleanUp<Listed> implements DockerPlatformPrunePort {
  protected constructor(private readonly settings: DockerCleanUpSettingsPort) {}

  /** As if the kinds were cleaned one after another: a container that goes frees what it used. */
  async preview(): Promise<DockerCleanUpPreview> {
    const settings = this.settings.current();
    const listed = await this.listContainers();
    const containers = settings.containers.include
      ? await this.unusedContainers(settings, listed)
      : [];
    const ids = new Set(containers.map(({ id }) => id));
    const isGoing = (container: Listed) => ids.has(this.idOf(container));
    const staying = listed.filter((container) => !isGoing(container));
    const [networks, images, volumes, buildCache] = await Promise.all([
      settings.networks.include ? this.unusedNetworks(settings, staying) : [],
      settings.images.include ? this.unusedImages(settings, staying) : [],
      settings.volumes.include
        ? this.unusedVolumes(staying, listed.filter(isGoing))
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
      removed.buildCacheBytes = await this.pruneBuildCache(watcher);
      watcher?.removed?.({ ...removed });
    }
    return removed;
  }

  pruneContainers(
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

  pruneNetworks(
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

  pruneImages(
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
  pruneVolumes(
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
  pruneBuildCache(watcher?: DockerCleanUpWatcher): Promise<number | null> {
    return this.clearBuildCache(this.settings.current(), watcher);
  }

  protected abstract idOf(container: Listed): string;

  /** With those that are stopped. */
  protected abstract listContainers(): Promise<Listed[]>;

  protected abstract unusedContainers(
    settings: DockerCleanUpSettings,
    listed: Listed[],
  ): Promise<Unused[]>;

  protected abstract unusedNetworks(
    settings: DockerCleanUpSettings,
    containers: Listed[],
  ): Promise<Unused[]>;

  protected abstract unusedImages(
    settings: DockerCleanUpSettings,
    containers: Listed[],
  ): Promise<Unused[]>;

  /** `going` are containers that are not removed yet, whose volumes the engine still calls used. */
  protected abstract unusedVolumes(
    staying: Listed[],
    going: Listed[],
  ): Promise<Unused[]>;

  protected abstract unusedBuildCache(
    settings: DockerCleanUpSettings,
  ): Promise<DockerCleanUpPreview['buildCache']>;

  protected abstract clearBuildCache(
    settings: DockerCleanUpSettings,
    watcher: DockerCleanUpWatcher | undefined,
  ): Promise<number | null>;

  /** Runs a whole round of removals. */
  protected abstract removing<T>(
    what: DockerCleanUpItemResult['kind'],
    work: () => Promise<T>,
  ): Promise<T>;

  /**
   * Why the host kept it, or null when something else removed it first. Throws
   * what ends the whole clean-up.
   */
  protected abstract reasonFor(
    error: unknown,
    kind: DockerCleanUpItemResult['kind'],
    item: DockerCleanUpItem,
  ): string | null;

  /**
   * Looks again for what is unused, so that a choice made on a page never
   * removes what came into use since. What the engine refuses stays, and the
   * rest goes on, as in its own prune.
   */
  private removeEach(
    kind: DockerCleanUpItemResult['kind'],
    find: () => Promise<Unused[]>,
    chosen: ReadonlySet<string> | undefined,
    watcher: DockerCleanUpWatcher | undefined,
  ): Promise<string[]> {
    return this.removing(kind, async () => {
      const removed: string[] = [];
      for (const item of await find()) {
        const { id, name } = item;
        if (chosen && !chosen.has(id)) continue;
        try {
          await item.remove();
        } catch (error) {
          const keptBecause = this.reasonFor(error, kind, item);
          if (keptBecause !== null)
            watcher?.item?.({ kind, id, name, keptBecause });
          continue;
        }
        removed.push(id);
        watcher?.item?.({ kind, id, name, keptBecause: null });
      }
      return removed;
    });
  }
}
