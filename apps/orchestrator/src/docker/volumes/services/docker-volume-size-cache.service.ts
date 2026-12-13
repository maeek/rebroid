import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { getErrorMessage } from '../../../common/error-message';
import { DockerInventoryService } from '../../inventory/docker-inventory.service';
import { DockerVolumeSize } from '../entities/docker-volume-size.entity';
import { DockerVolumeSizeMeasurementService } from './docker-volume-size-measurement.service';
import type { DockerVolumeSizesPort } from '../../contracts/docker-volume-sizes.port';
import type { VolumeSizeEstimate } from '../../docker.types';

/** A measured size is current for this long. */
const sizeLifetimeMs = 30 * 60_000;
/** Measurements start at most this often, however often they are requested. */
const minMeasurementIntervalMs = 60_000;
/** After a measurement that left volumes unmeasured, wait this long before retrying on its own. */
const retryBackoffMs = 10 * 60_000;
/** How often the background sweep looks for stale sizes. */
const sweepIntervalMs = 10 * 60_000;
const firstSweepDelayMs = 30_000;
/** Rows per SQLite statement, well under the bind-parameter limit. */
const batchSize = 500;

type Request = { force: boolean };

/**
 * Keeps the last measured size of every Docker volume in SQLite. Reads answer
 * from the cache; measuring happens in one background job at a time.
 */
@Injectable()
export class DockerVolumeSizeCacheService
  implements DockerVolumeSizesPort, OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(DockerVolumeSizeCacheService.name);
  private pending: Request | null = null;
  private running: Promise<void> | null = null;
  /** The request being served by the running job. */
  private current: Request | null = null;
  /** Volumes the running job measures; null while it is still choosing them. */
  private measuring: ReadonlySet<string> | null = null;
  private lastStartedAt = -Infinity;
  private retryAfter = -Infinity;
  private startTimer?: ReturnType<typeof setTimeout>;
  private sweepTimer?: ReturnType<typeof setTimeout>;
  private destroyed = false;

  constructor(
    @InjectRepository(DockerVolumeSize)
    private readonly sizes: Repository<DockerVolumeSize>,
    private readonly inventory: DockerInventoryService,
    private readonly measurement: DockerVolumeSizeMeasurementService,
  ) {}

  onApplicationBootstrap() {
    this.scheduleSweep(firstSweepDelayMs);
  }

  onModuleDestroy() {
    this.destroyed = true;
    clearTimeout(this.startTimer);
    clearTimeout(this.sweepTimer);
    this.startTimer = undefined;
    this.sweepTimer = undefined;
    this.pending = null;
  }

  async getCachedVolumeSizes(
    volumeNames: readonly string[],
  ): Promise<VolumeSizeEstimate[]> {
    const rows = await this.load(volumeNames);
    const now = Date.now();
    if (
      volumeNames.some((name) => !isFresh(rows.get(name), now)) &&
      now >= this.retryAfter
    ) {
      this.queue({ force: false });
    }
    return volumeNames.map((name) => this.estimate(name, rows.get(name), now));
  }

  requestVolumeSizeRefresh() {
    this.queue({ force: true });
    return { queued: true } as const;
  }

  private estimate(
    volumeName: string,
    row: DockerVolumeSize | undefined,
    now: number,
  ): VolumeSizeEstimate {
    const fresh = isFresh(row, now);
    const covers = (request: Request | null) =>
      request !== null && (request.force || !fresh);
    const queued =
      (this.measuring?.has(volumeName) ?? covers(this.current)) ||
      covers(this.pending);
    let state: VolumeSizeEstimate['state'] = 'unknown';
    if (queued) state = 'measuring';
    else if (fresh) state = 'measured';
    else if (row) state = 'stale';
    return {
      volumeName,
      bytes: row?.sizeBytes ?? null,
      measuredAt: row ? row.measuredAt.toISOString() : null,
      state,
    };
  }

  private queue(request: Request) {
    if (this.destroyed) return;
    this.pending = {
      force: request.force || (this.pending?.force ?? false),
    };
    this.scheduleStart();
  }

  private scheduleStart() {
    if (this.running || this.startTimer || !this.pending || this.destroyed) {
      return;
    }
    const wait = Math.max(
      0,
      this.lastStartedAt + minMeasurementIntervalMs - Date.now(),
    );
    this.startTimer = setTimeout(() => {
      this.startTimer = undefined;
      this.start();
    }, wait);
    this.startTimer.unref?.();
  }

  private start() {
    const request = this.pending;
    if (!request || this.running || this.destroyed) return;
    this.pending = null;
    this.current = request;
    this.running = this.measure(request)
      .catch((error: unknown) => {
        this.retryAfter = Date.now() + retryBackoffMs;
        this.logger.warn(
          `Could not measure Docker volume sizes: ${getErrorMessage(error)}`,
        );
      })
      .finally(() => {
        this.running = null;
        this.current = null;
        this.measuring = null;
        this.scheduleStart();
      });
  }

  private async measure({ force }: Request) {
    const names = (await this.inventory.listVolumes()).map(({ name }) => name);
    const existing = new Set(names);
    const rows = await this.load();
    await this.forget([...rows.keys()].filter((name) => !existing.has(name)));

    const startedAt = Date.now();
    const targets = force
      ? names
      : names.filter((name) => !isFresh(rows.get(name), startedAt));
    this.measuring = new Set(targets);
    if (targets.length === 0) return;

    // Only a real measurement counts against the rate limit.
    this.lastStartedAt = startedAt;
    const measured = await this.measurement.measure(targets);
    const measuredAt = new Date();
    const records = targets.flatMap((volumeName) => {
      const sizeBytes = measured.get(volumeName);
      return sizeBytes === undefined
        ? []
        : [{ volumeName, sizeBytes, measuredAt }];
    });
    for (const batch of chunks(records)) await this.sizes.save(batch);

    if (records.length === targets.length) return;
    // Some volumes stayed unmeasured. Continue while a run makes progress; otherwise back off.
    if (records.length > 0) this.queue({ force: false });
    else this.retryAfter = Date.now() + retryBackoffMs;
  }

  private scheduleSweep(delayMs: number) {
    if (this.destroyed) return;
    this.sweepTimer = setTimeout(() => {
      this.sweepTimer = undefined;
      if (Date.now() >= this.retryAfter) this.queue({ force: false });
      this.scheduleSweep(sweepIntervalMs);
    }, delayMs);
    this.sweepTimer.unref?.();
  }

  private async load(volumeNames?: readonly string[]) {
    const rows: DockerVolumeSize[] = [];
    if (volumeNames) {
      for (const batch of chunks([...new Set(volumeNames)])) {
        rows.push(...(await this.sizes.findBy({ volumeName: In(batch) })));
      }
    } else {
      rows.push(...(await this.sizes.find()));
    }
    return new Map(rows.map((row) => [row.volumeName, row]));
  }

  private async forget(volumeNames: string[]) {
    for (const batch of chunks(volumeNames)) {
      await this.sizes.delete({ volumeName: In(batch) });
    }
  }
}

const isFresh = (row: DockerVolumeSize | undefined, now: number) =>
  row !== undefined && now - row.measuredAt.getTime() < sizeLifetimeMs;

function chunks<T>(items: readonly T[]) {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += batchSize) {
    result.push(items.slice(index, index + batchSize));
  }
  return result;
}
