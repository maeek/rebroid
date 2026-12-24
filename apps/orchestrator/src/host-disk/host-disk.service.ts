import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { stat, statfs } from 'node:fs/promises';
import { dirname } from 'node:path';
import { errorBody } from '../common/errors/error-body';
import type { HostDiskPort } from './contracts/host-disk.port';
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
export class HostDiskService implements HostDiskPort {
  /** False when the deployment turned the minimum off. */
  readonly enabled: boolean;
  private readonly fixedGb: number | null;
  private readonly dataDirectory: string;
  private reading?: { expiresAt: number; disk: Promise<MeasuredDisk | null> };

  constructor(config: ConfigService) {
    this.fixedGb =
      config.get<number | null>('app.hostDisk.minimumFreeGb') ?? null;
    this.enabled = this.fixedGb !== 0;
    this.dataDirectory = dirname(config.getOrThrow<string>('app.databasePath'));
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
        minimumBytes: minimumFreeBytes(blocks * bsize, this.fixedGb),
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
