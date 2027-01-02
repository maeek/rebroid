import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type {
  StorageDisk,
  StorageHolder,
  StoragePlace,
  StorageSettings,
  StorageState,
} from '@rebroid/core/contracts/storage';
import type { StoragePlaceId } from '@rebroid/core/contracts/storage-values';
import { stat, statfs } from 'node:fs/promises';
import { dirname, sep } from 'node:path';
import {
  DOCKER_STORAGE,
  type DockerStoragePort,
  type OwnMount,
} from '../docker/contracts/docker-storage.port';
import { readEngine } from '../docker/contracts/engine-read';
import {
  LOCAL_ENGINE,
  type LocalEnginePort,
} from '../docker/contracts/local-engine.port';
import {
  HOST_DISK_SETTINGS,
  type HostDiskSettingsPort,
} from '../host-disk/contracts/host-disk.port';
import { folderSize } from './folder-size';

/** A size is this old at most before a read measures it again. */
const freshnessMs = 60_000;
/** How long an answer waits for sizes. One that takes longer is there at a later read. */
const patienceMs = 1_500;

type Size = StoragePlace['size'];

const holds = (parent: string, path: string) =>
  path === parent ||
  path.startsWith(parent.endsWith(sep) ? parent : parent + sep);

/** The mount closest to the folder is the one that holds it. */
const holderOf = (
  path: string,
  inContainer: boolean,
  mounts: readonly OwnMount[] | null | undefined,
): StorageHolder => {
  if (!inContainer) return { type: 'server' };
  if (!mounts) return { type: 'unknown' };
  const mount = mounts
    .filter((candidate) => holds(candidate.path, path))
    .reduce<OwnMount | null>(
      (closest, candidate) =>
        closest && closest.path.length >= candidate.path.length
          ? closest
          : candidate,
      null,
    );
  if (!mount) return { type: 'container' };
  const hostPath = mount.hostPath + path.slice(mount.path.length);
  return mount.volume
    ? { type: 'volume', volume: mount.volume, hostPath }
    : { type: 'folder', hostPath };
};

/** Tells where Rebroid and its machines keep their data on this host, and how much it is. */
@Injectable()
export class StorageService {
  private readonly folders: { id: StoragePlaceId; path: string }[];
  private readonly sizes = new Map<
    string,
    { startedAt: number; size: Size; done: Promise<void> }
  >();

  constructor(
    config: ConfigService,
    @Inject(LOCAL_ENGINE) private readonly localEngine: LocalEnginePort,
    @Inject(DOCKER_STORAGE) private readonly docker: DockerStoragePort,
    @Inject(HOST_DISK_SETTINGS) private readonly disk: HostDiskSettingsPort,
  ) {
    const path = (key: string) => config.getOrThrow<string>(key);
    const folders: typeof this.folders = [
      { id: 'data', path: dirname(path('app.databasePath')) },
      { id: 'web', path: dirname(path('app.backups.web.databasePath')) },
      { id: 'uploads', path: path('app.uploadsDir') },
      { id: 'backups', path: path('app.backups.dir') },
      { id: 'keys', path: dirname(path('app.backups.workflowKeyringPath')) },
    ];
    // In development two of them can be the same folder.
    this.folders = folders.filter(
      (folder, index) =>
        folders.findIndex((other) => other.path === folder.path) === index,
    );
  }

  async read(): Promise<StorageState> {
    const [engine, measured] = await Promise.all([
      readEngine(this.localEngine, () => this.docker.read()),
      Promise.all(
        this.folders.map(async (folder) => ({
          ...folder,
          disk: await this.diskOf(folder.path),
          size: await this.sizeOf(folder.path),
        })),
      ),
    ]);
    const disks = new Map<string, StorageDisk>();
    for (const { disk } of measured) if (disk) disks.set(disk.id, disk);
    return {
      settings: this.disk.current(),
      disks: [...disks.values()],
      places: measured.map(({ id, path, size, disk }) => ({
        id,
        path,
        holder: holderOf(path, this.docker.inContainer, engine.data?.ownMounts),
        size,
        diskId: disk?.id ?? null,
      })),
      engine: engine.data
        ? {
            dataRoot: engine.data.dataRoot,
            storageDriver: engine.data.storageDriver,
            volumes: engine.data.volumes,
          }
        : null,
      ...(engine.unavailable ? { engineUnavailable: engine.unavailable } : {}),
    };
  }

  async update(settings: StorageSettings): Promise<StorageState> {
    await this.disk.save(settings);
    return this.read();
  }

  private async diskOf(path: string): Promise<StorageDisk | null> {
    try {
      const [{ dev }, { bavail, blocks, bsize }] = await Promise.all([
        stat(path),
        statfs(path),
      ]);
      const totalBytes = blocks * bsize;
      return {
        id: String(dev),
        freeBytes: bavail * bsize,
        totalBytes,
        minimumBytes: this.disk.minimumFor(totalBytes),
      };
    } catch {
      return null;
    }
  }

  private async sizeOf(path: string): Promise<Size> {
    const last = this.sizes.get(path);
    const fresh =
      last &&
      (last.size.state === 'measuring' ||
        Date.now() - last.startedAt < freshnessMs);
    const reading = fresh ? last : this.measure(path);
    let timer: NodeJS.Timeout | undefined;
    const patience = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, patienceMs);
    });
    await Promise.race([reading.done, patience]);
    clearTimeout(timer);
    return reading.size;
  }

  private measure(path: string) {
    // In development some of these folders lie inside another, and count there only once.
    const nested = this.folders
      .map((folder) => folder.path)
      .filter((other) => other !== path && holds(path, other));
    const reading = {
      startedAt: Date.now(),
      size: { state: 'measuring' } as Size,
      done: Promise.resolve(),
    };
    reading.done = folderSize(path, new Set(nested)).then(
      (bytes) => {
        reading.size = { state: 'measured', bytes };
      },
      () => {
        reading.size = { state: 'failed' };
      },
    );
    this.sizes.set(path, reading);
    return reading;
  }
}
