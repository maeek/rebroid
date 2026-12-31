import type {
  InventoryVolume,
  ManagedContainerSummary,
  PlatformContainer,
  PlatformImage,
  PlatformNetwork,
} from '../contracts/platform';
import type { EngineTopic } from './engine-events';

/** Without word of changes, a snapshot is trusted for this long. */
const snapshotLifetimeMs = 5_000;
/**
 * While changes are reported, a snapshot no change has touched is served from
 * memory for this long. The bound covers missed events and relative status text
 * such as "Up 5 minutes".
 */
const watchedSnapshotLifetimeMs = 30_000;
/** A snapshot touched by a change is reread at most this often, so event bursts batch. */
const changedSnapshotLifetimeMs = 1_000;
const maxSnapshotRows = 2_048;
/** Room for `maxSnapshotRows`: a container with its labels and ports takes about 1 KiB. */
const maxSnapshotBytes = 4 * 1024 * 1024;

/** Where an inventory reads one engine's lists. */
export interface EngineInventorySource {
  containers(): Promise<PlatformContainer[]>;
  managedContainers(): Promise<ManagedContainerSummary[]>;
  images(): Promise<PlatformImage[]>;
  networks(): Promise<PlatformNetwork[]>;
  /** Volumes with the containers that mount them. */
  volumes(): Promise<InventoryVolume[]>;
  /** Counts this process's own writes. */
  revision(): number;
  /** Changes with the engine's state for the topics. Null while nothing reports changes. */
  version(topics: readonly EngineTopic[]): string | null;
}

type InventorySnapshot<T> = {
  /** Topics whose changes can alter this snapshot. */
  topics: readonly EngineTopic[];
  cached?: {
    revision: number;
    version: string | null;
    readAt: number;
    items: T[];
  };
  pending?: { revision: number; version: string | null; result: Promise<T[]> };
};

const snapshot = <T>(...topics: EngineTopic[]): InventorySnapshot<T> => ({
  topics,
});

/**
 * Serves an engine's lists from memory. While the source reports changes, a
 * snapshot lives until one touches its topics (bounded by
 * `watchedSnapshotLifetimeMs`); otherwise it lives `snapshotLifetimeMs`. This
 * process's own writes invalidate every snapshot at once.
 */
export class EngineInventory {
  private readonly containers = snapshot<PlatformContainer>('container');
  private readonly managedContainers =
    snapshot<ManagedContainerSummary>('container');
  // Image rows count the containers that use them.
  private readonly images = snapshot<PlatformImage>('image', 'container');
  private readonly networks = snapshot<PlatformNetwork>('network');
  // Volume rows list the containers that mount them.
  private readonly volumes = snapshot<InventoryVolume>('volume', 'container');

  constructor(private readonly source: EngineInventorySource) {}

  listContainers() {
    return this.readSnapshot(this.containers, () => this.source.containers());
  }

  listManagedContainers() {
    const managed = this.freshItems(this.managedContainers);
    if (managed) return Promise.resolve(managed);

    const containers = this.freshItems(this.containers);
    if (containers) {
      return Promise.resolve(
        containers
          .filter(({ managed }) => managed)
          .map(({ id, names, state, status }) => ({
            id,
            name: names[0] ?? id.slice(0, 12),
            state,
            status,
          })),
      );
    }

    return this.readSnapshot(this.managedContainers, () =>
      this.source.managedContainers(),
    );
  }

  listImages() {
    return this.readSnapshot(this.images, () => this.source.images());
  }

  /** Volumes with the containers that mount them, without their sizes. */
  listVolumes() {
    return this.readSnapshot(this.volumes, () => this.source.volumes());
  }

  listNetworks() {
    return this.readSnapshot(this.networks, () => this.source.networks());
  }

  private freshItems<T>(snapshot: InventorySnapshot<T>) {
    const cached = snapshot.cached;
    if (cached && cached.revision === this.source.revision()) {
      const version = this.source.version(snapshot.topics);
      const age = performance.now() - cached.readAt;
      if (version !== null && cached.version !== null) {
        const lifetime =
          version === cached.version
            ? watchedSnapshotLifetimeMs
            : changedSnapshotLifetimeMs;
        if (age < lifetime) return cached.items;
      } else if (age < snapshotLifetimeMs) {
        return cached.items;
      }
    }
    snapshot.cached = undefined;
    return undefined;
  }

  private readSnapshot<T>(
    snapshot: InventorySnapshot<T>,
    load: () => Promise<T[]>,
  ) {
    const cached = this.freshItems(snapshot);
    if (cached) return Promise.resolve(cached);

    const revision = this.source.revision();
    // Taken before the read: a change during the read marks the result as changed.
    const version = this.source.version(snapshot.topics);
    const pending = snapshot.pending;
    if (
      pending &&
      pending.revision === revision &&
      pending.version === version
    ) {
      return pending.result;
    }

    const readAt = performance.now();
    const result = load()
      .then((items) => {
        if (
          revision === this.source.revision() &&
          // An older read that settles late must not replace a newer snapshot.
          (snapshot.cached?.readAt ?? -Infinity) <= readAt &&
          fitsCache(items)
        ) {
          snapshot.cached = { revision, version, readAt, items };
        }
        return items;
      })
      .finally(() => {
        if (snapshot.pending?.result === result) snapshot.pending = undefined;
      });
    snapshot.pending = { revision, version, result };
    return result;
  }
}

function fitsCache(items: unknown[]) {
  if (items.length > maxSnapshotRows) return false;
  let bytes = 2;
  for (const item of items) {
    bytes += Buffer.byteLength(JSON.stringify(item)) + 1;
    if (bytes > maxSnapshotBytes) return false;
  }
  return true;
}
