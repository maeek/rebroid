import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import type Dockerode from 'dockerode';
import { platformContainerFromInfo } from '../utils/platform-container.utils';
import { DockerEngineService } from '../engine/services/docker-engine.service';
import type {
  ManagedContainerSummary,
  PlatformContainer,
  PlatformImage,
  PlatformNetwork,
} from '../docker.types';
import { platformImageFromSummary } from '../utils/platform-image.utils';
import { platformNetworkFromSummary } from '../utils/platform-network.utils';
import {
  inventoryVolumesFromSummary,
  type InventoryVolume,
} from '../utils/platform-volume.utils';
import {
  DockerInventoryEvents,
  dockerInventoryTopics,
  type DockerContainerLifecycleEvent,
  type DockerInventoryTopic,
} from './docker-inventory-events';

/** Without the events stream, a snapshot is trusted for this long. */
const snapshotLifetimeMs = 5_000;
/**
 * With the events stream, a snapshot no event has touched is served from memory
 * for this long. The bound covers missed events and relative status text such as
 * "Up 5 minutes".
 */
const watchedSnapshotLifetimeMs = 30_000;
/** An event-touched snapshot is reread at most this often, so event bursts batch. */
const changedSnapshotLifetimeMs = 1_000;
const maxSnapshotRows = 2_048;
const maxSnapshotBytes = 1024 * 1024;

type InventorySnapshot<T> = {
  /** Docker event topics whose changes can alter this snapshot. */
  topics: readonly DockerInventoryTopic[];
  cached?: {
    revision: number;
    version: string | null;
    readAt: number;
    items: T[];
  };
  pending?: { revision: number; version: string | null; result: Promise<T[]> };
};

const snapshot = <T>(
  ...topics: DockerInventoryTopic[]
): InventorySnapshot<T> => ({ topics });

/**
 * Serves Docker list reads from memory. While the Docker events stream is
 * connected, a snapshot lives until an event for its topics arrives (bounded by
 * `watchedSnapshotLifetimeMs`); otherwise it lives `snapshotLifetimeMs`. Docker
 * writes made through the engine invalidate every snapshot at once.
 */
@Injectable()
export class DockerInventoryService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly containers = snapshot<PlatformContainer>('container');
  private readonly managedContainers =
    snapshot<ManagedContainerSummary>('container');
  // Image rows count the containers that use them.
  private readonly images = snapshot<PlatformImage>('image', 'container');
  private readonly networks = snapshot<PlatformNetwork>('network');
  // Volume rows list the containers that mount them.
  private readonly volumes = snapshot<InventoryVolume>('volume', 'container');
  private readonly events: DockerInventoryEvents;
  private readonly lifecycleListeners = new Set<
    (event: DockerContainerLifecycleEvent) => void
  >();

  constructor(private readonly engine: DockerEngineService) {
    this.events = new DockerInventoryEvents(
      (signal) =>
        engine.streamDocker.getEvents({
          filters: { type: [...dockerInventoryTopics] },
          // Dockerode forwards abortSignal but its published options omit it.
          ...{ abortSignal: signal },
        }),
      new Logger(DockerInventoryService.name),
      (event) => {
        for (const listener of this.lifecycleListeners) listener(event);
      },
    );
  }

  /**
   * Calls the listener when a container starts or stops, while the Docker
   * events stream is connected. Events missed during an outage are not replayed.
   * Returns a function that removes the listener.
   */
  onContainerLifecycle(
    listener: (event: DockerContainerLifecycleEvent) => void,
  ) {
    this.lifecycleListeners.add(listener);
    return () => {
      this.lifecycleListeners.delete(listener);
    };
  }

  onApplicationBootstrap() {
    this.events.start();
  }

  onModuleDestroy() {
    this.events.stop();
  }

  listContainers() {
    return this.readSnapshot(this.containers, async () => {
      const rows = await this.engine.read(
        (signal) =>
          this.engine.docker.listContainers({ all: true, abortSignal: signal }),
        'List platform containers',
      );
      return rows.map(platformContainerFromInfo);
    });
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

    return this.readSnapshot(this.managedContainers, async () => {
      const rows = await this.engine.read(
        (signal) =>
          this.engine.docker.listContainers({
            abortSignal: signal,
            all: true,
            filters: { label: ['com.rebroid.managed=true'] },
          }),
        'List managed containers',
      );
      return rows.map(({ Id, Names, State, Status }) => ({
        id: Id,
        name: Names[0]?.replace(/^\//, '') ?? Id.slice(0, 12),
        state: State,
        status: Status,
      }));
    });
  }

  listImages() {
    return this.readSnapshot(this.images, async () => {
      const rows = await this.engine.read(
        (signal) =>
          this.engine.docker.listImages({ all: true, abortSignal: signal }),
        'List platform images',
      );
      return rows.map((image) => platformImageFromSummary(image));
    });
  }

  /** Volumes with the containers that mount them. Sizes come from the volume size cache. */
  listVolumes() {
    return this.readSnapshot(this.volumes, async () => {
      const [{ Volumes: volumes }, containers] = await Promise.all([
        this.engine.read(
          (signal) => this.engine.docker.listVolumes({ abortSignal: signal }),
          'List platform volumes',
        ),
        this.engine.read(
          (signal) =>
            this.engine.docker.listContainers({
              all: true,
              abortSignal: signal,
            }),
          'List volume mounts',
        ),
      ]);
      return inventoryVolumesFromSummary(volumes ?? [], containers);
    });
  }

  listNetworks() {
    return this.readSnapshot(this.networks, async () => {
      const rows = await this.engine.read(
        (signal) => this.engine.docker.listNetworks({ abortSignal: signal }),
        'List platform networks',
      );
      return rows.map((network) =>
        platformNetworkFromSummary(network as Dockerode.NetworkInspectInfo),
      );
    });
  }

  private freshItems<T>(snapshot: InventorySnapshot<T>) {
    const cached = snapshot.cached;
    if (cached && cached.revision === this.engine.currentInventoryRevision) {
      const version = this.events.version(snapshot.topics);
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

    const revision = this.engine.currentInventoryRevision;
    // Taken before the read: an event during the read marks the result as changed.
    const version = this.events.version(snapshot.topics);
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
          revision === this.engine.currentInventoryRevision &&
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
