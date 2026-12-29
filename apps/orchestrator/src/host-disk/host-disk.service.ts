import {
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { StorageSettings } from '@rebroid/core/contracts/storage';
import { stat, statfs } from 'node:fs/promises';
import { dirname } from 'node:path';
import { errorBody } from '../common/errors/error-body';
import {
  STORAGE_SETTINGS_STORAGE,
  type StorageSettingsStorage,
} from '../settings/contracts/settings-ports';
import type {
  HostDiskPort,
  HostDiskSettingsPort,
} from './contracts/host-disk.port';
import {
  diskLevel,
  diskSpaceInGb,
  minimumFreeBytes,
  type DiskSpace,
} from './host-disk-space';

const freshnessMs = 5_000;

/**
 * Where Docker and Podman keep their data. In the app's own container they are
 * usually not there; Rebroid's data volume lies on the same disk.
 */
const engineDirectories = ['/var/lib/docker', '/var/lib/containers/storage'];

type MeasuredDisk = DiskSpace & { path: string };

/**
 * Watches the free space of the disk that holds Rebroid's data and the
 * container engine's. It asks the filesystem only, never the engine.
 */
@Injectable()
export class HostDiskService
  implements HostDiskPort, HostDiskSettingsPort, OnModuleInit, OnModuleDestroy
{
  /** What the deployment sets, until an administrator saves something else. */
  private readonly startup: StorageSettings;
  private saved: StorageSettings | undefined;
  private unsubscribe?: () => void;
  private readonly dataDirectory: string;
  private reading?: { expiresAt: number; disk: Promise<MeasuredDisk | null> };

  constructor(
    config: ConfigService,
    @Inject(STORAGE_SETTINGS_STORAGE)
    private readonly storage: StorageSettingsStorage,
  ) {
    this.startup = {
      minimumFreeGb:
        config.get<number | null>('app.hostDisk.minimumFreeGb') ?? null,
    };
    this.dataDirectory = dirname(config.getOrThrow<string>('app.databasePath'));
  }

  async onModuleInit() {
    this.unsubscribe = await this.storage.subscribeStorageSettings((saved) => {
      this.saved = saved;
      this.reading = undefined;
    });
  }

  onModuleDestroy() {
    this.unsubscribe?.();
  }

  /** False when new work is never refused. */
  get enabled() {
    return this.current().minimumFreeGb !== 0;
  }

  current(): StorageSettings {
    return this.saved ?? this.startup;
  }

  save(settings: StorageSettings) {
    return this.storage.updateStorageSettings(settings);
  }

  minimumFor(totalBytes: number) {
    return minimumFreeBytes(totalBytes, this.current().minimumFreeGb);
  }

  async assertRoom({ writesTo }: { writesTo?: string } = {}) {
    if (!this.enabled) return;
    const disk = await this.read();
    if (!disk || diskLevel(disk) !== 'short') return;
    if (writesTo && !(await this.onSameDisk(writesTo, disk.path))) return;
    const { freeGb, minimumGb } = diskSpaceInGb(disk);
    throw new HttpException(
      errorBody(
        'host_disk_low',
        `The server has ${freeGb} GB of free disk space, and new work needs at least ${minimumGb} GB.`,
        { freeGb, minimumGb },
      ),
      HttpStatus.INSUFFICIENT_STORAGE,
    );
  }

  /** The disk closest to its minimum, a few seconds old at most. Null when none could be read. */
  read(): Promise<MeasuredDisk | null> {
    if (!this.reading || this.reading.expiresAt <= Date.now())
      this.reading = {
        expiresAt: Date.now() + freshnessMs,
        disk: this.measure(),
      };
    return this.reading.disk;
  }

  private async measure() {
    const disks = await Promise.all(
      [this.dataDirectory, ...engineDirectories].map((path) =>
        this.measureDisk(path),
      ),
    );
    return disks
      .filter((disk) => disk !== null)
      .reduce<MeasuredDisk | null>(
        (tightest, disk) =>
          tightest &&
          tightest.freeBytes - tightest.minimumBytes <=
            disk.freeBytes - disk.minimumBytes
            ? tightest
            : disk,
        null,
      );
  }

  private async measureDisk(path: string): Promise<MeasuredDisk | null> {
    try {
      const { bavail, blocks, bsize } = await statfs(path);
      return {
        path,
        freeBytes: bavail * bsize,
        minimumBytes: this.minimumFor(blocks * bsize),
      };
    } catch {
      return null;
    }
  }

  private async onSameDisk(path: string, other: string) {
    try {
      const [left, right] = await Promise.all([stat(path), stat(other)]);
      return left.dev === right.dev;
    } catch {
      return false;
    }
  }
}
